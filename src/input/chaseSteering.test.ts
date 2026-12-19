import {
  getChaseSteering, setChaseSteering, steerDirection, steerFor, turnChase,
} from './chaseSteering';

describe('chase camera steering', () => {
  afterEach(() => setChaseSteering(null));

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

  it('turns only the manual camera, and the next press follows the turn', () => {
    // Nothing to turn in the overhead view.
    expect(turnChase(null, 1)).toBe(false);
    // Lazy follow turns by itself.
    setChaseSteering({ playerId: 'player1', forward: 'up', controls: 'lazy' });
    expect(turnChase(null, 1)).toBe(false);
    expect(steerFor('player1', 'up')).toBe('up');
    // Manual: E looks a quarter right, so up now walks east...
    setChaseSteering({ playerId: 'player1', forward: 'up', controls: 'manual' });
    expect(turnChase(null, 1)).toBe(true);
    expect(steerFor('player1', 'up')).toBe('right');
    expect(steerFor('player1', 'left')).toBe('up');
    // ...and Q twice looks back past it, round to the west.
    turnChase('player1', -1);
    turnChase('player1', -1);
    expect(getChaseSteering()?.forward).toBe('left');
    // Another seat's turn keys do not turn this camera.
    expect(turnChase('player2', 1)).toBe(false);
    expect(getChaseSteering()?.forward).toBe('left');
  });
});
