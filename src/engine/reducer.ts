/* eslint-disable comma-dangle */
import { GameAction } from './actions';
import { GameEngineState } from './types';
import { createBossForConfig, createInitialState, resetRoundState } from './initialState';
import {
  movePlayerBuffered,
  placeObstacle,
  tickPickupMessages,
  tickPowerUps,
} from './players';
import {
  burnInLingeringFlames,
  detonatePlayerBombs,
  placeTeleportMarker,
  placeUltimateBomb,
  tickBombs,
  tickExplosions,
} from './bombs';
import { checkMonsterCollisions, createDangerMap, tickMonsters } from './monsters';
import { getOverlappedCells } from './grid';
import { tickBossEncounter } from './bosses';
import { withUpdatedFogOfWar } from './fogOfWar';
import { advanceCampaignObjectives } from './campaignObjectives';
import { discoverSecretRooms } from './campaignExploration';
import { openBossArenaGates } from './campaignArena';
import { tickCampaignRespawns } from './campaignEnemies';
import { deriveMatchSeed } from './random';
import { tickSuddenDeath } from './suddenDeath';
import { regroupFallenPlayers } from './campaignLives';
import { checkTrainingRoundEnd, isTrainingConfig } from './training';
import { withoutConsumables } from './campaignLoadout';
import {
  acceptVillageRequest,
  purchaseAtStall,
  trackVillageRequests,
  withVillageCarryOver,
} from './villageSquare';
import { BOSS_INTRO_MS, BOSS_INTRO_SKIP_LOCK_MS } from './constants';
import { isBossRaid, raidDefeatMessage, raidVictoryMessage } from './bossRaid';
import { trackMatchEvents } from './matchStats';
import { tickArenaRules } from './arenaModifiers';
import { isChallengeConfig, placeBombWithinLimit, settleChallenge } from './challenge';

function getWinnerName(state: GameEngineState, winnerId: string): string {
  return state.players.find((player) => player.id === winnerId)?.name ?? winnerId;
}

function countWins(roundWinners: string[], winnerId: string): number {
  return roundWinners.filter((winner) => winner === winnerId).length;
}

function getMatchWinnerId(state: GameEngineState, roundWinners: string[]): string | null {
  const totals = state.players.map((player) => ({
    id: player.id,
    wins: countWins(roundWinners, player.id),
  }));
  const best = totals.reduce((currentBest, total) => (
    total.wins > currentBest.wins ? total : currentBest
  ), totals[0]);
  const tied = totals.filter((total) => total.wins === best.wins);
  return best.wins > 0 && tied.length === 1 ? best.id : null;
}

function getDeathSummary(players: GameEngineState['players'], includeFallback = false): string {
  const fallen = players.filter((player) => !player.alive);
  if (fallen.length === 0) return '';
  return fallen
    .map((player) => (
      player.deathReason
        ?? (includeFallback ? `${player.name}'s exact death source was not recorded.` : '')
    ))
    .filter(Boolean)
    .join(' ');
}

function appendDeathSummary(message: string, state: GameEngineState): string {
  const deathSummary = getDeathSummary(state.players);
  return deathSummary ? `${message} ${deathSummary}` : message;
}

function getSoloDefeatMessage(state: GameEngineState): string {
  const deathSummary = getDeathSummary(state.players, true);
  return deathSummary
    ? `${deathSummary} Try again.`
    : 'The exact death source was not recorded. Try again.';
}

function spawnUnlockedCampaignBoss(state: GameEngineState): GameEngineState {
  if (!state.campaign?.bossUnlocked || state.boss) return state;
  const boss = createBossForConfig({ ...state.config, map: state.map }, state.campaign.bossArena);
  return {
    ...state,
    boss,
    // The arena freezes for the boss's entrance. The boss appears once per
    // attempt (it stays in the state until the mission ends), so the intro
    // can never play twice in one attempt.
    bossIntroMsRemaining: boss ? BOSS_INTRO_MS : 0,
    campaign: {
      ...state.campaign,
      missionStep: 'boss',
      message: boss
        ? `${state.campaign.bossArena.label} active. Defeat ${boss.name}.`
        : state.campaign.message,
    },
  };
}

function advanceCampaignState(
  state: GameEngineState,
  deltaMs = 0
): GameEngineState {
  return spawnUnlockedCampaignBoss(openBossArenaGates(discoverSecretRooms(
    advanceCampaignObjectives(state, deltaMs)
  )));
}

function checkRoundEnd(state: GameEngineState): GameEngineState {
  if (state.roundProcessed || state.phase !== 'playing') return state;
  if (isTrainingConfig(state.config)) return checkTrainingRoundEnd(state);
  if (isChallengeConfig(state.config)) return settleChallenge(state);

  if (state.campaign?.missionResult === 'failed') {
    return {
      ...state,
      resultMessage: `${state.campaign.villageName} mission failed. Regroup and try again.`,
      phase: 'game_over',
      roundProcessed: true,
      paused: true,
    };
  }

  if (state.config.mode === 'solo' && state.boss && state.boss.health <= 0) {
    const raid = isBossRaid(state.config);
    return {
      ...state,
      campaign: state.campaign
        ? {
          ...state.campaign,
          missionResult: 'success',
          missionStep: 'complete',
          message: raid
            ? `${state.boss.name} sealed. Raid cleared.`
            : `${state.campaign.villageName} secured. Reward unlocked.`,
        }
        : state.campaign,
      resultMessage: raid
        ? raidVictoryMessage(state.boss.name)
        : `${state.boss.name} has been sealed! New reward unlocked.`,
      phase: 'game_over',
      roundProcessed: true,
      paused: true,
    };
  }

  const alive = state.players.filter((p) => p.alive);
  if (state.config.mode === 'solo') {
    if (alive.length > 0) return state;
    return {
      ...state,
      resultMessage: isBossRaid(state.config)
        ? raidDefeatMessage(state)
        : getSoloDefeatMessage(state),
      phase: 'game_over',
      roundProcessed: true,
      paused: true,
    };
  }

  if (alive.length > 1) return state;

  const roundWinners = [...state.roundWinners];
  let resultMessage = '';
  if (alive.length === 1) {
    roundWinners.push(alive[0].id);
    resultMessage = appendDeathSummary(`${alive[0].name} wins the round.`, state);
  } else {
    roundWinners.push('draw');
    resultMessage = appendDeathSummary('No players left. Draw.', state);
  }

  // A local match is "best of" its round count: it ends as soon as one ninja
  // has won more than half of the rounds.
  const winsNeeded = Math.floor(state.totalRounds / 2) + 1;
  const decided = alive.length === 1 && countWins(roundWinners, alive[0].id) >= winsNeeded;
  const isLastRound = state.round >= state.totalRounds || decided;
  if (isLastRound) {
    const winnerId = getMatchWinnerId(state, roundWinners);
    const gameOverMessage = winnerId
      ? `${getWinnerName(state, winnerId)} wins the match!`
      : 'The match ends in a draw!';

    return {
      ...state,
      roundWinners,
      resultMessage: appendDeathSummary(gameOverMessage, state),
      phase: 'game_over',
      roundProcessed: true,
      paused: true,
    };
  }

  // `round` stays on the round that just ended until the result is dismissed,
  // so the result screen (and the feedback for the deciding blast) belong to it.
  return {
    ...state,
    roundWinners,
    resultMessage,
    phase: 'round_end',
    roundProcessed: true,
    paused: true,
  };
}

export function isBossIntroRunning(state: GameEngineState | null): boolean {
  return !!state && (state.bossIntroMsRemaining ?? 0) > 0;
}

// "Ready... GO": the whole arena is frozen until the countdown ends, so no one
// can clear crates, set traps or be hit before the round actually starts. The
// boss intro freezes it the same way.
function isRoundLive(state: GameEngineState | null): state is GameEngineState {
  return !!state
    && state.phase === 'playing'
    && !state.paused
    && state.roundStartTicksRemaining <= 0
    && !isBossIntroRunning(state);
}

function processTick(state: GameEngineState, deltaMs: number): GameEngineState {
  if (state.paused || state.phase !== 'playing') return state;

  if (state.roundStartTicksRemaining > 0) {
    return {
      ...state,
      roundStartTicksRemaining: Math.max(0, state.roundStartTicksRemaining - deltaMs),
    };
  }

  if (isBossIntroRunning(state)) {
    return {
      ...state,
      bossIntroMsRemaining: Math.max(0, (state.bossIntroMsRemaining ?? 0) - deltaMs),
    };
  }

  let next = {
    ...state,
    tick: state.tick + 1,
  };
  next = tickPowerUps(next, deltaMs);
  next = tickPickupMessages(next, deltaMs);
  next = tickBombs(next, deltaMs);
  next = tickExplosions(next, deltaMs);
  next = tickArenaRules(next);
  next = advanceCampaignState(next, deltaMs);
  next = tickCampaignRespawns(next, deltaMs);
  next = tickBossEncounter(next, deltaMs);
  next = tickMonsters(next, deltaMs);
  next = burnInLingeringFlames(next);
  next = tickSuddenDeath(next, deltaMs);
  next = { ...next, players: checkMonsterCollisions(next) };
  next = regroupFallenPlayers(next);
  return withUpdatedFogOfWar(checkRoundEnd(next));
}

// An enemy this close (in cells, either axis) is about to catch the ninja.
const ENEMY_DANGER_DISTANCE = 1.6;

// Standing where the engine's danger map marks (a blast's reach, a flame, a
// telegraphed attack), or with an enemy closing in.
function isPlayerInDanger(state: GameEngineState, playerId: string): boolean {
  const player = state.players.find((item) => item.id === playerId);
  if (!player?.alive) return false;
  if (state.monsters.some((monster) => (
    Math.abs(monster.x - player.x) <= ENEMY_DANGER_DISTANCE
    && Math.abs(monster.y - player.y) <= ENEMY_DANGER_DISTANCE
  ))) return true;
  if (state.bombs.length === 0 && state.explosions.length === 0 && state.hazards.length === 0) {
    return false;
  }
  const danger = createDangerMap(state);
  return getOverlappedCells(player.x, player.y).some(({ x, y }) => danger.has(`${x},${y}`));
}

// A retry or restart is a new attempt: fresh seed, and the one-mission
// consumables were spent on the attempt that just ended, like the embers
// spent at the village stall.
function withFreshMatchSeed(state: GameEngineState): GameEngineState['config'] {
  // Every attempt at the daily challenge is the day's own match.
  if (isChallengeConfig(state.config)) return state.config;
  return withoutConsumables(withVillageCarryOver(
    { ...state.config, seed: deriveMatchSeed(state.rngSeed) },
    state.campaign
  ));
}

function reduceAction(
  state: GameEngineState | null,
  action: GameAction,
): GameEngineState | null {
  switch (action.type) {
    case 'INIT':
      return createInitialState(action.config);

    case 'MOVE': {
      if (!isRoundLive(state)) return state;
      let moved = movePlayerBuffered(
        state,
        action.playerId,
        action.direction,
        action.fallbackDirection
      );
      // Neither the shared screen nor another ninja may pin anyone in danger.
      if (moved === state && isPlayerInDanger(state, action.playerId)) {
        moved = movePlayerBuffered(
          state,
          action.playerId,
          action.direction,
          action.fallbackDirection,
          true
        );
      }
      return withUpdatedFogOfWar(advanceCampaignState(moved));
    }

    case 'DROP_BOMB':
      // In the village square this key talks instead: placeBomb refuses there.
      if (!isRoundLive(state)) return state;
      return withUpdatedFogOfWar(advanceCampaignState(
        placeBombWithinLimit(state, action.playerId)
      ));

    case 'DETONATE_BOMBS':
      if (!isRoundLive(state)) return state;
      return withUpdatedFogOfWar(advanceCampaignState(detonatePlayerBombs(
        state,
        action.playerId
      )));

    case 'USE_ULTIMATE':
      if (!isRoundLive(state)) return state;
      return withUpdatedFogOfWar(advanceCampaignState(placeUltimateBomb(
        state,
        action.playerId
      )));

    case 'PLACE_OBSTACLE':
      if (!isRoundLive(state)) return state;
      if (state.players.find((player) => player.id === action.playerId)?.characterId === 'minato') {
        return withUpdatedFogOfWar(advanceCampaignState(placeTeleportMarker(
          state,
          action.playerId
        )));
      }
      return withUpdatedFogOfWar(advanceCampaignState(placeObstacle(state, action.playerId)));

    case 'TICK':
      if (!state) return state;
      return processTick(state, action.deltaMs);

    case 'PAUSE':
      return state ? { ...state, paused: true } : state;

    case 'RESUME':
      return state ? { ...state, paused: false } : state;

    case 'SKIP_BOSS_INTRO':
      if (
        !state
        || state.paused
        || state.phase !== 'playing'
        || !isBossIntroRunning(state)
        || (state.bossIntroMsRemaining ?? 0) > BOSS_INTRO_MS - BOSS_INTRO_SKIP_LOCK_MS
      ) {
        return state;
      }
      return { ...state, bossIntroMsRemaining: 0 };

    case 'DISMISS_DIALOG':
      if (!state) return state;
      if (state.phase === 'game_over') {
        return {
          ...createInitialState(withFreshMatchSeed(state)),
          totalRounds: state.config.totalRounds,
        };
      }
      // Only a round result can be dismissed: a second click while the dialog
      // fades out must not restart (or skip) the round that just began.
      if (state.phase !== 'round_end') return state;
      return resetRoundState({ ...state, round: state.round + 1 });

    case 'RESTART':
      return state ? createInitialState(withFreshMatchSeed(state)) : state;

    // The village square's board and stall pause a solo match, so both are
    // taken while paused (villageSquare.ts).
    case 'ACCEPT_REQUEST':
      return state ? acceptVillageRequest(state, action.playerId, action.requestId) : state;

    case 'CAMPAIGN_PURCHASE':
      return state ? purchaseAtStall(state, action.playerId, action.itemId) : state;

    default:
      return state;
  }
}

export function gameReducer(
  state: GameEngineState | null,
  action: GameAction,
): GameEngineState | null {
  // Accepted village requests follow what every action and tick did, and
  // so does the match's event log.
  return trackMatchEvents(state, trackVillageRequests(state, reduceAction(state, action)), action);
}
