// @vitest-environment node
import { vi } from 'vitest';
import { OnlineServer, startOnlineServer } from './onlineServer';
import { getCampaignMission } from '../src/content/campaignMissions';
import { raidRewardFor } from '../src/content/raidRewards';
import { StageId } from '../src/content/types';
import type { DifficultyId } from '../src/engine/difficulty';
import type { GameAction } from '../src/engine/actions';
import { GameEngineState } from '../src/engine/types';
import { PROTOCOL_VERSION, RaidResultMessage, ServerMessage } from '../src/network/protocol';
import {
  Client, closeAll, connect, createMessage, joinMessage, logCollector, resumeMessage, send,
  snapshotsOf, waitFor, welcomeOf,
} from './testUtils';

// Boss raid rooms (protocol 5; difficulty and results, protocol 6): the host
// picks a village's tailed beast and a difficulty, and two to four seats
// start that village's mission in its boss arena, the boss scaled for the
// seats (engine/bossRaid.ts). The room lives and ends like any other, and
// tells every seat how the raid ended, with a reward only for a win.

// Set by a test that needs a won raid: the room's boss starts sealed (0 HP),
// so the real reducer ends the raid as won on its first live step. Every
// other test plays the real engine untouched.
const raidHooks = vi.hoisted(() => ({ sealBossAtStart: false }));

vi.mock('../src/engine/reducer', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/engine/reducer')>();
  return {
    ...actual,
    gameReducer: (state: GameEngineState | null, action: GameAction) => {
      const next = actual.gameReducer(state, action);
      if (action.type !== 'INIT' || !raidHooks.sealBossAtStart || !next?.boss) return next;
      return { ...next, boss: { ...next.boss, health: 0 } };
    },
  };
});

const raidMessage = (
  name: string,
  stageId: StageId = 'hiddenLeaf',
  difficulty: DifficultyId | null = null
) => ({
  ...createMessage(name, 'coop', stageId),
  roomMode: 'raid',
  ...(difficulty ? { difficulty } : {}),
});

type Started = Extract<ServerMessage, { type: 'start' }>;

/** The host opens a raid, every other client joins, all ready, the host starts. */
async function startRaid(
  clients: Client[],
  stageId: StageId = 'hiddenLeaf',
  difficulty: DifficultyId | null = null
): Promise<{ roomId: string; lobby: ServerMessage; starts: Started[] }> {
  const [host, ...guests] = clients;
  send(host, raidMessage('Host', stageId, difficulty));
  const { roomId } = await welcomeOf(host);
  const lobby = await host.next('lobby');
  await guests.reduce((before, guest, index) => before.then(async () => {
    send(guest, joinMessage(roomId, `Guest ${index + 2}`));
    await welcomeOf(guest);
  }), Promise.resolve());
  clients.forEach((client) => send(client, { type: 'ready', ready: true }));
  await waitFor(
    () => host.received.some(({ message }) => (
      message.type === 'lobby' && message.players.length === clients.length
      && message.players.every((player) => player.ready)
    )),
    2000,
    'every seat ready'
  );
  send(host, { type: 'start-match' });
  const starts = await Promise.all(clients.map((client) => client.next('start'))) as Started[];
  return { roomId, lobby, starts };
}

function insideArena(stageId: StageId, point: { x: number; y: number }): boolean {
  const bounds = getCampaignMission(stageId)?.bossArena.bounds;
  if (!bounds) return false;
  return point.x >= bounds.x && point.x < bounds.x + bounds.width
    && point.y >= bounds.y && point.y < bounds.y + bounds.height;
}

async function firstState(client: Client): Promise<GameEngineState> {
  await waitFor(() => snapshotsOf(client).some((snapshot) => snapshot.state), 2000, 'a full snapshot');
  return snapshotsOf(client).find((snapshot) => snapshot.state)!.state!;
}

describe('online boss raid rooms', () => {
  let server: OnlineServer | null = null;
  const clients: Client[] = [];

  afterEach(async () => {
    raidHooks.sealBossAtStart = false;
    closeAll(clients.splice(0));
    await server?.close();
    server = null;
  });

  const raidResults = (client: Client) => client.received
    .map(({ message }) => message)
    .filter((message): message is RaidResultMessage => message.type === 'raid-result');

  it('opens a raid on the chosen beast and starts every seat in its arena with the boss out', async () => {
    const logs = logCollector();
    server = await startOnlineServer({ port: 0, log: logs.log });
    clients.push(...await Promise.all([0, 1].map(() => connect(server!.port))));
    const { lobby, starts } = await startRaid(clients, 'hiddenSand');

    // No difficulty picked: Normal, as every raid was before the picker.
    expect(lobby).toMatchObject({
      type: 'lobby',
      roomMode: 'raid',
      stageId: 'hiddenSand',
      arenaMapId: 'hiddenSand',
      difficulty: 'normal',
    });
    starts.forEach((start) => expect(start.config).toMatchObject({
      mode: 'solo',
      bossRaid: true,
      stageId: 'hiddenSand',
      numPlayers: 2,
      totalRounds: 1,
      difficulty: 'normal',
    }));
    const state = await firstState(clients[1]);
    // Shukaku on Normal, scaled for two seats.
    expect(state.boss).toMatchObject({ id: 'shukaku', health: 940, maxHealth: 940 });
    state.players.forEach((player) => expect(insideArena('hiddenSand', player)).toBe(true));
    expect(state.monsters).toEqual([]);
    expect(state.campaign).toMatchObject({
      title: 'Shukaku Raid', objectives: [], livesRemaining: 3, livesTotal: 3,
    });
    expect(logs.entries.find((entry) => entry.event === 'room_started'))
      .toMatchObject({ roomMode: 'raid', stageId: 'hiddenSand', players: 2 });
  });

  it.each([
    // Shukaku for two seats: 580 HP x the difficulty's boss health x 1.8.
    ['story', 730],
    ['hard', 1040],
  ] as const)('plays the host\'s %s difficulty: the lobby names it and the boss has %i HP', async (
    difficulty,
    health
  ) => {
    const logs = logCollector();
    server = await startOnlineServer({ port: 0, log: logs.log });
    clients.push(...await Promise.all([0, 1].map(() => connect(server!.port))));
    const { lobby, starts } = await startRaid(clients, 'hiddenSand', difficulty);

    expect(lobby).toMatchObject({ roomMode: 'raid', difficulty });
    starts.forEach((start) => expect(start.config).toMatchObject({ bossRaid: true, difficulty }));
    const state = await firstState(clients[1]);
    expect(state.boss).toMatchObject({ id: 'shukaku', health, maxHealth: health });
    // The shared lives stay one per player at every difficulty.
    expect(state.campaign).toMatchObject({ difficulty, livesRemaining: 3, livesTotal: 3 });
    expect(logs.entries.find((entry) => entry.event === 'room_created'))
      .toMatchObject({ roomMode: 'raid', difficulty });
  });

  it('scales the boss and the shared lives for four seats', async () => {
    server = await startOnlineServer({ port: 0 });
    clients.push(...await Promise.all([0, 1, 2, 3].map(() => connect(server!.port))));
    await startRaid(clients);
    const state = await firstState(clients[0]);
    // Kurama has 840 HP for two seats (engine/bossRaid.test.ts).
    expect(state.boss).toMatchObject({ id: 'kurama', maxHealth: 1590 });
    expect(state.campaign?.livesTotal).toBe(5);
    expect(new Set(state.players.map((player) => `${player.x},${player.y}`)).size).toBe(4);
    state.players.forEach((player) => expect(insideArena('hiddenLeaf', player)).toBe(true));
  });

  it('ends when every ninja has fallen, holds the result, and rematches into a fresh raid', async () => {
    // 1 ms ticks: idle seats spend the shared lives under Kurama's attacks in
    // about 25 s of game time.
    server = await startOnlineServer({ port: 0, tickIntervalMs: 1 });
    clients.push(...await Promise.all([0, 1].map(() => connect(server!.port))));
    const { roomId } = await startRaid(clients);
    const running = server;

    await waitFor(() => running.getRoomState(roomId)?.phase === 'game_over', 20_000, 'the raid result');
    const result = running.getRoomState(roomId)!;
    expect(result.players.every((player) => !player.alive)).toBe(true);
    expect(result.campaign?.livesRemaining).toBe(1);
    expect(result.resultMessage).toBe(
      `Every ninja fell. Kurama held on with ${result.boss!.health}/${result.boss!.maxHealth} HP.`
    );
    expect(running.metrics().rooms).toEqual({ waiting: 0, active: 0, finished: 1 });
    expect(running.metrics().matchesFinished).toBe(1);
    // Both seats hear it was lost, with no reward to pay.
    await Promise.all(clients.map((client) => waitFor(
      () => raidResults(client).length === 1,
      2000,
      'the raid result'
    )));
    clients.forEach((client) => {
      expect(raidResults(client)[0]).toMatchObject({
        type: 'raid-result', stageId: 'hiddenLeaf', difficulty: 'normal', won: false,
      });
      expect(raidResults(client)[0]).not.toHaveProperty('reward');
    });
    // Both seats are told how it ended.
    await Promise.all(clients.map((client) => waitFor(
      () => snapshotsOf(client).some((snapshot) => (
        (snapshot.state ?? snapshot.patch)?.resultMessage === result.resultMessage
      )),
      2000,
      'the result snapshot'
    )));

    clients.forEach((client) => send(client, { type: 'rematch', ready: true }));
    const restarted = await Promise.all(clients.map((client) => client.next('start'))) as Started[];
    restarted.forEach((start) => expect(start.config.bossRaid).toBe(true));
    const fresh = running.getRoomState(roomId)!;
    expect(fresh.phase).toBe('playing');
    expect(fresh.boss?.health).toBe(fresh.boss?.maxHealth);
    expect(fresh.campaign?.livesRemaining).toBe(3);
    expect(fresh.players.every((player) => player.alive)).toBe(true);
  }, 30_000);

  it('tells every seat it won, with the reward its own save pays, once per raid', async () => {
    raidHooks.sealBossAtStart = true;
    const logs = logCollector();
    server = await startOnlineServer({ port: 0, tickIntervalMs: 1, log: logs.log });
    clients.push(...await Promise.all([0, 1].map(() => connect(server!.port))));
    const [host, guest] = clients;
    send(host, raidMessage('Host', 'hiddenSand', 'story'));
    const { roomId } = await welcomeOf(host);
    send(guest, joinMessage(roomId, 'Guest'));
    const guestSeat = await welcomeOf(guest);
    send(host, { type: 'ready', ready: true });
    send(guest, { type: 'ready', ready: true });
    await waitFor(() => host.received.some(({ message }) => (
      message.type === 'lobby' && message.players.length === 2
      && message.players.every((player) => player.ready)
    )), 2000, 'both seats ready');
    send(host, { type: 'start-match' });
    const running = server;

    await waitFor(() => running.getRoomState(roomId)?.phase === 'game_over', 20_000, 'the raid result');
    const result = running.getRoomState(roomId)!;
    expect(result.campaign?.missionResult).toBe('success');
    expect(result.resultMessage).toBe('Shukaku has been sealed! The raid is won.');
    await Promise.all([host, guest].map((client) => waitFor(
      () => raidResults(client).length === 1,
      2000,
      'the raid result'
    )));
    const [won] = raidResults(host);
    expect(won).toEqual({
      type: 'raid-result',
      key: expect.stringMatching(/^[0-9a-f]{16}$/),
      stageId: 'hiddenSand',
      difficulty: 'story',
      won: true,
      // A campaign clear's rate at Story: 11 a win, 38 the first time.
      reward: raidRewardFor('story'),
    });
    expect(won.reward).toEqual({ embers: 11, firstClearEmbers: 27 });
    // Every seat is told the same result.
    expect(raidResults(guest)).toEqual([won]);
    expect(logs.entries.find((entry) => entry.event === 'raid_result')).toMatchObject({
      stageId: 'hiddenSand', difficulty: 'story', won: true,
    });

    // A seat that comes back to the result hears it again, under the same
    // key, so its save pays it once.
    guest.socket.close();
    await waitFor(() => running.getRoomState(roomId) !== null
      && host.received.some(({ message }) => (
        message.type === 'lobby' && message.players.some((player) => !player.connected)
      )), 2000, 'the guest away');
    const back = await connect(running.port);
    clients.push(back);
    send(back, resumeMessage(roomId, guestSeat.token));
    await welcomeOf(back);
    await waitFor(() => raidResults(back).length === 1, 2000, 'the result again');
    expect(raidResults(back)).toEqual([won]);

    // A rematch starts a new raid: its result will carry a new key.
    [host, back].forEach((client) => send(client, { type: 'rematch', ready: true }));
    await Promise.all([host, back].map((client) => client.next('start')));
    await waitFor(() => raidResults(host).length === 2, 20_000, 'the rematch result');
    expect(raidResults(host)[1].key).not.toBe(won.key);
  }, 30_000);

  it('tells an older client to reload, and refuses a raid that names a map', async () => {
    server = await startOnlineServer({ port: 0 });
    const outdated = await connect(server.port);
    const mapped = await connect(server.port);
    clients.push(outdated, mapped);
    send(outdated, { ...raidMessage('Old'), protocol: PROTOCOL_VERSION - 1 });
    expect(await outdated.next('error')).toMatchObject({ code: 'upgrade-required' });
    send(mapped, { ...raidMessage('Host'), arenaMapId: 'rome' });
    expect(await mapped.next('error')).toMatchObject({ code: 'bad-message' });
    expect(server.roomCount()).toBe(0);
  });
});
