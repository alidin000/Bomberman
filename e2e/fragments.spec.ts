import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

const STORY_KEY = 'shinobiArenaStoryProgress';

// A save from before fragments unlocked anyone (v6): Leaf and Sand cleared,
// the Mist mission lost after its archive fragment was found. Itachi is
// still locked in it.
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
  reputation: { hiddenLeaf: 10, hiddenSand: 10, hiddenMist: 1 },
  discoveredSecrets: ['hiddenMist-archive-fragment'],
  rareScrolls: [],
  storyCompleted: false,
  currency: 160,
  pack: [],
  upgradeRanks: {},
  paidClears: ['hiddenLeaf', 'hiddenSand'],
  paidSecrets: ['hiddenMist-archive-fragment'],
  lastMission: null,
  completedRequests: [],
  stallSpend: null,
  claimedSecretSets: [],
  scarf: null,
  seenScenes: ['hiddenLeaf:before', 'hiddenLeaf:after', 'hiddenSand:before', 'hiddenSand:after'],
};

async function seedOldSave(page: Page) {
  // Only the first load: later loads must see what the game saved.
  await page.addInitScript(({ key, save }) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(save));
  }, { key: STORY_KEY, save: V6_SAVE });
}

test('character fragments: an old save unlocks Itachi, and the hub and deck show the counts', async ({ page }) => {
  await seedOldSave(page);
  await page.goto('/hub/hiddenMist');
  await expect(page.getByRole('dialog', { name: 'Hidden Mist Hub' })).toBeVisible();

  // The unlock card, once, on this arrival.
  const notice = page.getByRole('region', { name: 'Itachi unlocked' });
  await expect(notice).toBeVisible();
  await expect(notice).toContainText('You found the character fragment sealed in Hidden Mist.');

  // Every shinobi's fragment count, and where the rest are.
  const roster = page.getByRole('region', { name: 'Shinobi · 4 of 6 unlocked' });
  await roster.scrollIntoViewIfNeeded();
  await expect(roster).toBeVisible();
  const row = (name: string) => roster.getByRole('listitem').filter({ hasText: name });
  await expect(row('Itachi')).toContainText('1/1 fragments');
  await expect(row('Itachi')).toContainText('Unlocked');
  await expect(row('Minato')).toContainText('0/1 fragments');
  await expect(row('Minato')).toContainText('Locked · in Hidden Cloud');

  // The Mission Deck: Itachi can be picked; Minato says what unlocks him.
  await page.getByRole('button', { name: 'Mission Deck' }).click();
  await expect(page).toHaveURL(/\/config$/);
  const solo = page.getByRole('group', { name: 'game mode' })
    .getByRole('button', { name: /^Solo Campaign/ });
  await solo.click();
  const itachi = page.getByRole('button', { name: 'Itachi player 1' });
  await expect(itachi).toBeEnabled();
  await itachi.click();
  await expect(itachi).toHaveAttribute('aria-pressed', 'true');
  const minato = page.getByRole('button', { name: 'Minato player 1, locked' });
  await expect(minato).toBeDisabled();
  await expect(minato).toContainText('Clear Hidden Cloud');
  await expect(minato).toContainText('or 0/1 fragments');
  await expect(minato).toHaveAccessibleDescription(
    'Clear Hidden Cloud, or find its fragments there: 0 of 1 found.'
  );

  // Back at the hub (a fresh load of the saved game): no second card.
  await page.goto('/hub/hiddenMist');
  await expect(page.getByRole('dialog', { name: 'Hidden Mist Hub' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Shinobi · 4 of 6 unlocked' })).toBeAttached();
  await expect(page.getByRole('region', { name: 'Itachi unlocked' })).toHaveCount(0);
});
