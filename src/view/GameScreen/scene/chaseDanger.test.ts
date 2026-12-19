import { BombState, BossHazard } from '../../../engine/types';
import { parseMapRows } from '../../../engine/mapLoader';
import { FUSE_URGENT_MS, bombDetonationTimes } from './bombFuse';
import { cellDanger } from './chaseDanger';
import { DANGER_TILE_OPACITY, dangerTileOpacity } from './ChaseDangerTile';

// 9 x 5 open room with one pillar at (4, 1).
const MAP = parseMapRows([
  'WWWWWWWWW',
  'W   W   W',
  'W       W',
  'W       W',
  'WWWWWWWWW',
].map((row) => row.split('')));

function bomb(
  id: string,
  x: number,
  y: number,
  ticksRemaining: number,
  extra: Partial<BombState> = {}
): BombState {
  return {
    id,
    ownerId: 'player1',
    x,
    y,
    range: 2,
    ticksRemaining,
    manualDetonation: false,
    kind: 'standard',
    ...extra,
  };
}

function hazard(x: number, y: number, ticksRemaining: number): BossHazard {
  return {
    id: `h-${x}-${y}`,
    kind: 'sandSpikes',
    x,
    y,
    ticksRemaining,
    warningTicks: 2000,
    color: '#f00',
    damage: 1,
    activeMs: 300,
  };
}

const NO_PLAYERS: never[] = [];

describe('the chased fighter\'s danger tile', () => {
  it('marks a cell a lit bomb will burn, wherever the bomb stands, and nothing past a wall or the range', () => {
    const bombs = [bomb('a', 2, 1, 2400)];
    const times = bombDetonationTimes(bombs, MAP, NO_PLAYERS);
    const at = (x: number, y: number) => cellDanger(x, y, bombs, MAP, times, []);
    expect(at(2, 1)).toBe('reach');
    expect(at(3, 1)).toBe('reach');
    expect(at(2, 3)).toBe('reach');
    // The pillar at (4, 1) stops the blast; (5, 1) is past it and out of range.
    expect(at(5, 1)).toBe('none');
    // Off the bomb's row and column.
    expect(at(3, 2)).toBe('none');
  });

  it('turns urgent in the fuse\'s last stretch, a chained bomb included, but never for a held remote', () => {
    // b sits in a's blast, so it goes off with a.
    const bombs = [bomb('a', 1, 2, FUSE_URGENT_MS - 100), bomb('b', 3, 2, 3000)];
    const times = bombDetonationTimes(bombs, MAP, NO_PLAYERS);
    expect(cellDanger(5, 2, bombs, MAP, times, [])).toBe('urgent');
    expect(cellDanger(5, 2, [bomb('b', 3, 2, 3000)], MAP, new Map(), [])).toBe('reach');
    // A remote bomb waits for its living owner: in reach, with no countdown.
    const remote = [bomb('r', 6, 2, 0, { manualDetonation: true })];
    const held = bombDetonationTimes(remote, MAP, [{ id: 'player1', alive: true }] as never);
    expect(cellDanger(6, 3, remote, MAP, held, [])).toBe('reach');
  });

  it('marks a boss strike\'s cell, urgent once it is about to turn lethal', () => {
    expect(cellDanger(2, 2, [], MAP, new Map(), [hazard(2, 2, 3000)])).toBe('reach');
    expect(cellDanger(2, 2, [], MAP, new Map(), [hazard(2, 2, 900)])).toBe('urgent');
    expect(cellDanger(3, 2, [], MAP, new Map(), [hazard(2, 2, 900)])).toBe('none');
  });

  it('beats stronger than reach in the urgent stretch, and holds its strongest red with reduced motion', () => {
    const beats = Array.from({ length: 40 }, (_, frame) => dangerTileOpacity('urgent', frame / 20, false));
    expect(Math.min(...beats)).toBeGreaterThan(DANGER_TILE_OPACITY.reach);
    expect(Math.max(...beats) - Math.min(...beats)).toBeGreaterThan(0.2);
    const still = Array.from({ length: 40 }, (_, frame) => dangerTileOpacity('urgent', frame / 20, true));
    expect(new Set(still)).toEqual(new Set([DANGER_TILE_OPACITY.urgent]));
    expect(dangerTileOpacity('none', 1, false)).toBe(0);
  });
});
