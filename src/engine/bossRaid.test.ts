import { gameReducer } from './reducer';
import { createBossForConfig, createInitialState } from './initialState';
import { loadCampaignMapRows, parseMapRows } from './mapLoader';
import { BOSS_INTRO_MS, TICK_MS } from './constants';
import { GameConfig, GameEngineState, PlayerState } from './types';
import type { DifficultyId } from './difficulty';
import { getActiveVillageSquare } from './villageSquare';
import { isCellVisible } from './fogOfWar';
import { STAGE_DEFINITIONS, getCampaignMission, getStageDefinition } from '../content';
import { StageId } from '../content/types';

// Boss Raid (bossRaid.ts): two to four ninjas start a village's mission in
// its walled boss arena with the boss out, the boss scaled for the seats,
// and the team sharing one pool of lives.

const CHARACTERS = ['naruto', 'sasuke', 'deidara', 'minato'] as const;

function raidConfig(numPlayers: number, stageId: StageId = 'hiddenLeaf', raid = true): GameConfig {
  const stage = getStageDefinition(stageId);
  return {
    mode: 'solo',
    numPlayers,
    totalRounds: 1,
    selectedMap: stage.mapId,
    stageId,
    selectedCharacters: CHARACTERS.slice(0, numPlayers),
    map: parseMapRows(loadCampaignMapRows(stage.mapId)),
    seed: 11,
    ...(raid ? { bossRaid: true } : {}),
  };
}

const reduce = (state: GameEngineState, action: Parameters<typeof gameReducer>[1]) => (
  gameReducer(state, action) as GameEngineState
);
const tick = (state: GameEngineState) => reduce(state, { type: 'TICK', deltaMs: TICK_MS });

function ticks(state: GameEngineState, count: number): GameEngineState {
  let next = state;
  for (let index = 0; index < count; index += 1) next = tick(next);
  return next;
}

/** Past the countdown and the boss's entrance. */
function liveRaid(numPlayers: number, stageId: StageId = 'hiddenLeaf'): GameEngineState {
  return {
    ...createInitialState(raidConfig(numPlayers, stageId)),
    roundStartTicksRemaining: 0,
    bossIntroMsRemaining: 0,
  };
}

function arenaOf(stageId: StageId) {
  const arena = getCampaignMission(stageId)?.bossArena;
  if (!arena?.bounds || !arena.gates) throw new Error(`${stageId} has no walled arena`);
  return { ...arena, bounds: arena.bounds, gates: arena.gates };
}

function insideArena(stageId: StageId, point: { x: number; y: number }): boolean {
  const { bounds } = arenaOf(stageId);
  return point.x >= bounds.x && point.x < bounds.x + bounds.width
    && point.y >= bounds.y && point.y < bounds.y + bounds.height;
}

/** The time the boss waits after its first attack. */
function attackGap(config: GameConfig): number {
  let state: GameEngineState = {
    ...createInitialState(config),
    roundStartTicksRemaining: 0,
    bossIntroMsRemaining: 0,
  };
  const boss = createBossForConfig({ ...config, map: state.map }, state.campaign?.bossArena);
  state = { ...state, boss };
  const first = state.boss!.attackCooldown;
  while (state.boss!.attackCooldown <= first) state = tick(state);
  return state.boss!.attackCooldown;
}

const fall = (player: PlayerState): PlayerState => ({
  ...player, alive: false, health: 0, deathReason: `${player.name} was hit.`,
});

describe('boss raid', () => {
  it.each(STAGE_DEFINITIONS.map((stage) => stage.id))(
    'starts %s in its boss arena: the boss out, the seats inside, nothing else of the village',
    (stageId) => {
      const state = createInitialState(raidConfig(4, stageId));
      const { gates } = arenaOf(stageId);
      expect(state.boss?.id).toBe(getStageDefinition(stageId).bossId);
      expect(insideArena(stageId, state.boss!)).toBe(true);
      state.players.forEach((player) => {
        expect(insideArena(stageId, player)).toBe(true);
        expect(state.map[player.y][player.x]).toBe('Empty');
      });
      expect(new Set(state.players.map((player) => `${player.x},${player.y}`)).size).toBe(4);
      // No village: no square, enemies, objectives, secrets or waves.
      expect(getActiveVillageSquare(state.config)).toBeNull();
      expect(state.monsters).toEqual([]);
      expect(state.campaign).toMatchObject({
        missionStep: 'boss',
        bossUnlocked: true,
        objectives: [],
        spawnPoints: [],
        hiddenAreas: [],
        waves: null,
        livesRemaining: 5,
        livesTotal: 5,
      });
      gates.forEach((gate) => expect(state.map[gate.y][gate.x]).toBe('Wall'));
      // No fog: the boss in the middle is in sight from every corner.
      expect(isCellVisible(state.fogOfWar, state.boss!.x, state.boss!.y)).toBe(true);
    }
  );

  it('plays the countdown, then the boss entrance, and keeps the gates shut throughout', () => {
    const start = createInitialState(raidConfig(2));
    expect(start.bossIntroMsRemaining).toBe(BOSS_INTRO_MS);
    const afterCountdown = ticks(start, start.roundStartTicksRemaining / TICK_MS);
    expect(afterCountdown.roundStartTicksRemaining).toBe(0);
    expect(afterCountdown.bossIntroMsRemaining).toBe(BOSS_INTRO_MS);
    const live = ticks(afterCountdown, BOSS_INTRO_MS / TICK_MS);
    expect(live.bossIntroMsRemaining).toBe(0);
    expect(live.campaign?.message).toBe('Kurama Arena active. Defeat Kurama.');

    const later = ticks(live, 400);
    // Twenty seconds in: no burrow or wave has sent an enemy, and the gates hold.
    expect(later.monsters).toEqual([]);
    arenaOf('hiddenLeaf').gates.forEach((gate) => expect(later.map[gate.y][gate.x]).toBe('Wall'));
  });

  it('scales the boss health for the seats, and leaves the campaign boss as it was', () => {
    const health = (config: GameConfig) => createBossForConfig(config)?.maxHealth;
    // A solo or co-op Leaf mission's Kurama on Normal.
    expect(health(raidConfig(1, 'hiddenLeaf', false))).toBe(470);
    expect(health(raidConfig(4, 'hiddenLeaf', false))).toBe(470);
    expect([2, 3, 4].map((players) => health(raidConfig(players)))).toEqual([840, 1220, 1590]);
    // The last village's boss is tougher, and its raid scales the same way.
    expect(health(raidConfig(2, 'greatShinobiWar', false))).toBe(790);
    expect(health(raidConfig(4, 'greatShinobiWar'))).toBe(2690);
  });

  it('attacks faster the more seats the raid has', () => {
    const coop = attackGap(raidConfig(4, 'hiddenLeaf', false));
    const raid2 = attackGap(raidConfig(2));
    const raid4 = attackGap(raidConfig(4));
    expect(raid2).toBeLessThan(coop);
    expect(raid4).toBeLessThan(raid2);
    expect(raid4 / coop).toBeCloseTo(0.76, 2);
  });

  it('is easier on Story and harder on Hard for four seats, with the same shared lives', () => {
    // The host picks one of the campaign's levels; Story is the easiest.
    const levels: DifficultyId[] = ['story', 'normal', 'hard'];
    const atLevel = (difficulty: DifficultyId): GameConfig => ({ ...raidConfig(4), difficulty });
    expect(levels.map((level) => createBossForConfig(atLevel(level))?.maxHealth))
      .toEqual([1240, 1590, 1770]);
    // Story's beast waits longest between attacks (2885, 2441 and 2219 ms).
    const [storyGap, normalGap, hardGap] = levels.map((level) => attackGap(atLevel(level)));
    expect(storyGap).toBeGreaterThan(normalGap);
    expect(normalGap).toBeGreaterThan(hardGap);
    // Four idle seats, the boss out from GO: how long their five lives last
    // (14.5, 12.7 and 11.9 s when this was written; a playtest tunes them).
    const idleWipeMs = (level: DifficultyId) => {
      let state: GameEngineState = {
        ...createInitialState(atLevel(level)),
        roundStartTicksRemaining: 0,
        bossIntroMsRemaining: 0,
      };
      expect(state.campaign?.livesTotal).toBe(5);
      let ms = 0;
      while (state.phase !== 'game_over' && ms < 60_000) {
        state = tick(state);
        ms += TICK_MS;
      }
      return ms;
    };
    const [storyWipe, normalWipe, hardWipe] = levels.map(idleWipeMs);
    expect(storyWipe).toBeGreaterThan(normalWipe);
    expect(normalWipe).toBeGreaterThan(hardWipe);
    expect(hardWipe).toBeLessThan(60_000);
  });

  it('regroups a fallen raider in the corner farthest from the boss while the shared pool lasts', () => {
    const { bounds } = arenaOf('hiddenLeaf');
    const live = liveRaid(2);
    // Player 2 falls at its spawn in the bottom right corner, beside the
    // boss, so it regroups in the top left one.
    const state = {
      ...live,
      boss: { ...live.boss!, x: bounds.x + bounds.width - 3, y: bounds.y + bounds.height - 3 },
      players: [live.players[0], fall(live.players[1])],
    };
    const next = tick(state);
    const regrouped = next.players[1];
    expect(regrouped.alive).toBe(true);
    expect(insideArena('hiddenLeaf', regrouped)).toBe(true);
    const farCorner = { x: bounds.x + 1, y: bounds.y + 1 };
    const fromCorner = Math.abs(regrouped.x - farCorner.x) + Math.abs(regrouped.y - farCorner.y);
    expect(fromCorner).toBeLessThanOrEqual(2);
    expect(next.campaign?.livesRemaining).toBe(2);
    expect(next.campaign?.message).toContain('Regrouped at Kurama Arena');
  });

  it('keeps the fallen down once the pool is spent, and fails the raid when nobody stands', () => {
    const live = liveRaid(2);
    const lastLife = { ...live, campaign: { ...live.campaign!, livesRemaining: 1 } };
    const [standing, falling] = lastLife.players;
    const oneDown = tick({ ...lastLife, players: [standing, fall(falling)] });
    expect(oneDown.players[1].alive).toBe(false);
    expect(oneDown.phase).toBe('playing');

    const bothDown = tick({ ...oneDown, players: oneDown.players.map(fall) });
    expect(bothDown.phase).toBe('game_over');
    expect(bothDown.resultMessage).toBe(
      `Every ninja fell. Kurama held on with ${bothDown.boss!.health}/${bothDown.boss!.maxHealth} HP.`
    );
  });

  it('is won when the boss is sealed', () => {
    const live = liveRaid(3);
    const sealed = tick({ ...live, boss: { ...live.boss!, health: 0 } });
    expect(sealed.phase).toBe('game_over');
    expect(sealed.resultMessage).toBe('Kurama has been sealed! The raid is won.');
    expect(sealed.campaign).toMatchObject({ missionResult: 'success', missionStep: 'complete' });
  });
});
