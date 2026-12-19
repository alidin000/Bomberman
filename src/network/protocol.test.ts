// @vitest-environment node
import { getArenaMap } from '../content/arenaMaps';
import {
  MAX_CLIENT_MESSAGE_BYTES,
  ONLINE_CITY_MAPS,
  PROTOCOL_VERSION,
  isOnlineArenaMapId,
  SIMULATION_VERSION,
  parseClientMessage,
  parseServerMessage,
} from './protocol';

describe('online protocol', () => {
  it('accepts a versioned room request and trims no authority into it', () => {
    expect(parseClientMessage(JSON.stringify({
      type: 'create',
      protocol: PROTOCOL_VERSION,
      simulation: SIMULATION_VERSION,
      name: 'Kakashi',
      characterId: 'naruto',
      roomMode: 'coop',
      stageId: 'hiddenSand',
      totalRounds: 1,
    }))).toEqual({
      type: 'create',
      protocol: PROTOCOL_VERSION,
      simulation: SIMULATION_VERSION,
      name: 'Kakashi',
      characterId: 'naruto',
      roomMode: 'coop',
      stageId: 'hiddenSand',
      totalRounds: 1,
    });
  });

  it.each([
    '{',
    JSON.stringify({ type: 'create', name: 'A', characterId: 'naruto' }),
    JSON.stringify({
      type: 'create',
      protocol: 99,
      simulation: SIMULATION_VERSION,
      name: 'A',
      characterId: 'naruto',
    }),
    JSON.stringify({
      type: 'input', seq: 1, playerId: 'player2', action: { type: 'INIT' },
    }),
    JSON.stringify({
      type: 'input', seq: 1, playerId: 'player2', action: 'bomb',
    }),
    JSON.stringify({ type: 'input', seq: -1, action: 'bomb' }),
    // The village square's board and stall are solo-only: no online command.
    JSON.stringify({
      type: 'input', seq: 1, action: { type: 'ACCEPT_REQUEST', playerId: 'player1', requestId: 'x' },
    }),
    JSON.stringify({ type: 'input', seq: 1, action: 'purchase' }),
    JSON.stringify({ type: 'selection', characterId: 'not-a-character' }),
    JSON.stringify({
      type: 'create',
      protocol: PROTOCOL_VERSION,
      simulation: SIMULATION_VERSION,
      name: 'A',
      characterId: 'naruto',
      roomMode: 'arena',
      stageId: 'hiddenLeaf',
      totalRounds: 2,
    }),
  ])('rejects untrusted client data: %s', (raw) => {
    expect(parseClientMessage(raw)).toBeNull();
  });

  it('lets an arena room name a village or a city, and nothing else', () => {
    const create = (extra: object) => JSON.stringify({
      type: 'create',
      protocol: PROTOCOL_VERSION,
      simulation: SIMULATION_VERSION,
      name: 'Kakashi',
      characterId: 'naruto',
      roomMode: 'arena',
      stageId: 'hiddenLeaf',
      totalRounds: 3,
      ...extra,
    });
    expect(PROTOCOL_VERSION).toBe(6);
    expect(ONLINE_CITY_MAPS).toEqual(['rome', 'barcelona', 'budapest']);
    expect(parseClientMessage(create({ arenaMapId: 'rome' }))).toMatchObject({ arenaMapId: 'rome' });
    expect(parseClientMessage(create({ arenaMapId: 'hiddenMist' }))).toMatchObject({
      arenaMapId: 'hiddenMist',
    });
    expect(parseClientMessage(create({}))).not.toBeNull();
    // The playtest's control, unknown ids, and a co-op room naming a map.
    expect(parseClientMessage(create({ arenaMapId: 'romeControl' }))).toBeNull();
    expect(parseClientMessage(create({ arenaMapId: 'paris' }))).toBeNull();
    expect(parseClientMessage(create({ roomMode: 'coop', arenaMapId: 'rome' }))).toBeNull();
    // Every online city is a city in the catalog.
    ONLINE_CITY_MAPS.forEach((id) => expect(getArenaMap(id)?.family).toBe('city'));
    expect(isOnlineArenaMapId('hiddenLeaf')).toBe(true);
  });

  it('lets a raid room name its village, never a map or another version', () => {
    const raid = (extra: object) => JSON.stringify({
      type: 'create',
      protocol: PROTOCOL_VERSION,
      simulation: SIMULATION_VERSION,
      name: 'Kakashi',
      characterId: 'naruto',
      roomMode: 'raid',
      stageId: 'hiddenCloud',
      totalRounds: 1,
      ...extra,
    });
    expect(parseClientMessage(raid({}))).toMatchObject({ roomMode: 'raid', stageId: 'hiddenCloud' });
    expect(parseClientMessage(raid({ arenaMapId: 'hiddenCloud' }))).toBeNull();
    expect(parseClientMessage(raid({ stageId: 'konoha' }))).toBeNull();
    expect(parseClientMessage(raid({ roomMode: 'bossRaid' }))).toBeNull();
    // A client from before raids speaks protocol 4: the server answers it
    // upgrade-required (server/onlineServer.raid.test.ts).
    expect(parseClientMessage(raid({ protocol: 4 }))).toBeNull();
    expect(parseServerMessage(JSON.stringify({
      type: 'lobby',
      roomId: 'ABC234',
      stageId: 'hiddenCloud',
      arenaMapId: 'hiddenCloud',
      roomMode: 'raid',
      capacity: 4,
      totalRounds: 1,
      players: [],
    }))).toMatchObject({ roomMode: 'raid' });
  });

  it('lets only a raid room pick a difficulty, from the campaign\'s levels', () => {
    const create = (extra: object) => JSON.stringify({
      type: 'create',
      protocol: PROTOCOL_VERSION,
      simulation: SIMULATION_VERSION,
      name: 'Kakashi',
      characterId: 'naruto',
      roomMode: 'raid',
      stageId: 'hiddenSand',
      totalRounds: 1,
      ...extra,
    });
    ['story', 'normal', 'hard'].forEach((difficulty) => {
      expect(parseClientMessage(create({ difficulty }))).toMatchObject({ difficulty });
    });
    // Absent, the server plays Normal, as raids did before the picker.
    expect(parseClientMessage(create({}))).not.toBeNull();
    expect(parseClientMessage(create({ difficulty: 'easy' }))).toBeNull();
    expect(parseClientMessage(create({ difficulty: 1 }))).toBeNull();
    expect(parseClientMessage(create({ roomMode: 'coop', difficulty: 'story' }))).toBeNull();
    expect(parseClientMessage(create({
      roomMode: 'arena', totalRounds: 3, difficulty: 'hard',
    }))).toBeNull();
    // A protocol 5 client knows no difficulty: the server tells it to reload.
    expect(parseClientMessage(create({ protocol: 5, difficulty: 'story' }))).toBeNull();
    const lobby = (extra: object) => JSON.stringify({
      type: 'lobby',
      roomId: 'ABC234',
      stageId: 'hiddenSand',
      arenaMapId: 'hiddenSand',
      roomMode: 'raid',
      capacity: 4,
      totalRounds: 1,
      players: [],
      ...extra,
    });
    expect(parseServerMessage(lobby({ difficulty: 'story' }))).toMatchObject({ difficulty: 'story' });
    expect(parseServerMessage(lobby({ difficulty: 'nightmare' }))).toBeNull();
  });

  it('reads a raid result, and a reward only on a won raid', () => {
    const result = (extra: object) => JSON.stringify({
      type: 'raid-result',
      key: '0f1e2d3c4b5a6978',
      stageId: 'hiddenSand',
      difficulty: 'story',
      won: true,
      ...extra,
    });
    const reward = { embers: 11, firstClearEmbers: 27 };
    expect(parseServerMessage(result({ reward }))).toEqual({
      type: 'raid-result',
      key: '0f1e2d3c4b5a6978',
      stageId: 'hiddenSand',
      difficulty: 'story',
      won: true,
      reward,
    });
    expect(parseServerMessage(result({ won: false }))).toMatchObject({ won: false });
    // A lost raid pays nothing, and a reward is two whole amounts and no more.
    expect(parseServerMessage(result({ won: false, reward }))).toBeNull();
    expect(parseServerMessage(result({ reward: { embers: -5, firstClearEmbers: 0 } }))).toBeNull();
    expect(parseServerMessage(result({ reward: { embers: 1.5, firstClearEmbers: 0 } }))).toBeNull();
    expect(parseServerMessage(result({ reward: { ...reward, scarf: 'ember' } }))).toBeNull();
    expect(parseServerMessage(result({ key: '' }))).toBeNull();
    expect(parseServerMessage(result({ difficulty: 'easy' }))).toBeNull();
    expect(parseServerMessage(result({ won: 'yes' }))).toBeNull();
  });

  it('reads a lobby only with the map its room plays', () => {
    const lobby = (extra: object) => JSON.stringify({
      type: 'lobby',
      roomId: 'ABC234',
      stageId: 'hiddenLeaf',
      roomMode: 'arena',
      capacity: 4,
      totalRounds: 3,
      players: [],
      ...extra,
    });
    expect(parseServerMessage(lobby({ arenaMapId: 'barcelona' })))
      .toMatchObject({ arenaMapId: 'barcelona' });
    expect(parseServerMessage(lobby({}))).toBeNull();
  });

  it('rejects messages above the wire-size limit', () => {
    expect(parseClientMessage(JSON.stringify({
      type: 'leave', padding: 'x'.repeat(MAX_CLIENT_MESSAGE_BYTES),
    }))).toBeNull();
  });

  it('reads a round-trip ping and its pong, and nothing more in them', () => {
    expect(parseClientMessage(JSON.stringify({ type: 'ping', id: 7 })))
      .toEqual({ type: 'ping', id: 7 });
    expect(parseClientMessage(JSON.stringify({ type: 'ping', id: -1 }))).toBeNull();
    expect(parseClientMessage(JSON.stringify({ type: 'ping', id: 1.5 }))).toBeNull();
    expect(parseClientMessage(JSON.stringify({ type: 'ping' }))).toBeNull();
    // A ping is no way to smuggle state in.
    expect(parseClientMessage(JSON.stringify({ type: 'ping', id: 1, seat: 0 }))).toBeNull();
    expect(parseServerMessage(JSON.stringify({ type: 'pong', id: 7 })))
      .toEqual({ type: 'pong', id: 7 });
    expect(parseServerMessage(JSON.stringify({ type: 'pong', id: 'x' }))).toBeNull();
  });

  it('accepts snapshots only when they contain state data', () => {
    expect(parseServerMessage(JSON.stringify({
      type: 'snapshot', tick: 2, ack: 4, patch: { paused: false },
    }))).toEqual({
      type: 'snapshot', tick: 2, ack: 4, patch: { paused: false }
    });
    expect(parseServerMessage(JSON.stringify({
      type: 'snapshot', tick: 2, ack: 4,
    }))).toBeNull();
  });

  it('reads edits to a held state, and asks for a whole one with nothing else in it', () => {
    const edits = {
      type: 'snapshot',
      tick: 3,
      ack: 4,
      patch: { tick: 3 },
      base: 2,
      changes: [[['players', 0, 'x'], 2.5]],
      cells: [[4, 5, 'Empty']],
    };
    expect(parseServerMessage(JSON.stringify(edits))).toEqual(edits);
    // The edits' contents are checked where they apply; their shape here.
    expect(parseServerMessage(JSON.stringify({ ...edits, cells: { 4: 'Empty' } }))).toBeNull();
    expect(parseServerMessage(JSON.stringify({ ...edits, changes: 'x' }))).toBeNull();
    expect(parseServerMessage(JSON.stringify({ ...edits, base: 'x' }))).toBeNull();

    expect(parseClientMessage(JSON.stringify({ type: 'resync' }))).toEqual({ type: 'resync' });
    expect(parseClientMessage(JSON.stringify({ type: 'resync', seat: 1 }))).toBeNull();
  });
});
