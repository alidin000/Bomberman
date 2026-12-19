import React from 'react';
import {
  act, fireEvent, render, screen, waitFor, within,
} from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { vi } from 'vitest';
import { parseMapRows } from '../../engine/mapLoader';
import { defaultMap } from '../../constants/contants';
import { REPLAY_VERSION } from '../../network/replay';
import { REPLAYS_STORAGE_KEY, SavedReplay } from '../../network/replayStorage';
import { REPLAY_TOO_LONG_MESSAGE, readReplayFragment } from '../../network/replayLink';
import { ReplaysScreen } from './ReplaysScreen';

// The viewer runs the 3D scene; here it only shows which replay it got.
vi.mock('../GameScreen/ReplayViewer', () => ({
  ReplayViewer: ({ replay, onExit, exitLabel }: {
    replay: { stream: string }; onExit: () => void; exitLabel: string;
  }) => (
    <section aria-label="replay viewer">
      <output>{replay.stream}</output>
      <button type="button" onClick={onExit}>{exitLabel}</button>
    </section>
  ),
}));

function saved(id: string, savedAt: number, patch: Partial<SavedReplay> = {}): SavedReplay {
  return {
    id,
    savedAt,
    summary: {
      players: ['P1 Naruto', 'P2 Gaara'],
      result: 'Naruto wins the match!',
      selectedMap: 'hiddenLeaf',
      rounds: 3,
      durationMs: 125_000,
    },
    replay: {
      version: REPLAY_VERSION,
      config: {
        mode: 'local',
        numPlayers: 2,
        totalRounds: 3,
        selectedMap: 'hiddenLeaf',
        map: parseMapRows(defaultMap),
        controllers: ['human', 'cpu-hard'],
        seed: 7,
      },
      stream: 't3m1r',
    },
    ...patch,
  };
}

function store(entries: unknown[]) {
  localStorage.setItem(REPLAYS_STORAGE_KEY, JSON.stringify(entries));
}

function showReplays() {
  render(
    <MemoryRouter initialEntries={['/replays']}>
      <Routes>
        <Route path="/replays" element={<ReplaysScreen />} />
        <Route path="/" element={<p>Title screen</p>} />
      </Routes>
    </MemoryRouter>
  );
  return within(screen.getByRole('list', { name: 'saved replays' }));
}

describe('ReplaysScreen', () => {
  beforeEach(() => localStorage.clear());

  it('lists kept matches newest first, with map, rounds, fighters and result', () => {
    const newer = saved('b', Date.UTC(2026, 11, 19, 14, 5));
    store([newer, saved('a', Date.UTC(2026, 11, 18, 9, 0), {
      summary: { ...newer.summary, players: ['P1 Sasuke', 'P2 Itachi'], result: 'Draw!' },
    })]);
    const list = showReplays();

    const cards = list.getAllByRole('listitem');
    expect(cards).toHaveLength(2);
    expect(cards[0]).toHaveTextContent('Hidden Leaf');
    expect(cards[0]).toHaveTextContent('3 rounds · 2:05');
    // The recorded setup says which seat a CPU played.
    expect(cards[0]).toHaveTextContent('P1 Naruto · P2 Gaara (CPU Hard)');
    expect(cards[0]).toHaveTextContent('Naruto wins the match!');
    expect(cards[1]).toHaveTextContent('Draw!');
    // Arrival lands on the newest one's Watch.
    expect(within(cards[0]).getByRole('button', { name: /^Watch replay: Hidden Leaf/ })).toHaveFocus();
  });

  it('keeps an unplayable replay listed, with why, and only Delete', () => {
    const old = saved('old', 2_000);
    store([
      { ...old, replay: { ...old.replay, version: REPLAY_VERSION - 1 } },
      { id: 'mangled', savedAt: 1_000, replay: 'not a replay' },
    ]);
    const cards = showReplays().getAllByRole('listitem');

    expect(cards[0]).toHaveTextContent('Unplayable: an older version recorded it');
    // Its summary still reads: the player knows which match it was.
    expect(cards[0]).toHaveTextContent('Naruto wins the match!');
    expect(within(cards[0]).queryByRole('button', { name: /^Watch/ })).toBeNull();
    expect(within(cards[0]).getByRole('button', { name: /^Delete replay/ })).toBeEnabled();
    expect(cards[1]).toHaveTextContent('Unreadable replay');
    expect(cards[1]).toHaveTextContent('Unplayable: the recording is damaged');
    // Nothing to watch: focus starts on the way out.
    expect(screen.getByRole('button', { name: 'Main Menu' })).toHaveFocus();
  });

  it('deletes only after a confirmation that focuses Keep', async () => {
    store([saved('b', 2_000), saved('a', 1_000)]);
    const list = showReplays();
    const [newest] = list.getAllByRole('listitem');
    // The list is hidden from assistive tech while the question is up.
    const cards = () => list.getAllByRole('listitem', { hidden: true });

    fireEvent.click(within(newest).getByRole('button', { name: /^Delete replay/ }));
    const confirm = screen.getByRole('dialog', { name: 'Delete This Replay?' });
    expect(within(confirm).getByRole('button', { name: 'Keep' })).toHaveFocus();
    fireEvent.click(within(confirm).getByRole('button', { name: 'Keep' }));
    expect(cards()).toHaveLength(2);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Delete This Replay?' })).toBeNull());

    fireEvent.click(within(newest).getByRole('button', { name: /^Delete replay/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete Replay' }));
    expect(cards()).toHaveLength(1);
    // Focus goes to the way out, not lost with the deleted card.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Main Menu' })).toHaveFocus());
    expect(JSON.parse(localStorage.getItem(REPLAYS_STORAGE_KEY) as string).map(
      (entry: SavedReplay) => entry.id
    )).toEqual(['a']);
  });

  it('plays one and comes back to its card', () => {
    store([saved('b', 2_000), saved('a', 1_000)]);
    const list = showReplays();
    const older = list.getAllByRole('listitem')[1];
    fireEvent.click(within(older).getByRole('button', { name: /^Watch/ }));

    const viewer = screen.getByRole('region', { name: 'replay viewer' });
    expect(viewer).toHaveTextContent('t3m1r');
    act(() => {
      fireEvent.click(within(viewer).getByRole('button', { name: 'Back to replays' }));
    });

    const back = within(screen.getByRole('list', { name: 'saved replays' })).getAllByRole('listitem')[1];
    expect(within(back).getByRole('button', { name: /^Watch/ })).toHaveFocus();
  });

  it('says how to get a replay when none is kept, with focus on the way out', () => {
    render(
      <MemoryRouter initialEntries={['/replays']}>
        <Routes>
          <Route path="/replays" element={<ReplaysScreen />} />
        </Routes>
      </MemoryRouter>
    );
    expect(screen.getByText(/No replays yet/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Main Menu' })).toHaveFocus();
  });

  describe('Copy link', () => {
    const writeText = vi.fn<(text: string) => Promise<void>>();
    beforeEach(() => {
      writeText.mockReset();
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    });
    afterEach(() => {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    });

    it('copies a link that plays the kept match, with the match after the "#"', async () => {
      writeText.mockResolvedValue(undefined);
      const kept = saved('b', 2_000);
      store([kept]);
      const card = showReplays().getAllByRole('listitem')[0];
      fireEvent.click(within(card).getByRole('button', { name: /^Copy link/ }));

      // The status line is always there; wait for what it says.
      await waitFor(() => expect(within(card).getByRole('status')).toHaveTextContent('Link copied'));
      const [url] = writeText.mock.calls[0];
      expect(url.startsWith(`${window.location.origin}/watch#v${REPLAY_VERSION}.z.`)).toBe(true);
      expect(await readReplayFragment(new URL(url).hash)).toEqual(kept.replay);
    });

    it('says plainly when a match is too long to share', async () => {
      // Moves no pattern repeats, so deflate cannot shrink them below the cap.
      let seed = 1;
      const draw = (n: number) => {
        seed = (seed * 16807) % 2147483647;
        return seed % n;
      };
      const stream = Array.from({ length: 40_000 }, () => (
        `t${1 + draw(2)}m${1 + draw(2)}${'udlr'[draw(4)]}${draw(3) ? '' : `b${1 + draw(2)}`}`
      )).join('');
      const kept = saved('b', 2_000);
      store([{ ...kept, replay: { ...kept.replay, stream } }]);
      const card = showReplays().getAllByRole('listitem')[0];
      fireEvent.click(within(card).getByRole('button', { name: /^Copy link/ }));

      expect(await within(card).findByText(REPLAY_TOO_LONG_MESSAGE)).toBeInTheDocument();
      expect(writeText).not.toHaveBeenCalled();
    });

    it('shows the link to copy by hand when the clipboard is shut', async () => {
      writeText.mockRejectedValue(new Error('denied'));
      store([saved('b', 2_000)]);
      const card = showReplays().getAllByRole('listitem')[0];
      fireEvent.click(within(card).getByRole('button', { name: /^Copy link/ }));

      const field = await within(card).findByRole('textbox', { name: 'replay link' });
      expect((field as HTMLInputElement).value).toMatch(/\/watch#v\d+\.z\./);
    });
  });
});
