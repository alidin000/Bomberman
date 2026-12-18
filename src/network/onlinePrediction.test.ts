import { createInitialState } from '../engine/initialState';
import { parseMapRows } from '../engine/mapLoader';
import { Direction, GameEngineState } from '../engine/types';
import {
  CORRECTION_GLIDE_MS, OwnMovementPredictor, PREDICTION_TOLERANCE,
} from './onlinePrediction';
import { SentInput } from './onlineSession';

const openArena = parseMapRows([
  'WWWWWWWWWWWWWWW',
  'W             W',
  'W             W',
  'W             W',
  'W             W',
  'W             W',
  'W             W',
  'W             W',
  'W             W',
  'WWWWWWWWWWWWWWW',
].map((row) => row.split('')));

/** A live two-player online round; the host (seat 0) stands at (1, 1). */
function liveState(): GameEngineState {
  const state = createInitialState({
    mode: 'onlinePreview',
    numPlayers: 2,
    totalRounds: 3,
    selectedMap: 'online-arena',
    stageId: 'hiddenLeaf',
    map: openArena,
    selectedCharacters: ['naruto', 'sasuke'],
    seed: 7,
  });
  return { ...state, roundStartTicksRemaining: 0 };
}

function withHost(state: GameEngineState, patch: Partial<GameEngineState['players'][number]>) {
  return {
    ...state,
    players: state.players.map((player, index) => (index === 0 ? { ...player, ...patch } : player)),
  };
}

function hostOf(predictor: OwnMovementPredictor) {
  const player = predictor.view()!.players[0];
  return { x: player.x, y: player.y };
}

/** A predictor for seat 0 that has seen `state` at `atMs`, with a 200 ms round trip. */
function predictorAt(state: GameEngineState, atMs = 1000): OwnMovementPredictor {
  const predictor = new OwnMovementPredictor();
  predictor.setSeat(0);
  predictor.receive(state, -1, atMs, 200);
  return predictor;
}

let seq = 0;
function press(atMs: number, direction: Direction | null): SentInput {
  const input = { seq, atMs, direction };
  seq += 1;
  return input;
}

beforeEach(() => {
  seq = 0;
});

describe('own movement prediction', () => {
  it('moves the own fighter at the key press, before the server has heard it', () => {
    const server = liveState();
    const predictor = predictorAt(server);
    predictor.input(press(1000, 'right'));

    expect(hostOf(predictor)).toEqual({ x: 1.1, y: 1 });
    // The server's own copy is untouched: only the drawn state moves.
    expect(server.players[0].x).toBe(1);
    const steps = predictor.takeSteps();
    expect(steps).toEqual([expect.objectContaining({
      from: { x: 1, y: 1 }, to: { x: 1.1, y: 1 }, atMs: 1000, correction: false,
    })]);
  });

  it('repeats a held key at the server\'s repeat rate and stops on release', () => {
    const predictor = predictorAt(liveState());
    predictor.input(press(1000, 'right'));
    // Naruto repeats every 28 ms: five repeats by 1140 ms, a sixth at 1168.
    predictor.advance(1140);
    expect(hostOf(predictor).x).toBeCloseTo(1.6);
    predictor.input(press(1150, null));
    predictor.advance(1400);
    expect(hostOf(predictor).x).toBeCloseTo(1.6);
  });

  it('replays the inputs the server has not applied on top of each snapshot', () => {
    const server = liveState();
    const predictor = predictorAt(server);
    predictor.input(press(1000, 'right'));
    predictor.input(press(1100, null));
    const predicted = hostOf(predictor);
    expect(predicted.x).toBeCloseTo(1.4);
    predictor.takeSteps();

    // Snapshots that acknowledge neither input still show the host at 1.0:
    // the fighter stays where the inputs put it instead of jumping back.
    predictor.receive({ ...server, tick: server.tick + 1 }, -1, 1150, 200);
    predictor.receive({ ...server, tick: server.tick + 2 }, -1, 1200, 200);
    expect(hostOf(predictor)).toEqual(predicted);
    expect(predictor.takeSteps()).toEqual([]);

    // The press is applied, the release is not: the server has moved a little
    // and keeps walking until the release arrives; the prediction agrees.
    const walking = withHost(server, { x: 1.2, facing: 'right' });
    predictor.receive({ ...walking, tick: server.tick + 3 }, 0, 1250, 200);
    expect(hostOf(predictor)).toEqual(predicted);
    expect(predictor.takeSteps()).toEqual([]);
  });

  it('settles exactly on the server\'s position once every input is applied', () => {
    const server = liveState();
    const predictor = predictorAt(server);
    predictor.input(press(1000, 'right'));
    predictor.input(press(1100, null));
    predictor.takeSteps();

    // The server's ticks held the key a little longer than this tab did.
    predictor.receive(withHost(server, { x: 1.5, facing: 'right' }), 1, 1350, 200);
    expect(hostOf(predictor)).toEqual({ x: 1.5, y: 1 });
    expect(predictor.takeSteps()).toEqual([expect.objectContaining({
      from: { x: 1.4, y: 1 },
      to: { x: 1.5, y: 1 },
      durationMs: CORRECTION_GLIDE_MS,
      correction: true,
    })]);
  });

  it('pulls the fighter back when the server blocked it, and stops predicting through the block', () => {
    const server = liveState();
    const predictor = predictorAt(server);
    predictor.input(press(1000, 'right'));
    predictor.advance(1250);
    expect(hostOf(predictor).x).toBeCloseTo(1.9);
    predictor.takeSteps();

    // A crate this tab had not seen yet stopped the host at 1.2.
    const map = server.map.map((row) => [...row]);
    map[1][2] = 'Box';
    const blocked = withHost({ ...server, map }, { x: 1.2, facing: 'right' });
    predictor.receive(blocked, 0, 1260, 200);

    expect(hostOf(predictor)).toEqual({ x: 1.2, y: 1 });
    const correction = predictor.takeSteps().find((step) => step.correction);
    expect(correction).toMatchObject({ to: { x: 1.2, y: 1 } });
    expect(correction?.durationMs).toBeGreaterThan(0);
    // Still holding right: the crate now stops the prediction too.
    predictor.advance(1500);
    expect(hostOf(predictor)).toEqual({ x: 1.2, y: 1 });
  });

  it('snaps a large correction instead of sliding across the board', () => {
    const server = liveState();
    const predictor = predictorAt(server);
    predictor.input(press(1000, 'down'));
    predictor.input(press(1050, null));
    predictor.takeSteps();
    // Respawned far away (a co-op regroup), say.
    predictor.receive(withHost(server, { x: 6, y: 5 }), 1, 1300, 200);
    expect(predictor.takeSteps()).toEqual([expect.objectContaining({
      to: { x: 6, y: 5 }, durationMs: 0, correction: true,
    })]);
  });

  it('does not move a fighter the server holds still: stunned or fallen', () => {
    const stunned = withHost(liveState(), { movementLockMs: 400, movementLockReason: 'lightning' });
    const predictor = predictorAt(stunned);
    predictor.input(press(1000, 'right'));
    predictor.advance(1200);
    expect(hostOf(predictor)).toEqual({ x: 1, y: 1 });

    const fallen = withHost(liveState(), { alive: false });
    const ghost = predictorAt(fallen);
    ghost.input(press(1000, 'right'));
    ghost.advance(1200);
    expect(hostOf(ghost)).toEqual({ x: 1, y: 1 });
    expect(ghost.takeSteps()).toEqual([]);
  });

  it('keeps a prediction that agrees within the tolerance, without corrections', () => {
    const server = liveState();
    const predictor = predictorAt(server);
    predictor.input(press(1000, 'right'));
    predictor.advance(1300);
    predictor.takeSteps();
    // A press and ten repeats: 2.1. The server's snapshot, replayed over the
    // round trip, puts the host one step behind that, at 2.0.
    expect(hostOf(predictor).x).toBeCloseTo(2.1);
    predictor.receive(withHost(server, { x: 1.3, facing: 'right' }), 0, 1300, 200);
    expect(hostOf(predictor).x).toBeCloseTo(2.1);
    expect(predictor.takeSteps()).toEqual([]);
    // Instead the next repeat comes later: not at 1308 ms, after 1310.
    predictor.advance(1310);
    expect(hostOf(predictor).x).toBeCloseTo(2.1);
    predictor.advance(1330);
    expect(hostOf(predictor).x).toBeCloseTo(2.2);
    expect(PREDICTION_TOLERANCE).toBeGreaterThanOrEqual(0.1);
  });

  it('takes bombs, other players and monsters from the server, and only its own x, y and facing', () => {
    const server = liveState();
    const predictor = predictorAt(server);
    predictor.input(press(1000, 'right'));
    const later = {
      ...server,
      tick: server.tick + 1,
      players: server.players.map((player, index) => (
        index === 1 ? { ...player, x: 12, y: 7 } : player
      )),
    };
    predictor.receive(later, -1, 1050, 200);
    const view = predictor.view()!;
    expect(view.players[1]).toBe(later.players[1]);
    expect(view.bombs).toBe(later.bombs);
    expect(view.monsters).toBe(later.monsters);
    // The press, and one repeat by 1050 ms.
    expect(view.players[0]).toEqual({
      ...later.players[0], x: 1.2, facing: 'right',
    });
  });

  it('forgets every held key and input when the server starts the input stream again', () => {
    const server = liveState();
    const predictor = predictorAt(server);
    predictor.input(press(1000, 'right'));
    predictor.reset();
    expect(hostOf(predictor)).toEqual({ x: 1, y: 1 });
    predictor.advance(1300);
    predictor.receive({ ...server, tick: server.tick + 1 }, -1, 1300, 200);
    expect(hostOf(predictor)).toEqual({ x: 1, y: 1 });
  });

  it('shows the server state unchanged without a seat', () => {
    const server = liveState();
    const predictor = new OwnMovementPredictor();
    predictor.receive(server, -1, 1000, 200);
    predictor.input(press(1000, 'right'));
    expect(predictor.view()).toBe(server);
  });
});
