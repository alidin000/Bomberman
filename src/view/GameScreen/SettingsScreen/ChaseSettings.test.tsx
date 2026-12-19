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

describe('Settings → Chase controls', () => {
  it('shows under the Chase camera switch, starts on lazy follow, and switches to manual', () => {
    const saved: GamePreferences[] = [];
    render(<Settings onChange={(next) => saved.push(next)} />);
    // Nothing to choose with the overhead camera.
    expect(screen.queryByRole('group', { name: 'Chase controls' })).toBeNull();

    fireEvent.click(screen.getByLabelText('Chase camera'));
    const controls = screen.getByRole('group', { name: 'Chase controls' });
    expect(screen.getByRole('button', { name: 'Lazy follow' })).toHaveAttribute('aria-pressed', 'true');
    // The plain description of the choice describes the group.
    expect(controls).toHaveAccessibleDescription(/once you keep going/);

    fireEvent.click(screen.getByRole('button', { name: 'Manual camera' }));
    expect(saved[saved.length - 1]).toMatchObject({ cameraView: 'chase', chaseControls: 'manual' });
    expect(controls).toHaveAccessibleDescription(/Q and E/);
  });
});
