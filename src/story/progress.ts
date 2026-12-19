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
import { isScarfId } from '../content/scarves';
import {
  completeFragmentSets,
  countCharacterFragments,
  fragmentSetOf,
  fragmentsInSave,
  fragmentsOfClear,
  getFragmentSet,
} from '../content/characterFragments';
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

/**
 * What the last won online boss raid paid this save (story/raidRewards.ts).
 * The room server sends the amounts; the first clear's part is paid only if
 * this save had never won that raid.
 */
export interface RaidRewardReport {
  // The server's name for the finished raid: a raid is never paid twice.
  key: string;
  stageId: StageId;
  difficulty: DifficultyId;
  embers: number;
  firstClearEmbers: number;
}

export const STORY_PROGRESS_VERSION = 8;
// v4 brought the hub economy; older saves get its back pay.
const HUB_SAVE_VERSION = 4;

export interface StoryProgress {
  version: 8;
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
  // v7: each owner's character fragments found (content/characterFragments),
  // counted from foundFragments. Before v7 it counted per finder.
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
  // v7: every character fragment found, by source id (five per village).
  foundFragments: string[];
  // v7: villages whose five fragments just gave their reward (a shinobi,
  // Deidara's charm, the war's scarf) and whose card the hub has not shown.
  unlockNotices: StageId[];
  // v7: shinobi unlocked since the Mission Deck last showed them: "New".
  newShinobi: CharacterId[];
  // v8: online boss raids this save has won (by village), whose first-clear
  // Embers are paid, and what the last won raid paid.
  raidClears: StageId[];
  lastRaid: RaidRewardReport | null;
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
  version: 8,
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
  foundFragments: [],
  unlockNotices: [],
  newShinobi: [],
  raidClears: [],
  lastRaid: null,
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

function readLastRaid(value: unknown): RaidRewardReport | null {
  if (typeof value !== 'object' || value === null) return null;
  const report = value as Partial<RaidRewardReport>;
  if (typeof report.key !== 'string' || !report.stageId || !STAGE_IDS.has(report.stageId)) {
    return null;
  }
  return {
    key: report.key,
    stageId: report.stageId,
    difficulty: isDifficultyId(report.difficulty) ? report.difficulty : 'normal',
    embers: wholeAmount(report.embers),
    firstClearEmbers: wholeAmount(report.firstClearEmbers),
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
  // Villages whose fragments gave their reward just now, in campaign order
  // (none if every reward was already had).
  unlocked: StageId[];
}

/**
 * Saves the fragments found (`found`, and the secret rooms and finished
 * requests the save already holds), and gives the reward of every village
 * whose five are now all found: its shinobi, Deidara's charm or the war's
 * scarf. Each one given gets the hub's card, and a shinobi the deck's "New".
 * Clearing the village gives the same shinobi or charm
 * (completeCampaignStage): whichever comes first. Nothing is ever taken
 * back, so a shinobi unlocked with fewer fragments stays unlocked.
 */
export function applyFragmentUnlocks(
  progress: StoryProgress,
  found: readonly string[] = []
): FragmentUnlockResult {
  const foundFragments = Array.from(new Set([
    ...progress.foundFragments,
    ...fragmentsInSave(progress.discoveredSecrets, progress.completedRequests),
    ...found.filter((id) => fragmentSetOf(id)),
  ]));
  const wasComplete = new Set(completeFragmentSets(progress.foundFragments)
    .map((set) => set.stageId));
  const given = completeFragmentSets(foundFragments).filter(({ stageId, reward }) => {
    if (reward.kind === 'shinobi') return !progress.unlockedCharacters.includes(reward.characterId);
    if (reward.kind === 'upgrade') return !progress.unlockedUpgrades.includes(reward.upgradeId);
    // The scarf is only ever the fragments' reward.
    return !wasComplete.has(stageId);
  });
  const shinobi = given.flatMap(({ reward }) => (reward.kind === 'shinobi' ? [reward.characterId] : []));
  const upgrades = given.flatMap(({ reward }) => (reward.kind === 'upgrade' ? [reward.upgradeId] : []));
  const unlocked = given.map((set) => set.stageId);
  return {
    unlocked,
    progress: {
      ...progress,
      foundFragments,
      fragments: countCharacterFragments(foundFragments),
      unlockedCharacters: shinobi.length
        ? [...progress.unlockedCharacters, ...shinobi]
        : progress.unlockedCharacters,
      unlockedUpgrades: upgrades.length
        ? [...progress.unlockedUpgrades, ...upgrades]
        : progress.unlockedUpgrades,
      unlockNotices: unlocked.length
        ? Array.from(new Set([...progress.unlockNotices, ...unlocked]))
        : progress.unlockNotices,
      newShinobi: shinobi.length
        ? Array.from(new Set([...progress.newShinobi, ...shinobi]))
        : progress.newShinobi,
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
    version: 8,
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
  // v7: fragments count for the shinobi they unlock, not for the finder, and
  // each village has five. An older save keeps the ones it can prove: its
  // secret rooms and finished requests, and the mini-boss and event of each
  // village it cleared. One whose five are all found gets the reward now.
  const fragmentSave = typeof stored.version === 'number' && stored.version >= 7;
  return applyFragmentUnlocks({
    ...migrated,
    version: 8,
    ...migrateHub(stored, migrated),
    // v4 and older saves start the village square with no requests done.
    completedRequests: stringList(stored.completedRequests),
    stallSpend: readStallSpend(stored.stallSpend),
    ...migrateStory(stored, migrated),
    foundFragments: stringList(stored.foundFragments).filter((id) => fragmentSetOf(id)),
    unlockNotices: stageList(stored.unlockNotices).filter((id) => getFragmentSet(id)),
    newShinobi: characterList(stored.newShinobi),
    // v8: a v7 or older save has won no raid.
    raidClears: stageList(stored.raidClears),
    lastRaid: readLastRaid(stored.lastRaid),
  }, fragmentSave ? [] : stageList(migrated.completedStages).flatMap(fragmentsOfClear)).progress;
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
  const { rewardCharacter } = campaignVillage;
  // The deck marks the shinobi "New", unless their fragments came first.
  const newShinobi = rewardCharacter && !progress.unlockedCharacters.includes(rewardCharacter)
    ? [rewardCharacter]
    : [];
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
      ...(rewardCharacter ? [rewardCharacter] : []),
    ])),
    newShinobi: Array.from(new Set([...progress.newShinobi, ...newShinobi])),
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
 * Saves the secrets and fragments a mission found (each once). A fragment
 * counts for the shinobi it unlocks, whoever found it; finding a village's
 * last fragment gives its reward at once, mid-mission, and `unlocked` names
 * the village.
 */
export function recordCampaignDiscoveries(
  stageId: StageId,
  secretIds: readonly string[],
  fragmentIds: readonly string[] = []
): FragmentUnlockResult {
  const progress = loadStoryProgress();
  const nextSecretIds = secretIds.filter((secretId) => (
    !progress.discoveredSecrets.includes(secretId)
  ));
  const nextFragmentIds = fragmentIds.filter((id) => !progress.foundFragments.includes(id));
  if (nextSecretIds.length === 0 && nextFragmentIds.length === 0) {
    return { progress, unlocked: [] };
  }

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
    // Reputation is for the secrets; a fragment pays nothing more.
    reputation: nextSecretIds.length > 0
      ? {
        ...progress.reputation,
        [stageId]: (progress.reputation[stageId] ?? 0) + nextSecretIds.length,
      }
      : progress.reputation,
  }, nextFragmentIds);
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

/** The Mission Deck showed its new shinobi: no "New" on the next visit. */
export function clearNewShinobi(): StoryProgress {
  const progress = loadStoryProgress();
  if (progress.newShinobi.length === 0) return progress;
  const next: StoryProgress = { ...progress, newShinobi: [] };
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
