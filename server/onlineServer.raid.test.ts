// @vitest-environment node
import { OnlineServer, startOnlineServer } from './onlineServer';
import { getCampaignMission } from '../src/content/campaignMissions';
import { StageId } from '../src/content/types';
import { GameEngineState } from '../src/engine/types';
import { PROTOCOL_VERSION, ServerMessage } from '../src/network/protocol';
import {
  Client, closeAll, connect, createMessage, joinMessage, logCollector, send, snapshotsOf,
  waitFor, welcomeOf,
} from './testUtils';

// Boss raid rooms (protocol 5): the host picks a village's tailed beast, and
// two to four seats start that village's mission in its boss arena, the boss
// scaled for the seats (engine/bossRaid.ts). The room lives and ends like
// any other.

const raidMessage = (name: string, stageId: StageId = 'hiddenLeaf') => ({
  ...createMessage(name, 'coop', stageId),
  roomMode: 'raid',
});

type Started = Extract<ServerMessage, { type: 'start' }>;

/** The host opens a raid, every other client joins, all ready, the host starts. */
async function startRaid(
  clients: Client[],
  stageId: StageId = 'hiddenLeaf'
): Promise<{ roomId: string; lobby: ServerMessage; starts: Started[] }> {
  const [host, ...guests] = clients;
  send(host, raidMessage('Host', stageId));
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
    closeAll(clients.splice(0));
    await server?.close();
    server = null;
  });

  it('opens a raid on the chosen beast and starts every seat in its arena with the boss out', async () => {
    const logs = logCollector();
    server = await startOnlineServer({ port: 0, log: logs.log });
    clients.push(...await Promise.all([0, 1].map(() => connect(server!.port))));
    const { lobby, starts } = await startRaid(clients, 'hiddenSand');

    expect(lobby).toMatchObject({
      type: 'lobby', roomMode: 'raid', stageId: 'hiddenSand', arenaMapId: 'hiddenSand',
    });
    starts.forEach((start) => expect(start.config).toMatchObject({
      mode: 'solo', bossRaid: true, stageId: 'hiddenSand', numPlayers: 2, totalRounds: 1,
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
