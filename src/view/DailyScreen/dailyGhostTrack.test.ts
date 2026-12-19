import { gameReducer } from '../../engine/reducer';
import { createDailyChallenge, createDailyConfig } from '../../content/dailyChallenge';
import { REPLAY_VERSION } from '../../network/replay';
import {
  loadDailyGhost, loadDailyGhostShown, saveDailyGhost, saveDailyGhostShown,
} from '../../story/dailyGhost';
import { buildGhostTrack, ghostStepAt } from './dailyGhostTrack';
import { playDailyRuns } from './dailyRuns.testutil';

const TODAY = '2026-12-18';
const challenge = createDailyChallenge(TODAY);
const config = createDailyConfig(challenge);
function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
}

describe('the daily ghost', () => {
  const [first, second] = playDailyRuns(config, 2);

  it('walks exactly where the recorded run walked, tick by tick', () => {
    const track = buildGhostTrack(config, first.stream);
    expect(track?.characterId).toBe(challenge.characterId);
    // Guard against a vacuous pass: the run went somewhere over many ticks.
    expect(first.steps.length).toBeGreaterThan(100);
    expect(new Set(first.steps.map((step) => `${step.x},${step.y}`)).size).toBeGreaterThan(3);
    first.steps.forEach((step, tick) => {
      expect({ tick, ...track?.steps[tick] }).toEqual({ tick, ...step });
    });
  });

  it('plays a retry\'s run from the day\'s config, the same as it was played', () => {
    // The second run started from RESTART, not from the screen's config.
    const track = buildGhostTrack(config, second.stream);
    expect(second.steps.length).toBeGreaterThan(100);
    expect(track?.steps).toEqual(second.steps);
    expect(second.steps).not.toEqual(first.steps);
  });

  it('never touches the match it walks beside', () => {
    const live = deepFreeze(gameReducer(null, { type: 'INIT', config: deepFreeze(config) }));
    const before = JSON.stringify(live);
    // Frozen: any write to the config or a live state would throw here.
    const once = buildGhostTrack(config, first.stream);
    const twice = buildGhostTrack(config, first.stream);
    expect(twice).toEqual(once);
    expect(JSON.stringify(live)).toBe(before);
  });

  it('shows nothing once the best run had ended or its ninja fell', () => {
    const track = buildGhostTrack(config, first.stream);
    if (!track) throw new Error('no track');
    const last = track.steps.length - 1;
    expect(ghostStepAt(track, 0)).not.toBeNull();
    expect(ghostStepAt(track, last + 1)).toBeNull();
    const fell = track.steps.findIndex((step) => !step.alive);
    if (fell >= 0) expect(ghostStepAt(track, fell)).toBeNull();
  });

  it('has no ghost for a stream that does not read or holds another run', () => {
    expect(buildGhostTrack(config, 't5?t5')).toBeNull();
    expect(buildGhostTrack(config, `${first.stream}z${first.stream}`)).toBeNull();
  });
});

describe('the daily ghost in storage', () => {
  beforeEach(() => localStorage.clear());

  it('keeps one day\'s best, and only for that day and this version', () => {
    expect(saveDailyGhost(TODAY, 't40m1r')).toEqual({ dateKey: TODAY, stream: 't40m1r' });
    expect(loadDailyGhost(TODAY)).toEqual({ dateKey: TODAY, stream: 't40m1r' });
    expect(loadDailyGhost('2026-12-19')).toBeNull();

    const stored = JSON.parse(localStorage.getItem('shinobiDailyGhost') ?? '{}');
    localStorage.setItem('shinobiDailyGhost', JSON.stringify({ ...stored, replayVersion: REPLAY_VERSION - 1 }));
    expect(loadDailyGhost(TODAY)).toBeNull();
    localStorage.setItem('shinobiDailyGhost', '{not json');
    expect(loadDailyGhost(TODAY)).toBeNull();
  });

  it('drops the old ghost when a new best was not recorded', () => {
    saveDailyGhost(TODAY, 't40m1r');
    expect(saveDailyGhost(TODAY, null)).toBeNull();
    expect(loadDailyGhost(TODAY)).toBeNull();
  });

  it('remembers turning the ghost off', () => {
    expect(loadDailyGhostShown()).toBe(true);
    saveDailyGhostShown(false);
    expect(loadDailyGhostShown()).toBe(false);
    saveDailyGhostShown(true);
    expect(loadDailyGhostShown()).toBe(true);
  });
});
