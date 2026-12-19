import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

const STORY_KEY = 'shinobiArenaStoryProgress';

const MIST_ROOMS = ['hiddenMist-archive-fragment', 'hiddenMist-zetsu-burrow'];

// A save from before five fragments (v6): Leaf and Sand cleared, the Mist
// mission lost after its archive room and burrow were found and its lantern
// request was done. Itachi is still locked in it.
const V6_SAVE = {
  version: 6,
  completedBosses: ['kurama', 'shukaku'],
  completedStages: ['hiddenLeaf', 'hiddenSand'],
  unlockedCharacters: ['deidara', 'naruto', 'gaara'],
  unlockedStages: ['hiddenLeaf', 'hiddenSand', 'hiddenMist'],
  unlockedUpgrades: ['extraClay', 'blastTraining', 'quickUltimate'],
  selectedUpgrade: 'extraClay',
  lastCharacter: 'deidara',
  lastStage: 'hiddenMist',
  currentFlowStep: 'exploration',
  objectiveProgress: {},
  missionResults: { hiddenLeaf: 'success', hiddenSand: 'success', hiddenMist: 'failed' },
  fragments: { deidara: 1 },
  reputation: { hiddenLeaf: 10, hiddenSand: 10, hiddenMist: 2 },
  discoveredSecrets: MIST_ROOMS,
  rareScrolls: [],
  storyCompleted: false,
  currency: 160,
  pack: [],
  upgradeRanks: {},
  paidClears: ['hiddenLeaf', 'hiddenSand'],
  paidSecrets: MIST_ROOMS,
  lastMission: null,
  completedRequests: ['mist-ferry-lamps'],
  stallSpend: null,
  claimedSecretSets: [],
  scarf: null,
  seenScenes: ['hiddenLeaf:before', 'hiddenLeaf:after', 'hiddenSand:before', 'hiddenSand:after'],
};

// The same player a mission later, as the game saves it: Haku beaten, the
// fifth Mist fragment, so Itachi unlocked before the Mist was cleared.
const MIST_FIVE = [
  ...MIST_ROOMS,
  'hiddenMist-fragment-request',
  'hiddenMist-fragment-event',
  'hiddenMist-fragment-mini-boss',
];
const V7_AT_FIVE = {
  ...V6_SAVE,
  version: 7,
  unlockedCharacters: ['deidara', 'naruto', 'gaara', 'itachi'],
  fragments: { naruto: 2, gaara: 2, itachi: 5 },
  foundFragments: [
    'hiddenLeaf-fragment-mini-boss', 'hiddenLeaf-fragment-event',
    'hiddenSand-fragment-mini-boss', 'hiddenSand-fragment-event',
    ...MIST_FIVE,
  ],
  unlockNotices: ['hiddenMist'],
  newShinobi: ['itachi'],
};

async function seedSave(page: Page, save: object) {
  // Only the first load: later loads must see what the game saved.
  await page.addInitScript(({ key, value }) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(value));
  }, { key: STORY_KEY, value: save });
}

async function openSoloDeck(page: Page) {
  const solo = page.getByRole('group', { name: 'game mode' })
    .getByRole('button', { name: /^Solo Campaign/ });
  await solo.click();
}

test('character fragments: an old save keeps its fragments, and the hub and deck count to five', async ({ page }) => {
  await seedSave(page, V6_SAVE);
  await page.goto('/hub/hiddenMist');
  await expect(page.getByRole('dialog', { name: 'Hidden Mist Hub' })).toBeVisible();

  // Three of Itachi's five: no unlock yet.
  await expect(page.getByRole('region', { name: 'Itachi unlocked' })).toHaveCount(0);
  const roster = page.getByRole('region', { name: 'Shinobi · 3 of 6 unlocked' });
  await roster.scrollIntoViewIfNeeded();
  await expect(roster).toBeVisible();
  const row = (name: string) => roster.getByRole('listitem').filter({ hasText: name });
  await expect(row('Itachi')).toContainText('3/5 fragments');
  await expect(row('Itachi')).toContainText('Locked · in Hidden Mist');
  await expect(row('Itachi')).toContainText(
    'Still to find: Confront Haku; Protect Mist Relay Shrine through the Dense Fog.'
  );
  // The cleared Leaf counts its mini-boss and event.
  await expect(row('Naruto')).toContainText('2/5 fragments');
  await expect(row('Naruto')).toContainText('Unlocked');

  // The Mission Deck: Itachi stays locked and says how far his fragments are.
  await page.getByRole('button', { name: 'Mission Deck' }).click();
  await expect(page).toHaveURL(/\/config$/);
  await openSoloDeck(page);
  const itachi = page.getByRole('button', { name: 'Itachi player 1, locked' });
  await expect(itachi).toBeDisabled();
  await expect(itachi).toContainText('or 3/5 fragments');
  await expect(itachi).toHaveAccessibleDescription(
    'Clear Hidden Mist, or find its fragments there: 3 of 5 found.'
  );
});

test('character fragments: the fifth unlocks Itachi, greeted once and "New" on the deck until shown', async ({ page }) => {
  await seedSave(page, V7_AT_FIVE);
  await page.goto('/hub/hiddenMist');
  await expect(page.getByRole('dialog', { name: 'Hidden Mist Hub' })).toBeVisible();

  const notice = page.getByRole('region', { name: 'Itachi unlocked' });
  await expect(notice).toBeVisible();
  await expect(notice).toContainText(
    'You found all 5 character fragments in Hidden Mist. Itachi is ready on the Mission Deck.'
  );
  const roster = page.getByRole('region', { name: 'Shinobi · 4 of 6 unlocked' });
  await roster.scrollIntoViewIfNeeded();
  await expect(roster.getByRole('listitem').filter({ hasText: 'Itachi' })).toContainText('5/5 fragmentsUnlocked');

  // The deck marks him new; picking him takes the mark off.
  await page.getByRole('button', { name: 'Mission Deck' }).click();
  await expect(page).toHaveURL(/\/config$/);
  await openSoloDeck(page);
  const fresh = page.getByRole('button', { name: 'Itachi player 1, new' });
  await expect(fresh).toBeEnabled();
  await expect(fresh).toContainText('New');
  await fresh.click();
  const itachi = page.getByRole('button', { name: 'Itachi player 1', exact: true });
  await expect(itachi).toHaveAttribute('aria-pressed', 'true');
  await expect(itachi).not.toContainText('New');

  // A fresh load of the deck and the hub: no mark, no second card.
  await page.reload();
  await openSoloDeck(page);
  await expect(page.getByRole('button', { name: 'Itachi player 1', exact: true })).not.toContainText('New');
  await page.goto('/hub/hiddenMist');
  await expect(page.getByRole('dialog', { name: 'Hidden Mist Hub' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Shinobi · 4 of 6 unlocked' })).toBeAttached();
  await expect(page.getByRole('region', { name: 'Itachi unlocked' })).toHaveCount(0);
});
