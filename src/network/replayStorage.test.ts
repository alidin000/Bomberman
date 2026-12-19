import {
  MAX_REPLAY_STORAGE_CHARS,
  MAX_SAVED_REPLAYS,
  REPLAYS_STORAGE_KEY,
  SavedReplay,
  deleteSavedReplay,
  listSavedReplays,
  loadSavedReplays,
  saveReplay,
} from './replayStorage';
import { REPLAY_VERSION } from './replay';
import { parseMapRows } from '../engine/mapLoader';
import { defaultMap } from '../constants/contants';

// localStorage holds the last few replays, capped by count and by size, so
// they never crowd out saves and settings.

function entry(id: string, streamChars = 40): SavedReplay {
  return {
    id,
    savedAt: Number(id.replace(/\D/g, '')) || 1,
    summary: {
      players: ['P1 Naruto', 'P2 Sasuke'],
      result: 'Naruto wins the match!',
      selectedMap: 'map1',
      rounds: 1,
      durationMs: 1000,
    },
    replay: {
      version: REPLAY_VERSION,
      config: {
        numPlayers: 2, totalRounds: 1, selectedMap: 'map1', map: parseMapRows(defaultMap), seed: 3,
      },
      stream: 'tm1r'.repeat(Math.ceil(streamChars / 4)).slice(0, streamChars - (streamChars % 4)),
    },
  };
}

// A Storage that refuses to grow past `quota` characters, like a full browser.
function storageWithQuota(quota: number): Storage {
  const data = new Map<string, string>();
  return {
    get length() { return data.size; },
    clear: () => data.clear(),
    key: (index) => Array.from(data.keys())[index] ?? null,
    getItem: (key) => data.get(key) ?? null,
    removeItem: (key) => { data.delete(key); },
    setItem: (key, value) => {
      if (value.length > quota) throw new DOMException('full', 'QuotaExceededError');
      data.set(key, value);
    },
  };
}

describe('saved replays', () => {
  beforeEach(() => localStorage.clear());

  it('keeps the newest few, newest first', () => {
    for (let i = 1; i <= MAX_SAVED_REPLAYS + 2; i += 1) saveReplay(entry(`m${i}`));
    const saved = loadSavedReplays();
    expect(saved.map((replay) => replay.id)).toEqual(['m5', 'm4', 'm3']);
    expect(saved).toHaveLength(MAX_SAVED_REPLAYS);
  });

  it('drops the oldest to stay under the size cap, and refuses one too big alone', () => {
    const third = Math.floor(MAX_REPLAY_STORAGE_CHARS / 3);
    saveReplay(entry('m1', third));
    saveReplay(entry('m2', third));
    // Together with both older ones this would pass the cap.
    expect(saveReplay(entry('m3', third))!.map((replay) => replay.id)).toEqual(['m3', 'm2']);
    expect(localStorage.getItem(REPLAYS_STORAGE_KEY)!.length)
      .toBeLessThanOrEqual(MAX_REPLAY_STORAGE_CHARS);

    expect(saveReplay(entry('huge', MAX_REPLAY_STORAGE_CHARS))).toBeNull();
    expect(loadSavedReplays().map((replay) => replay.id)).toEqual(['m3', 'm2']);
  });

  it('makes room from the oldest when the browser storage is full', () => {
    // Room for one replay, not two.
    const storage = storageWithQuota(JSON.stringify([entry('m0', 8_000)]).length + 100);
    saveReplay(entry('m1', 8_000), storage);
    saveReplay(entry('m2', 8_000), storage);
    const saved = saveReplay(entry('m3', 8_000), storage);
    expect(saved!.map((replay) => replay.id)).toEqual(['m3']);
    expect(loadSavedReplays(storage).map((replay) => replay.id)).toEqual(['m3']);
  });

  it('skips entries it cannot read or that an older version recorded', () => {
    const old = { ...entry('old'), replay: { ...entry('old').replay, version: REPLAY_VERSION - 1 } };
    localStorage.setItem(REPLAYS_STORAGE_KEY, JSON.stringify([entry('ok'), old, { id: 3 }]));
    expect(loadSavedReplays().map((replay) => replay.id)).toEqual(['ok']);
    localStorage.setItem(REPLAYS_STORAGE_KEY, '{not json');
    expect(loadSavedReplays()).toEqual([]);
  });

  it('lists what it cannot play, saying why, so the player can delete it', () => {
    const old = { ...entry('old'), replay: { ...entry('old').replay, version: REPLAY_VERSION - 1 } };
    const broken = { ...entry('broken'), replay: { ...entry('broken').replay, stream: 'm1q' } };
    localStorage.setItem(REPLAYS_STORAGE_KEY, JSON.stringify([entry('ok'), old, broken, { id: 3 }]));

    const listed = listSavedReplays();
    expect(listed.map(({ key, problem }) => ({ key, problem }))).toEqual([
      { key: 'ok', problem: null },
      { key: 'old', problem: 'old-version' },
      { key: 'broken', problem: 'unreadable' },
      // No id, no summary: still a row, keyed by its place.
      { key: '#3', problem: 'unreadable' },
    ]);
    expect(listed[0].replay).not.toBeNull();
    // An old recording keeps its date, map, fighters and result.
    expect(listed[1].summary?.result).toBe('Naruto wins the match!');
    expect(listed[1].replay).toBeNull();
    expect(listed[3].summary).toBeNull();

    expect(deleteSavedReplay(listed[1]).map(({ key }) => key)).toEqual(['ok', 'broken', '#2']);
    expect(deleteSavedReplay(listSavedReplays()[2]).map(({ key }) => key)).toEqual(['ok', 'broken']);
    // The playable one is untouched, and loads as before.
    expect(loadSavedReplays().map((replay) => replay.id)).toEqual(['ok']);
  });

  it('deletes by id when another tab saved in between', () => {
    saveReplay(entry('m1'));
    saveReplay(entry('m2'));
    const [, m1] = listSavedReplays();
    saveReplay(entry('m3'));

    expect(deleteSavedReplay(m1).map(({ key }) => key)).toEqual(['m3', 'm2']);
  });

  it('shows stored data that is not a list as one unreadable row, and clears it', () => {
    localStorage.setItem(REPLAYS_STORAGE_KEY, '{not json');
    const [row, ...rest] = listSavedReplays();
    expect(rest).toEqual([]);
    expect(row.problem).toBe('unreadable');

    expect(deleteSavedReplay(row)).toEqual([]);
    expect(localStorage.getItem(REPLAYS_STORAGE_KEY)).toBeNull();
    expect(listSavedReplays()).toEqual([]);
  });
});
