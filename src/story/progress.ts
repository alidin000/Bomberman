import {
  BossId,
  CHARACTER_DEFINITIONS,
  CampaignFlowStepId,
  CharacterId,
  STAGE_DEFINITIONS,
  StageId,
  getCampaignMission,
  getCampaignVillage,
  getNextCampaignStageId,
} from '../content';
import {
  CampaignLoadout,
  HubConsumableId,
  HubUpgradeId,
  MISSION_REWARDS,
  MissionEarnings,
  computeMissionEarnings,
  isFragmentSecret,
  normalizePack,
  normalizeUpgradeRanks,
} from '../content/hubShop';
import { DifficultyId, isDifficultyId } from '../engine/difficulty';
import { HONORED_COSMETIC_TIER, type ScarfId } from '../content/villageSquare';
import { countCharacterFragments, fragmentUnlocks } from '../content/characterFragments';
import { reputationTier, totalReputation } from './reputation';

export type StoryUpgradeId =
  | 'extraClay'
  | 'blastTraining'
  | 'quickUltimate'
  | 'sandGuard';

/** A board request the mission finished, and what it paid (on success only). */
export interface MissionRequestReward {
  id: string;
  embers: number;
  reputation: number;
}

/** A mission's pay: the hub's breakdown, plus finished board requests (v5). */
export type MissionReportEarnings = MissionEarnings & { requests?: number };

/** What the last finished campaign mission paid, for the result and the hub. */
export interface LastMissionReport {
  // The finished attempt (seed and tick): a mission is never paid twice.
  key: string;
  stageId: StageId;
  difficulty: DifficultyId;
  success: boolean;
  earnings: MissionReportEarnings;
  // v5: board requests finished in a won mission.
  requests?: MissionRequestReward[];
}

/** Embers paid at a village square's stall in one mission attempt. */
export interface StallSpendRecord {
  key: string;
  amount: number;
}

export const STORY_PROGRESS_VERSION = 7;
// v4 brought the hub economy; older saves get its back pay.
const HUB_SAVE_VERSION = 4;

export interface StoryProgress {
  version: 7;
  completedBosses: BossId[];
  completedStages: StageId[];
  unlockedCharacters: CharacterId[];
  unlockedStages: StageId[];
  unlockedUpgrades: StoryUpgradeId[];
  selectedUpgrade: StoryUpgradeId;
  lastCharacter: CharacterId;
  lastStage: StageId;
  currentFlowStep: CampaignFlowStepId;
  objectiveProgress: Record<string, {
    current: number;
    target: number;
    status: string;
  }>;
  missionResults: Partial<Record<StageId, 'success' | 'failed'>>;
  // v7: each shinobi's character fragments found (content/characterFragments),
  // counted from discoveredSecrets. Before v7 it counted per finder.
  fragments: Partial<Record<CharacterId, number>>;
  reputation: Partial<Record<StageId, number>>;
  discoveredSecrets: string[];
  rareScrolls: string[];
  storyCompleted: boolean;
  // v4: the village hub economy.
  currency: number;
  // Consumables packed for the next mission; spent when it deploys.
  pack: HubConsumableId[];
  upgradeRanks: Partial<Record<HubUpgradeId, number>>;
  // Clears and secrets already paid, so replays pay the repeat rate.
  paidClears: StageId[];
  paidSecrets: string[];
  lastMission: LastMissionReport | null;
  // v5: the village square. Board requests finished in a won mission are
  // never offered again; the stall's spend is saved as it happens.
  completedRequests: string[];
  stallSpend: StallSpendRecord | null;
  // v6: secrets, scarves and story. Villages whose three-secret set reward
  // was claimed; the scarf the player wears (null: none); story scenes seen.
  claimedSecretSets: StageId[];
  scarf: ScarfId | null;
  seenScenes: string[];
  // v7: shinobi unlocked by their fragments whose unlock card the hub has
  // not shown yet.
  unlockNotices: CharacterId[];
}

export interface StoryUpgradeDefinition {
  id: StoryUpgradeId;
  name: string;
  description: string;
  effectLabel: string;
}

export const STORY_UPGRADES: StoryUpgradeDefinition[] = [
  {
    id: 'extraClay',
    name: 'Extra Clay Pack',
    description: 'Start each stage with one more bomb slot.',
    effectLabel: '+1 bomb capacity',
  },
  {
    id: 'blastTraining',
    name: 'Blast Control Training',
    description: 'Increase the starting blast range for boss stages.',
    effectLabel: '+1 blast range',
  },
  {
    id: 'quickUltimate',
    name: 'Chakra Focus Drill',
    description: 'Recharge ultimates faster during story runs.',
    effectLabel: 'Ultimate cooldown -25%',
  },
  {
    id: 'sandGuard',
    name: 'Sand Guard Charm',
    description: 'Carry a defensive charm earned from sand trial rewards.',
    effectLabel: 'Story reward slot',
  },
];

export const STORY_PROGRESS_KEY = 'shinobiArenaStoryProgress';

export const DEFAULT_STORY_PROGRESS: StoryProgress = {
  version: 7,
  completedBosses: [],
  completedStages: [],
  unlockedCharacters: ['deidara'],
  unlockedStages: ['hiddenLeaf'],
  unlockedUpgrades: ['extraClay', 'blastTraining', 'quickUltimate'],
  selectedUpgrade: 'extraClay',
  lastCharacter: 'deidara',
  lastStage: 'hiddenLeaf',
  currentFlowStep: 'exploration',
  objectiveProgress: {},
  missionResults: {},
  fragments: {},
  reputation: {},
  discoveredSecrets: [],
  rareScrolls: [],
  storyCompleted: false,
  currency: 0,
  pack: [],
  upgradeRanks: {},
  paidClears: [],
  paidSecrets: [],
  lastMission: null,
  completedRequests: [],
  stallSpend: null,
  claimedSecretSets: [],
  scarf: null,
  seenScenes: [],
  unlockNotices: [],
};

const STAGE_IDS = new Set<string>(STAGE_DEFINITIONS.map((stage) => stage.id));

// Story scene ids, as content/storyScenes.ts storySceneId makes them (the
// scenes' words stay out of the first-load bundle).
type ScenePart = 'before' | 'after';
export function sceneKey(stageId: StageId, part: ScenePart): string {
  return `${stageId}:${part}`;
}
const SCENE_IDS = new Set<string>(STAGE_DEFINITIONS.flatMap((stage) => (
  [sceneKey(stage.id, 'before'), sceneKey(stage.id, 'after')]
)));

function stageList(value: unknown): StageId[] {
  return Array.isArray(value)
    ? Array.from(new Set(value.filter((id): id is StageId => STAGE_IDS.has(id))))
    : [];
}

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? Array.from(new Set(value.filter((id): id is string => typeof id === 'string')))
    : [];
}

function wholeAmount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}

/**
 * A save from before the hub (v3 or older) starts with what its finished
 * villages and found secrets would have paid on Normal, so returning players
 * can use the shop at once. Those clears and secrets then count as paid.
 */
export function getHubBackPay(completedStages: StageId[], discoveredSecrets: string[]): number {
  const clears = completedStages.reduce((total, stageId) => (
    total
      + MISSION_REWARDS.firstClear
      + (getCampaignMission(stageId)?.objectives.length ?? 0) * MISSION_REWARDS.objective
  ), 0);
  const secrets = computeMissionEarnings({
    difficulty: 'normal',
    success: false,
    firstClear: false,
    objectivesCompleted: 0,
    newSecrets: discoveredSecrets.length,
    newFragments: discoveredSecrets.filter(isFragmentSecret).length,
  }).total;
  return clears + secrets;
}

function readLastMission(value: unknown): LastMissionReport | null {
  if (typeof value !== 'object' || value === null) return null;
  const report = value as Partial<LastMissionReport>;
  if (typeof report.key !== 'string' || !report.stageId || !STAGE_IDS.has(report.stageId)) {
    return null;
  }
  const earnings: Partial<MissionReportEarnings> = report.earnings ?? {
    clear: 0, objectives: 0, secrets: 0, total: 0
  };
  const requests = Array.isArray(report.requests)
    ? report.requests.filter((item) => typeof item?.id === 'string').map((item) => ({
      id: item.id,
      embers: wholeAmount(item.embers),
      reputation: wholeAmount(item.reputation),
    }))
    : [];
  return {
    key: report.key,
    stageId: report.stageId,
    difficulty: isDifficultyId(report.difficulty) ? report.difficulty : 'normal',
    success: report.success === true,
    earnings: {
      clear: wholeAmount(earnings.clear),
      objectives: wholeAmount(earnings.objectives),
      secrets: wholeAmount(earnings.secrets),
      ...(earnings.requests ? { requests: wholeAmount(earnings.requests) } : {}),
      total: wholeAmount(earnings.total),
    },
    ...(requests.length ? { requests } : {}),
  };
}

function readStallSpend(value: unknown): StallSpendRecord | null {
  if (typeof value !== 'object' || value === null) return null;
  const record = value as Partial<StallSpendRecord>;
  return typeof record.key === 'string' ? { key: record.key, amount: wholeAmount(record.amount) } : null;
}

function migrateHub(
  stored: Partial<StoryProgress>,
  base: Pick<StoryProgress, 'completedStages' | 'discoveredSecrets'>
): Pick<StoryProgress, 'currency' | 'pack' | 'upgradeRanks' | 'paidClears' | 'paidSecrets' | 'lastMission'> {
  const hubSave = typeof stored.version === 'number' && stored.version >= HUB_SAVE_VERSION;
  if (!hubSave) {
    const completed = stageList(base.completedStages);
    const secrets = stringList(base.discoveredSecrets);
    return {
      currency: getHubBackPay(completed, secrets),
      pack: [],
      upgradeRanks: {},
      paidClears: completed,
      paidSecrets: secrets,
      lastMission: null,
    };
  }
  const upgradeRanks = normalizeUpgradeRanks(stored.upgradeRanks);
  return {
    currency: wholeAmount(stored.currency),
    pack: normalizePack(stored.pack, upgradeRanks),
    upgradeRanks,
    paidClears: stageList(stored.paidClears),
    paidSecrets: stringList(stored.paidSecrets),
    lastMission: readLastMission(stored.lastMission),
  };
}

function isScarfId(value: unknown): value is ScarfId {
  return value === 'ember' || (typeof value === 'string' && STAGE_IDS.has(value));
}

/**
 * The v6 fields. A v5 save that already reached Honored keeps wearing the
 * ember scarf it wore before the scarf became a choice, and the scenes of
 * villages it already cleared count as seen (they replay from the hub).
 */
function migrateStory(
  stored: Partial<StoryProgress>,
  base: Pick<StoryProgress, 'completedStages' | 'reputation'>
): Pick<StoryProgress, 'claimedSecretSets' | 'scarf' | 'seenScenes'> {
  const storySave = typeof stored.version === 'number' && stored.version >= 6;
  if (!storySave) {
    const completed = stageList(base.completedStages);
    const honored = reputationTier(totalReputation(base.reputation ?? {})).id
      === HONORED_COSMETIC_TIER;
    return {
      claimedSecretSets: [],
      scarf: honored ? 'ember' : null,
      seenScenes: completed.flatMap((stageId) => [
        sceneKey(stageId, 'before'), sceneKey(stageId, 'after'),
      ]),
    };
  }
  return {
    claimedSecretSets: stageList(stored.claimedSecretSets),
    scarf: isScarfId(stored.scarf) ? stored.scarf : null,
    seenScenes: stringList(stored.seenScenes).filter((id) => SCENE_IDS.has(id)),
  };
}

/** What a discovery or a load unlocked by fragments, and the save after it. */
export interface FragmentUnlockResult {
  progress: StoryProgress;
  // Shinobi unlocked just now, in campaign order (none if all were unlocked).
  unlocked: CharacterId[];
}

/**
 * Counts each shinobi's fragments from the secrets found, and unlocks any
 * still locked whose fragments are all found. Each one it unlocks gets the
 * hub's unlock card. Clearing the village unlocks the same shinobi
 * (completeCampaignStage): whichever comes first.
 */
export function applyFragmentUnlocks(progress: StoryProgress): FragmentUnlockResult {
  const unlocked = fragmentUnlocks(progress.discoveredSecrets, progress.unlockedCharacters);
  return {
    unlocked,
    progress: {
      ...progress,
      fragments: countCharacterFragments(progress.discoveredSecrets),
      unlockedCharacters: unlocked.length
        ? [...progress.unlockedCharacters, ...unlocked]
        : progress.unlockedCharacters,
      unlockNotices: unlocked.length
        ? Array.from(new Set([...progress.unlockNotices, ...unlocked]))
        : progress.unlockNotices,
    },
  };
}

const CHARACTER_IDS = new Set<string>(CHARACTER_DEFINITIONS.map((character) => character.id));

function characterList(value: unknown): CharacterId[] {
  return Array.isArray(value)
    ? Array.from(new Set(value.filter((id): id is CharacterId => CHARACTER_IDS.has(id))))
    : [];
}

function migrateStoryProgress(stored: Partial<StoryProgress>): StoryProgress {
  const migrated: StoryProgress = {
    ...DEFAULT_STORY_PROGRESS,
    ...stored,
    version: 7,
    completedBosses: stored.completedBosses ?? DEFAULT_STORY_PROGRESS.completedBosses,
    completedStages: stored.completedStages ?? DEFAULT_STORY_PROGRESS.completedStages,
    unlockedCharacters: stored.unlockedCharacters
      ?? DEFAULT_STORY_PROGRESS.unlockedCharacters,
    unlockedStages: stored.unlockedStages ?? DEFAULT_STORY_PROGRESS.unlockedStages,
    unlockedUpgrades: stored.unlockedUpgrades ?? DEFAULT_STORY_PROGRESS.unlockedUpgrades,
    objectiveProgress: stored.objectiveProgress ?? {},
    missionResults: stored.missionResults ?? {},
    fragments: stored.fragments ?? {},
    reputation: stored.reputation ?? {},
    discoveredSecrets: stored.discoveredSecrets ?? [],
    rareScrolls: stored.rareScrolls ?? [],
    storyCompleted: stored.storyCompleted ?? false,
  };
  // v7: fragments count for the shinobi they unlock, not for the finder, so
  // every save's counts are worked out again from the secrets it found. A
  // save that already found a shinobi's fragments unlocks that shinobi now.
  return applyFragmentUnlocks({
    ...migrated,
    version: 7,
    ...migrateHub(stored, migrated),
    // v4 and older saves start the village square with no requests done.
    completedRequests: stringList(stored.completedRequests),
    stallSpend: readStallSpend(stored.stallSpend),
    ...migrateStory(stored, migrated),
    unlockNotices: characterList(stored.unlockNotices),
  }).progress;
}

export function loadStoryProgress(): StoryProgress {
  const stored = localStorage.getItem(STORY_PROGRESS_KEY);
  if (!stored) return DEFAULT_STORY_PROGRESS;
  try {
    return migrateStoryProgress(JSON.parse(stored));
  } catch {
    return DEFAULT_STORY_PROGRESS;
  }
}

export function saveStoryProgress(progress: StoryProgress): void {
  localStorage.setItem(STORY_PROGRESS_KEY, JSON.stringify(progress));
}

export function selectStoryLoadout(
  characterId: CharacterId,
  stageId: StageId,
  upgradeId: StoryUpgradeId
): StoryProgress {
  const progress = loadStoryProgress();
  const next: StoryProgress = {
    ...progress,
    lastCharacter: characterId,
    lastStage: stageId,
    selectedUpgrade: upgradeId,
    currentFlowStep: 'exploration',
  };
  saveStoryProgress(next);
  return next;
}

export function completeCampaignStage(stageId: StageId, bossId: BossId): StoryProgress {
  const progress = loadStoryProgress();
  const campaignVillage = getCampaignVillage(stageId);
  const nextStageId = getNextCampaignStageId(stageId);
  const next: StoryProgress = {
    ...progress,
    completedBosses: Array.from(new Set([...progress.completedBosses, bossId])),
    completedStages: Array.from(new Set([...progress.completedStages, stageId])),
    missionResults: {
      ...progress.missionResults,
      [stageId]: 'success',
    },
    reputation: {
      ...progress.reputation,
      [stageId]: (progress.reputation[stageId] ?? 0) + 10,
    },
    unlockedCharacters: Array.from(new Set([
      ...progress.unlockedCharacters,
      ...(campaignVillage.rewardCharacter ? [campaignVillage.rewardCharacter] : []),
    ])),
    unlockedStages: Array.from(new Set([
      ...progress.unlockedStages,
      stageId,
      ...(nextStageId ? [nextStageId] : []),
    ])),
    unlockedUpgrades: Array.from(new Set([
      ...progress.unlockedUpgrades,
      ...(campaignVillage.rewardUpgrade ? [campaignVillage.rewardUpgrade] : []),
    ])),
    lastStage: nextStageId ?? stageId,
    currentFlowStep: nextStageId ? 'exploration' : 'reward',
    storyCompleted: !nextStageId,
  };
  saveStoryProgress(next);
  return next;
}

/**
 * Saves the secrets a mission found (each once). A fragment counts for the
 * shinobi it unlocks, whoever found it; finding a shinobi's last fragment
 * unlocks them at once, mid-mission, and `unlocked` names them.
 */
export function recordCampaignDiscoveries(
  stageId: StageId,
  secretIds: string[]
): FragmentUnlockResult {
  const progress = loadStoryProgress();
  const nextSecretIds = secretIds.filter((secretId) => (
    !progress.discoveredSecrets.includes(secretId)
  ));
  if (nextSecretIds.length === 0) return { progress, unlocked: [] };

  const rareScrolls = nextSecretIds.filter((secretId) => (
    secretId.includes('scroll-cache')
  ));
  const result = applyFragmentUnlocks({
    ...progress,
    discoveredSecrets: Array.from(new Set([
      ...progress.discoveredSecrets,
      ...nextSecretIds,
    ])),
    rareScrolls: Array.from(new Set([
      ...progress.rareScrolls,
      ...rareScrolls,
    ])),
    reputation: {
      ...progress.reputation,
      [stageId]: (progress.reputation[stageId] ?? 0) + nextSecretIds.length,
    },
  });
  saveStoryProgress(result.progress);
  return result;
}

/** The hub showed its unlock cards: they do not show again. */
export function clearUnlockNotices(): StoryProgress {
  const progress = loadStoryProgress();
  if (progress.unlockNotices.length === 0) return progress;
  const next: StoryProgress = { ...progress, unlockNotices: [] };
  saveStoryProgress(next);
  return next;
}

export function getStoryUpgrade(id: StoryUpgradeId): StoryUpgradeDefinition {
  return STORY_UPGRADES.find((upgrade) => upgrade.id === id) ?? STORY_UPGRADES[0];
}

/**
 * What a mission deploys with: the packed consumables (now spent, so the pack
 * is empty afterwards) and the permanent upgrade ranks.
 */
export function takeMissionLoadout(): { progress: StoryProgress; loadout: CampaignLoadout } {
  const progress = loadStoryProgress();
  const loadout: CampaignLoadout = {
    consumables: [...progress.pack],
    upgrades: { ...progress.upgradeRanks },
  };
  if (progress.pack.length === 0) return { progress, loadout };
  const next: StoryProgress = { ...progress, pack: [] };
  saveStoryProgress(next);
  return { progress: next, loadout };
}
