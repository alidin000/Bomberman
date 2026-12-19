import React from 'react';
import {
  fireEvent, render, screen,
} from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { vi } from 'vitest';
import { parseMapRows } from '../../engine/mapLoader';
import { defaultMap } from '../../constants/contants';
import { PackedReplay, REPLAY_VERSION } from '../../network/replay';
import { BROKEN_REPLAY_LINK_MESSAGE, createReplayLink } from '../../network/replayLink';
import { MAIN_MENU_LABEL } from '../ConfigScreen/menuCopy';
import { ReplayLinkScreen } from './ReplayLinkScreen';

// The viewer runs the 3D scene; here it only shows which replay it got.
vi.mock('../GameScreen/ReplayViewer', () => ({
  ReplayViewer: ({ replay, onExit, exitLabel }: {
    replay: PackedReplay; onExit: () => void; exitLabel: string;
  }) => (
    <section aria-label="replay viewer">
      <output>{`${replay.config.selectedMap} ${replay.stream}`}</output>
      <button type="button" onClick={onExit}>{exitLabel}</button>
    </section>
  ),
}));

const replay: PackedReplay = {
  version: REPLAY_VERSION,
  config: {
    mode: 'local',
    numPlayers: 2,
    totalRounds: 1,
    selectedMap: 'hiddenLeaf',
    map: parseMapRows(defaultMap),
    controllers: ['human', 'cpu-normal'],
    seed: 11,
  },
  stream: 't80m1rt20b1t60',
};

function open(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/watch" element={<ReplayLinkScreen />} />
        <Route path="/" element={<p>Title screen</p>} />
        <Route path="/replays" element={<p>Replays list</p>} />
      </Routes>
    </MemoryRouter>
  );
}

describe('ReplayLinkScreen', () => {
  it('plays the match a link carries, and leaves to the title', async () => {
    const link = await createReplayLink(replay, 'https://arena.example');
    if (!link.ok) throw new Error(link.problem);
    open(`/watch${new URL(link.url).hash}`);

    const viewer = await screen.findByRole('region', { name: 'replay viewer' });
    expect(viewer).toHaveTextContent(`hiddenLeaf ${replay.stream}`);
    fireEvent.click(screen.getByRole('button', { name: MAIN_MENU_LABEL }));
    expect(screen.getByText('Title screen')).toBeInTheDocument();
  });

  it.each([
    ['no fragment', '/watch'],
    ['a fragment that is not a replay', '/watch#hello'],
    ['damaged data', `/watch#v${REPLAY_VERSION}.z.AAAA`],
    ['another version', '/watch#v11.z.AAAA'],
  ])('says the link is broken or from another version for %s', async (_, path) => {
    open(path);
    expect(await screen.findByText(BROKEN_REPLAY_LINK_MESSAGE)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'replay viewer' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: MAIN_MENU_LABEL })).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Your replays' }));
    expect(screen.getByText('Replays list')).toBeInTheDocument();
  });
});
