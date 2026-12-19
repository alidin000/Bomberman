import React from 'react';
import { act, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '@mui/material/styles';
import { vi } from 'vitest';
import { OnlineSessionSnapshot } from '../../network/onlineSession';
import theme from '../../theme/InstructionsTheme';
import { NetworkQuality, networkQuality } from './NetworkQuality';
import { OnlineLobbyScreen } from './OnlineLobbyScreen';
import { WAKING_SERVER_MESSAGE } from './onlineCopy';
import { WAKING_NOTE_DELAY_MS, WakingServerNote } from './WakingServerNote';

const mocks = vi.hoisted(() => ({
  snapshot: null as OnlineSessionSnapshot | null,
}));

vi.mock('../../network/onlineSession', () => ({
  getOnlineSession: () => ({
    create: vi.fn(),
    join: vi.fn(),
    leave: vi.fn(),
    rejoin: vi.fn(),
    resumeStored: vi.fn(),
  }),
}));

vi.mock('../../hooks/useOnlineGame', () => ({
  useOnlineSessionSnapshot: () => mocks.snapshot,
}));

function lobbySnapshot(status: OnlineSessionSnapshot['status']): OnlineSessionSnapshot {
  return {
    status,
    connected: false,
    roomId: '',
    seat: null,
    playerId: '',
    token: '',
    players: [],
    roomMode: 'arena',
    stageId: 'hiddenLeaf',
    arenaMapId: 'hiddenLeaf',
    capacity: 4,
    totalRounds: 3,
    gameState: null,
    ack: -1,
    error: '',
  };
}

describe('the round-trip indicator', () => {
  it('grades the round trip, and shows nothing before the first measurement', () => {
    expect(networkQuality(45)).toBe('good');
    expect(networkQuality(99)).toBe('good');
    expect(networkQuality(100)).toBe('fair');
    expect(networkQuality(199)).toBe('fair');
    expect(networkQuality(200)).toBe('poor');

    const { container, rerender } = render(<NetworkQuality rttMs={undefined} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<NetworkQuality rttMs={148} />);
    const reading = screen.getByLabelText('round trip 148 ms, fair');
    expect(reading).toHaveTextContent('148 ms');
    expect(reading).toHaveAttribute('data-quality', 'fair');
  });
});

describe('a slow first connection', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('says the server is waking once connecting takes a few seconds, and only then', () => {
    const { rerender } = render(<WakingServerNote connecting />);
    act(() => { vi.advanceTimersByTime(WAKING_NOTE_DELAY_MS - 10); });
    expect(screen.queryByText(WAKING_SERVER_MESSAGE)).toBeNull();
    act(() => { vi.advanceTimersByTime(20); });
    expect(screen.getByText(WAKING_SERVER_MESSAGE)).toBeInTheDocument();
    rerender(<WakingServerNote connecting={false} />);
    expect(screen.queryByText(WAKING_SERVER_MESSAGE)).toBeNull();
  });

  it('shows the note under the lobby\'s connecting message', () => {
    mocks.snapshot = lobbySnapshot('connecting');
    render(
      <ThemeProvider theme={theme}>
        <MemoryRouter initialEntries={['/online']}>
          <OnlineLobbyScreen />
        </MemoryRouter>
      </ThemeProvider>
    );
    expect(screen.getByRole('status')).toHaveTextContent('Connecting to the online server...');
    expect(screen.queryByText(WAKING_SERVER_MESSAGE)).toBeNull();
    act(() => { vi.advanceTimersByTime(WAKING_NOTE_DELAY_MS); });
    expect(screen.getByRole('status')).toHaveTextContent(WAKING_SERVER_MESSAGE);
  });
});
