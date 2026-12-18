import type { CampaignMissionDefinition } from '../content/campaignMissions';
import { getCampaignMission } from '../content/campaignMissions';
import { getBossDefinition } from '../content/bosses';
import { getStageDefinition } from '../content/stages';
import type { DifficultySettings } from './difficulty';
import type {
  CampaignRuntimeState, GameConfig, GameEngineState, Point,
} from './types';

/**
 * Boss Raid: an online room of two to four ninjas plays a village's campaign
 * mission from its last step. The match starts inside the walled boss arena
 * with the boss already out; there is no village square, no objectives, no
 * enemy burrows and no defense waves, and the arena gates stay shut. The
 * boss is the campaign's own, scaled for the number of players.
 *
 * Failure rule: the team shares one pool of lives (raidLives). A fallen ninja
 * regroups in the arena corner farthest from the boss while the pool lasts;
 * after that the fallen stay down, and the raid fails when nobody stands.
 */

export function isBossRaid(config: Pick<GameConfig, 'mode' | 'bossRaid'>): boolean {
  return config.mode === 'solo' && config.bossRaid === true;
}

// Each player after the first adds this share of the boss's health, and
// takes this share off the time between its attacks. Four players deal
// about four times the damage, so the fight stays long enough to need a
// plan; the faster attacks spread its pressure over more targets.
const HEALTH_PER_EXTRA_PLAYER = 0.8;
const ATTACK_SPEEDUP_PER_EXTRA_PLAYER = 0.08;

export type RaidBossScale = {
  /** Multiplies the boss's health. */
  health: number;
  /** Multiplies the time between the boss's attacks. */
  attackInterval: number;
};

const NO_SCALE: RaidBossScale = { health: 1, attackInterval: 1 };

/** How a raid's boss scales for the room's players; 1 and 1 outside a raid. */
export function raidBossScale(
  config: Pick<GameConfig, 'mode' | 'bossRaid' | 'numPlayers'>
): RaidBossScale {
  if (!isBossRaid(config)) return NO_SCALE;
  const extra = Math.max(0, Math.min(3, config.numPlayers - 1));
  return {
    health: 1 + extra * HEALTH_PER_EXTRA_PLAYER,
    attackInterval: 1 - extra * ATTACK_SPEEDUP_PER_EXTRA_PLAYER,
  };
}

/**
 * The team's shared lives, the standing one included (campaignLives.ts): one
 * regroup per player, so two ninjas share 3 and four share 5.
 */
export function raidLives(numPlayers: number): number {
  return Math.max(1, numPlayers) + 1;
}

/**
 * The four corners of the arena floor, one cell in, in the order of the
 * versus spawns (top left, bottom right, bottom left, top right). One cell
 * in keeps the spawn clearing (initialState.ts) off the arena's walls.
 */
function arenaCorners(mission: CampaignMissionDefinition | null): Point[] {
  const bounds = mission?.bossArena.bounds;
  if (!bounds) return [];
  const left = bounds.x + 1;
  const top = bounds.y + 1;
  const right = bounds.x + bounds.width - 2;
  const bottom = bounds.y + bounds.height - 2;
  return [
    { x: left, y: top },
    { x: right, y: bottom },
    { x: left, y: bottom },
    { x: right, y: top },
  ];
}

/** Where a raid seat starts; undefined outside a raid. */
export function raidPlayerSpawn(config: GameConfig, index: number): Point | undefined {
  if (!isBossRaid(config)) return undefined;
  return arenaCorners(getCampaignMission(config.stageId))[index];
}

/** The arena corner farthest from the boss: where a fallen raider regroups. */
export function raidRegroupPoint(state: GameEngineState): Point | null {
  if (!isBossRaid(state.config)) return null;
  const corners = arenaCorners(getCampaignMission(state.config.stageId))
    .filter((corner) => state.map[corner.y]?.[corner.x] !== undefined);
  if (corners.length === 0) return null;
  const { boss } = state;
  if (!boss) return corners[0];
  const away = (point: Point) => Math.abs(point.x - boss.x) + Math.abs(point.y - boss.y);
  // The first corner wins a tie, so the choice never depends on more than the state.
  return corners.reduce((best, corner) => (away(corner) > away(best) ? corner : best));
}

export function raidBossName(config: Pick<GameConfig, 'stageId'>): string {
  return getBossDefinition(getStageDefinition(config.stageId).bossId).name;
}

/**
 * The raid's mission state: the campaign's boss arena, unlocked from the
 * start, and nothing else of the village. `bossUnlocked` with no objectives
 * keeps the boss unlocked through every campaign step (campaignObjectives.ts).
 */
export function createBossRaidCampaign(
  mission: CampaignMissionDefinition,
  config: GameConfig,
  difficulty: DifficultySettings
): CampaignRuntimeState {
  const bossName = raidBossName(config);
  const arena = mission.bossArena;
  const district = {
    id: `${mission.stageId}-raid-arena`,
    label: arena.label,
    description: `${bossName} waits behind the shut gates.`,
    x: arena.x,
    y: arena.y,
  };
  const lives = raidLives(config.numPlayers);
  return {
    missionId: mission.id,
    stageId: mission.stageId,
    currentVillage: mission.stageId,
    title: `${bossName} Raid`,
    villageName: mission.villageName,
    missionStep: 'boss',
    missionResult: 'in_progress',
    currentDistrictId: district.id,
    districts: [district],
    spawnPoints: [],
    hiddenAreas: [],
    discoveredSecrets: [],
    event: null,
    structures: [],
    miniBossGateLabel: mission.miniBossGateLabel,
    bossGateLabel: mission.bossGateLabel,
    bossArena: { ...arena, unlocked: true },
    objectives: [],
    bossUnlocked: true,
    message: `${arena.label} active. Defeat ${bossName}.`,
    difficulty: difficulty.id,
    livesRemaining: lives,
    livesTotal: lives,
    waves: null,
  };
}

export function raidVictoryMessage(bossName: string): string {
  return `${bossName} has been sealed! The raid is won.`;
}

export function raidDefeatMessage(state: GameEngineState): string {
  const { boss } = state;
  return boss
    ? `Every ninja fell. ${boss.name} held on with ${boss.health}/${boss.maxHealth} HP.`
    : 'Every ninja fell. The raid failed.';
}
