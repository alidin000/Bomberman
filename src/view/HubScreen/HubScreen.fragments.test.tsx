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

const MIST = {
  rooms: ['hiddenMist-archive-fragment', 'hiddenMist-zetsu-burrow'],
  match: ['hiddenMist-fragment-mini-boss', 'hiddenMist-fragment-event', 'hiddenMist-fragment-request'],
};

describe('HubScreen: character fragments', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('shows each village\'s fragment count, its reward and what is still to find', () => {
    storeProgress(AT_MIST);
    recordCampaignDiscoveries('hiddenMist', MIST.rooms, []);
    renderHub();

    const card = screen.getByRole('region', { name: 'Shinobi · 3 of 6 unlocked' });
    const rows = within(within(card).getByRole('list', { name: 'character fragments' }))
      .getAllByRole('listitem');
    expect(rows.map((row) => row.textContent?.split('Still to find')[0])).toEqual([
      'Naruto0/5 fragmentsUnlocked',
      'Gaara0/5 fragmentsUnlocked',
      'Itachi2/5 fragmentsLocked · in Hidden Mist',
      'Minato0/5 fragmentsLocked · in Hidden Cloud',
      'Sasuke0/5 fragmentsLocked · in Hidden Stone',
      'Deidara · Sand Guard Charm0/5 fragmentsLocked · in Akatsuki Hideout',
      'One Banner scarf0/5 fragmentsLocked · in Great Shinobi War',
    ]);
    // Only what is left, and only while the reward is still locked.
    expect(rows[2]).toHaveTextContent(
      'Still to find: Confront Haku; Protect Mist Relay Shrine through the Dense Fog; Finish the board request "Harbour Lanterns".'
    );
    expect(rows[0]).not.toHaveTextContent('Still to find');
    // Nothing unlocked by fragments: no unlock card, only the roster.
    expect(screen.queryAllByRole('region', { name: /unlocked$/ })).toEqual([card]);
  });

  it('greets what a village\'s five unlocked once, then counts them as found', () => {
    storeProgress(AT_MIST);
    // The Mist mission found Itachi's last fragment and was lost.
    recordCampaignDiscoveries('hiddenMist', MIST.rooms, MIST.match);
    const { unmount } = renderHub();

    const notice = screen.getByRole('region', { name: 'Itachi unlocked' });
    expect(notice).toHaveTextContent(
      'You found all 5 character fragments in Hidden Mist. Itachi is ready on the Mission Deck.'
    );
    expect(notice.querySelector('svg[data-cast="itachi"]')).not.toBeNull();
    const card = screen.getByRole('region', { name: 'Shinobi · 4 of 6 unlocked' });
    expect(card).toHaveTextContent('Itachi5/5 fragmentsUnlocked');
    // Shown on this visit only.
    expect(loadStoryProgress().unlockNotices).toEqual([]);
    unmount();

    renderHub();
    expect(screen.queryByRole('region', { name: 'Itachi unlocked' })).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Shinobi · 4 of 6 unlocked' })).toBeInTheDocument();
  });

  it('greets the war\'s One Banner, with no portrait', () => {
    storeProgress(AT_MIST);
    recordCampaignDiscoveries(
      'greatShinobiWar',
      ['greatShinobiWar-archive-fragment', 'greatShinobiWar-zetsu-burrow'],
      ['greatShinobiWar-fragment-mini-boss', 'greatShinobiWar-fragment-event', 'greatShinobiWar-fragment-request']
    );
    renderHub();

    const notice = screen.getByRole('region', { name: 'One Banner scarf unlocked' });
    expect(notice).toHaveTextContent(
      "You found all 5 of the war's fragments in Great Shinobi War. The One Banner scarf is ready to wear: pick it under Scarf."
    );
    expect(notice.querySelector('svg')).toBeNull();
  });

  it('says on the Secrets tab whose fragment each room holds', () => {
    storeProgress(AT_MIST);
    renderHub();
    fireEvent.click(screen.getByRole('button', { name: 'Secrets' }));
    const mist = screen.getByRole('list', { name: 'Hidden Mist secrets' });
    const fragment = within(mist).getAllByRole('listitem')[1];
    expect(fragment).toHaveTextContent(
      "A Character Fragment, one of Itachi's 5: find them all to unlock Itachi."
    );
  });
});
