import {
  getChaseSteering, lookChase, recenterChase, setChaseLookEnabled, setChaseSteering, steerDirection,
  steerFor, takeChaseLook, takeChaseRecenter,
} from './chaseSteering';

describe('chase camera steering', () => {
  afterEach(() => {
    setChaseSteering(null);
    setChaseLookEnabled(false);
  });

  it('turns each key by where the camera looks', () => {
    // Looking east: up walks east, left walks north, back walks west.
    expect(steerDirection('up', 'right')).toBe('right');
    expect(steerDirection('left', 'right')).toBe('up');
    expect(steerDirection('right', 'right')).toBe('down');
    expect(steerDirection('down', 'right')).toBe('left');
    // Looking south (down the board): every key is mirrored.
    expect(steerDirection('up', 'down')).toBe('down');
    expect(steerDirection('left', 'down')).toBe('right');
    // Looking north is the overhead view's own mapping.
    (['up', 'down', 'left', 'right'] as const).forEach((key) => {
      expect(steerDirection(key, 'up')).toBe(key);
    });
  });

  it('steers only the chased player, and nobody with the chase view off', () => {
    expect(steerFor('player1', 'up')).toBe('up');
    setChaseSteering({ playerId: 'player1', forward: 'left' });
    expect(steerFor('player1', 'up')).toBe('left');
    // A second human's keys keep plain board directions.
    expect(steerFor('player2', 'up')).toBe('up');
    // An online screen plays one seat: it steers whoever is chased.
    expect(steerFor(null, 'up')).toBe('left');
    setChaseSteering(null);
    expect(getChaseSteering()).toBeNull();
    expect(steerFor(null, 'up')).toBe('up');
  });

  it('takes look input only for a chase view in play, at the look speed, once', () => {
    setChaseLookEnabled(true, 1.5);
    // Nothing to turn in the overhead view.
    expect(lookChase(0.2)).toBe(false);
    expect(recenterChase()).toBe(false);
    setChaseSteering({ playerId: 'player1', forward: 'up' });
    expect(lookChase(0.2)).toBe(true);
    expect(lookChase(0.1)).toBe(true);
    expect(takeChaseLook()).toBeCloseTo(0.45);
    expect(takeChaseLook()).toBe(0);
    expect(recenterChase()).toBe(true);
    expect(takeChaseRecenter()).toBe(true);
    expect(takeChaseRecenter()).toBe(false);
    // Under a menu, and once the view has gone, nothing waits for later.
    lookChase(0.3);
    setChaseLookEnabled(false);
    expect(lookChase(0.3)).toBe(false);
    expect(takeChaseLook()).toBe(0);
    setChaseLookEnabled(true);
    lookChase(0.3);
    setChaseSteering(null);
    expect(takeChaseLook()).toBe(0);
  });
});
