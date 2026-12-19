import React from 'react';
import { styled } from '@mui/material';
import { space } from '../../theme/tokens';

// The round trip to the game server, in the match's status bar. The number
// says it; the dot's colour only repeats it at a glance.

export type NetworkQualityLevel = 'good' | 'fair' | 'poor';

/** Below 100 ms play feels local; from 200 ms other fighters visibly trail. */
export function networkQuality(rttMs: number): NetworkQualityLevel {
  if (rttMs < 100) return 'good';
  if (rttMs < 200) return 'fair';
  return 'poor';
}

const DOT_COLOURS: Record<NetworkQualityLevel, string> = {
  good: '#7fd46b',
  fair: 'var(--anime-mustard)',
  poor: '#ff7a6b',
};

const Reading = styled('span')({
  display: 'inline-flex',
  alignItems: 'center',
  gap: space[50],
  fontVariantNumeric: 'tabular-nums',
  '& > i': {
    width: 8,
    height: 8,
    borderRadius: '50%',
    background: 'currentColor',
  },
});

/** The measured round trip; nothing until the first measurement is back. */
export function NetworkQuality({ rttMs }: { rttMs: number | undefined }) {
  if (rttMs === undefined) return null;
  const level = networkQuality(rttMs);
  return (
    <Reading
      aria-label={`round trip ${rttMs} ms, ${level}`}
      title="Round trip to the game server"
      data-quality={level}
    >
      <i aria-hidden="true" style={{ color: DOT_COLOURS[level] }} />
      {`${rttMs} ms`}
    </Reading>
  );
}
