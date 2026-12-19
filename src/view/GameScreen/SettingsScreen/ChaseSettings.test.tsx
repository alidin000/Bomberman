import React, { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import SettingsScreen from './SettingsScreen';
import { DEFAULT_GAME_PREFERENCES, GamePreferences } from '../gamePreferences';

function Settings({ onChange }: { onChange: (preferences: GamePreferences) => void }) {
  const [preferences, setPreferences] = useState(DEFAULT_GAME_PREFERENCES);
  return (
    <MemoryRouter>
      <SettingsScreen
        open
        onClose={() => undefined}
        onRestart={() => undefined}
        onModifyControls={() => undefined}
        preferences={preferences}
        onPreferencesChange={(next) => {
          setPreferences(next);
          onChange(next);
        }}
      />
    </MemoryRouter>
  );
}

describe('Settings → chase camera', () => {
  it('shows how to look around under the Chase camera switch, and saves the look speed', () => {
    const saved: GamePreferences[] = [];
    render(<Settings onChange={(next) => saved.push(next)} />);
    // Nothing to set with the overhead camera.
    expect(screen.queryByRole('slider', { name: 'look speed' })).toBeNull();

    fireEvent.click(screen.getByLabelText('Chase camera'));
    const speed = screen.getByRole('slider', { name: 'look speed' });
    // The one line on how it turns describes the slider (this test runs as a desktop).
    expect(speed).toHaveAccessibleDescription(/move the mouse/);
    fireEvent.change(speed, { target: { value: '110' } });
    expect(saved[saved.length - 1]).toMatchObject({ cameraView: 'chase', chaseLookSpeed: 110 });
  });
});
