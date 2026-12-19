import { gameReducer } from '../engine/reducer';
import { GameAction } from '../engine/actions';
import { TICK_MS } from '../engine/constants';
import { GameEngineState } from '../engine/types';
import { parseMapRows } from '../engine/mapLoader';
import { arenaMapRows } from '../content/arenaMaps';
import { createMatchRecorder, recordMatchStep } from '../hooks/matchRecorder';
import {
  PackedReplay, REPLAY_VERSION, playRecording, unpackReplay
} from './replay';
import {
  MAX_REPLAY_LINK_CHARS,
  REPLAY_LINK_PATH,
  ReplayLinkError,
  createReplayLink,
  encodeReplayFragment,
  readReplayFragment,
} from './replayLink';

// A Local Arena match recorded the way the engine loop records one: P1
// stands on their own bomb, P2 walks, until the result.
function recordLocalMatch(): PackedReplay {
  const recorder = createMatchRecorder();
  // Assigned in step(): TypeScript cannot see that from the loop.
  let state = null as GameEngineState | null;
  const step = (action: GameAction) => {
    const before = state;
    state = gameReducer(before, action);
    recordMatchStep(recorder, before, state, action);
  };
  step({
    type: 'INIT',
    config: {
      mode: 'local',
      numPlayers: 2,
      totalRounds: 1,
      selectedMap: 'hiddenLeaf',
      map: parseMapRows(arenaMapRows('hiddenLeaf')),
      stageId: 'hiddenLeaf',
      selectedCharacters: ['naruto', 'gaara'],
      controllers: ['human', 'cpu-hard'],
      modifiers: ['volatileWalls'],
      difficulty: 'normal',
      seed: 90210,
    },
  });
  for (let tick = 0; tick < 2000 && state?.phase !== 'game_over'; tick += 1) {
    if (tick === 70) step({ type: 'DROP_BOMB', playerId: 'player1' });
    if (tick % 3 === 0) step({ type: 'MOVE', playerId: 'player2', direction: tick % 2 ? 'up' : 'left' });
    step({ type: 'TICK', deltaMs: TICK_MS });
  }
  if (!recorder.finished) throw new Error('the match did not finish');
  return recorder.finished;
}

// The same JSON a link carries, deflated the way the browser deflates it.
async function fragmentOf(json: unknown, version = REPLAY_VERSION): Promise<string> {
  const text = new TextEncoder().encode(JSON.stringify(json));
  const source = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(text);
      controller.close();
    },
  });
  const deflated = await new Response(source.pipeThrough(new CompressionStream('deflate-raw')))
    .arrayBuffer();
  let binary = '';
  new Uint8Array(deflated).forEach((byte) => { binary += String.fromCharCode(byte); });
  const data = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `#v${version}.z.${data}`;
}

async function problemOf(hash: string): Promise<string> {
  try {
    await readReplayFragment(hash);
    return 'read';
  } catch (error) {
    return error instanceof ReplayLinkError ? error.problem : `threw ${String(error)}`;
  }
}

describe('replay links', () => {
  const replay = recordLocalMatch();

  it('carries the replay in the fragment and plays back to the same match', async () => {
    const link = await createReplayLink(replay, 'https://arena.example');
    if (!link.ok) throw new Error(link.problem);
    const url = new URL(link.url);
    expect(url.pathname).toBe(REPLAY_LINK_PATH);
    // Nothing a server would see: no query, the match only after the "#".
    expect(url.search).toBe('');
    expect(url.hash).toMatch(new RegExp(`^#v${REPLAY_VERSION}\\.z\\.[A-Za-z0-9_-]+$`));
    // Deflated: well under the packed JSON it carries.
    expect(url.hash.length).toBeLessThan(JSON.stringify(replay).length / 2);

    const opened = await readReplayFragment(url.hash);
    expect(opened).toEqual(replay);
    const original = playRecording(unpackReplay(replay));
    expect(original?.phase).toBe('game_over');
    expect(playRecording(unpackReplay(opened))).toEqual(original);
  });

  it('says a broken link is broken, whatever is wrong with it', async () => {
    const good = (await encodeReplayFragment(replay));
    const data = good.split('.')[2];
    const problems = await Promise.all([
      problemOf(''),
      problemOf('#hello'),
      problemOf(`#v${REPLAY_VERSION}.z.@@@`),
      // Cut short: the deflate data ends mid-block.
      problemOf(`#v${REPLAY_VERSION}.z.${data.slice(0, data.length / 2)}`),
      // Deflated text that is not JSON.
      problemOf(`#v${REPLAY_VERSION}.z.${(await fragmentOf('x')).split('.')[2].slice(0, 2)}`),
      problemOf(await fragmentOf('not a replay')),
      // Fields a Local Arena match never has, or out of range.
      problemOf(await fragmentOf({ ...replay, config: { ...replay.config, mode: 'solo' } })),
      problemOf(await fragmentOf({ ...replay, config: { ...replay.config, numPlayers: 99 } })),
      problemOf(await fragmentOf({ ...replay, config: { ...replay.config, training: {} } })),
      problemOf(await fragmentOf({
        ...replay, config: { ...replay.config, map: [['Wall', { ownerId: 'x' }]] },
      })),
      problemOf(await fragmentOf({
        ...replay,
        config: { ...replay.config, map: Array.from({ length: 5000 }, () => ['Empty', 'Empty', 'Empty']) },
      })),
      problemOf(await fragmentOf({ ...replay, extra: '<script>alert(1)</script>' })),
      // Tokens the stream reader would take, but no real match records.
      problemOf(await fragmentOf({ ...replay, stream: 't5T-500;t5' })),
      problemOf(await fragmentOf({ ...replay, stream: 't5m9ut5' })),
      problemOf(await fragmentOf({ ...replay, stream: 't999999999' })),
      problemOf(await fragmentOf({ ...replay, stream: 't5?t5' })),
    ]);
    expect(problems).toEqual(problems.map(() => 'broken'));
  });

  it('stops inflating a small link that would fill memory', async () => {
    // Four megabytes of one letter deflate to a few kilobytes.
    const bomb = await fragmentOf({ ...replay, stream: 't'.repeat(4_000_000) });
    expect(bomb.length).toBeLessThan(MAX_REPLAY_LINK_CHARS);
    expect(await problemOf(bomb)).toBe('broken');
  });

  it('tells a link from another version apart from a broken one', async () => {
    const good = await encodeReplayFragment(replay);
    expect(await problemOf(`#${good.replace(`v${REPLAY_VERSION}.`, 'v11.')}`)).toBe('version');
    // The JSON's own version counts too.
    expect(await problemOf(await fragmentOf({ ...replay, version: 11 }))).toBe('version');
    expect(await problemOf(await fragmentOf({ ...replay, version: 11 }, 11))).toBe('version');
  });

  it('offers no link for a match too long to share, and refuses one that long', async () => {
    // Moves and pauses no pattern repeats: deflate cannot shrink them much.
    // mulberry32: 32-bit integer maths, so no precision is lost.
    /* eslint-disable no-bitwise */
    let seed = 7;
    const random = (n: number) => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
      return ((t ^ (t >>> 14)) >>> 0) % n;
    };
    /* eslint-enable no-bitwise */
    const stream = Array.from({ length: 40_000 }, () => (
      `t${1 + random(2)}m${1 + random(2)}${'udlr'[random(4)]}${random(3) ? '' : `b${1 + random(2)}`}`
    )).join('');
    const long = await createReplayLink({ ...replay, stream }, 'https://arena.example');
    expect(long).toEqual({ ok: false, problem: 'too-long' });
    const fragment = await encodeReplayFragment({ ...replay, stream });
    expect(fragment.length).toBeGreaterThan(MAX_REPLAY_LINK_CHARS);
    expect(await problemOf(fragment)).toBe('broken');
  });

  it('shares the config the match screen recorded, with its unset fields', async () => {
    // GameScreen builds every match config with these keys present but
    // undefined; the JSON a link carries has none of them.
    const fromMatchScreen = {
      ...replay,
      config: {
        ...replay.config, selectedUpgrade: undefined, loadout: undefined, village: undefined,
      },
    };
    const link = await createReplayLink(fromMatchScreen, 'https://arena.example');
    if (!link.ok) throw new Error(link.problem);
    expect(await readReplayFragment(new URL(link.url).hash)).toEqual(replay);
  });

  it('offers no link for a match a link cannot carry', async () => {
    const daily = { ...replay, config: { ...replay.config, mode: 'daily' as const } };
    expect(await createReplayLink(daily, 'https://arena.example'))
      .toEqual({ ok: false, problem: 'unshareable' });
  });
});
