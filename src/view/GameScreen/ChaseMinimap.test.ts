import { BombState, GameEngineState } from '../../engine';
import { parseMapRows } from '../../engine/mapLoader';
import { drawMinimap } from './ChaseMinimap';
import { FUSE_URGENT_MS } from './scene/bombFuse';

// 9 x 5 room with a pillar at (4, 1); one cell per pixel.
const MAP = parseMapRows([
  'WWWWWWWWW',
  'W   W   W',
  'W       W',
  'W       W',
  'WWWWWWWWW',
].map((row) => row.split('')));

function bomb(x: number, y: number, ticksRemaining: number): BombState {
  return {
    id: `bomb-${x}-${y}`,
    ownerId: 'player2',
    x,
    y,
    range: 3,
    ticksRemaining,
    manualDetonation: false,
    kind: 'standard',
  };
}

function versus(bombs: BombState[]): GameEngineState {
  return {
    map: MAP,
    config: { mode: 'versus' },
    fogOfWar: { visible: [], explored: [] },
    explosions: [],
    bombs,
    monsters: [],
    boss: null,
    players: [
      {
        id: 'player1', alive: true, x: 1, y: 3,
      },
      {
        id: 'player2', alive: true, x: 7, y: 3,
      },
    ],
  } as unknown as GameEngineState;
}

/** The fill each cell got last, from a recording 2D context. */
function paint(state: GameEngineState): Map<string, string> {
  const cells = new Map<string, string>();
  const context = {
    fillStyle: '',
    clearRect: () => {},
    fillRect(x: number, y: number, w: number) {
      if (w === 1) cells.set(`${x},${y}`, String(this.fillStyle));
    },
    beginPath: () => {},
    arc: () => {},
    fill: () => {},
  };
  drawMinimap(context as unknown as CanvasRenderingContext2D, state, 'player1', 1);
  return cells;
}

const LANE = 'rgba(255, 77, 61, 0.34)';
const URGENT = 'rgba(255, 77, 61, 0.68)';

describe('the chase minimap', () => {
  it('marks how far a lit bomb reaches, stopping at the first wall', () => {
    const cells = paint(versus([bomb(4, 2, 2500)]));
    // Its row, out to range 3 each way (the room's walls end it at x 1 and 7).
    [1, 2, 3, 4, 5, 6, 7].forEach((x) => expect(cells.get(`${x},2`)).toBe(LANE));
    // Down one cell to the floor edge; up, the pillar at (4, 1) takes the blast.
    expect(cells.get('4,3')).toBe(LANE);
    expect(cells.get('4,1')).not.toBe(LANE);
    // A cell no lane reaches keeps the board's colour.
    expect(cells.get('2,3')).not.toBe(LANE);
  });

  it('marks the lanes as urgent in the last stretch of the fuse', () => {
    const cells = paint(versus([bomb(4, 2, FUSE_URGENT_MS)]));
    expect(cells.get('6,2')).toBe(URGENT);
  });
});
