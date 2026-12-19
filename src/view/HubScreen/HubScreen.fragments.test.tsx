import React from 'react';
import {
  fireEvent, render, screen, within,
} from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ThemeProvider } from '@mui/material/styles';
import theme from '../../theme/InstructionsTheme';
import { HubScreen } from './HubScreen';
import {
  StoryProgress, loadStoryProgress, recordCampaignDiscoveries, saveStoryProgress,
} from '../../story/progress';

function renderHub(route = '/hub/hiddenMist') {
  return render(
    <ThemeProvider theme={theme}>
      <MemoryRouter initialEntries={[route]}>
        <Routes>
          <Route path="/hub/:stageId" element={<HubScreen />} />
          <Route path="*" element={null} />
        </Routes>
      </MemoryRouter>
    </ThemeProvider>
  );
}

function storeProgress(changes: Partial<StoryProgress>): void {
  saveStoryProgress({ ...loadStoryProgress(), ...changes });
}

// Leaf and Sand cleared, the Mist reached and its scene seen.
const AT_MIST: Partial<StoryProgress> = {
  completedStages: ['hiddenLeaf', 'hiddenSand'],
  unlockedCharacters: ['deidara', 'naruto', 'gaara'],
  unlockedStages: ['hiddenLeaf', 'hiddenSand', 'hiddenMist'],
  lastStage: 'hiddenMist',
  seenScenes: ['hiddenMist:before'],
};

describe('HubScreen: character fragments', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('shows each shinobi\'s fragment count and where to find the rest', () => {
    storeProgress(AT_MIST);
    renderHub();

    const card = screen.getByRole('region', { name: 'Shinobi · 3 of 6 unlocked' });
    const rows = within(within(card).getByRole('list', { name: 'character fragments' }))
      .getAllByRole('listitem').map((row) => row.textContent);
    expect(rows).toEqual([
      'Naruto0/1 fragmentsUnlocked',
      'Gaara0/1 fragmentsUnlocked',
      'Itachi0/1 fragmentsLocked · in Hidden Mist',
      'Minato0/1 fragmentsLocked · in Hidden Cloud',
      'Sasuke0/1 fragmentsLocked · in Hidden Stone',
    ]);
    // Nothing unlocked by fragments: no unlock card.
    expect(screen.queryByRole('region', { name: /^\w+ unlocked$/ })).not.toBeInTheDocument();
  });

  it('greets a shinobi their fragments unlocked once, then counts them as found', () => {
    storeProgress(AT_MIST);
    // The Mist mission found Itachi's fragment and was lost.
    recordCampaignDiscoveries('hiddenMist', ['hiddenMist-archive-fragment']);
    const { unmount } = renderHub();

    const notice = screen.getByRole('region', { name: 'Itachi unlocked' });
    expect(notice).toHaveTextContent(
      'You found the character fragment sealed in Hidden Mist. Itachi is ready on the Mission Deck.'
    );
    expect(notice.querySelector('svg[data-cast="itachi"]')).not.toBeNull();
    const card = screen.getByRole('region', { name: 'Shinobi · 4 of 6 unlocked' });
    expect(card).toHaveTextContent('Itachi1/1 fragmentsUnlocked');
    // Shown on this visit only.
    expect(loadStoryProgress().unlockNotices).toEqual([]);
    unmount();

    renderHub();
    expect(screen.queryByRole('region', { name: 'Itachi unlocked' })).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Shinobi · 4 of 6 unlocked' })).toBeInTheDocument();
  });

  it('says on the Secrets tab which shinobi a village fragment unlocks', () => {
    storeProgress(AT_MIST);
    renderHub();
    fireEvent.click(screen.getByRole('button', { name: 'Secrets' }));
    const mist = screen.getByRole('list', { name: 'Hidden Mist secrets' });
    const fragment = within(mist).getAllByRole('listitem')[1];
    expect(fragment).toHaveTextContent('A Character Fragment of Itachi: finding it unlocks Itachi.');
  });
});
