import React, { Suspense, useEffect } from 'react';
import { Routes, Route, useParams } from 'react-router-dom';
import { ThemeProvider } from '@mui/material/styles';
import theme from './theme/InstructionsTheme';
import './App.css';
import { WelcomeScreen } from './view/WelcomeScreen/WelcomeScreen';
import { ConfigScreen } from './view/ConfigScreen/ConfigScreen';
import { InstructionsScreen } from './view/InstructionsScreen/InstructionsScreen';
import { DojoScreen } from './view/DojoScreen/DojoScreen';
import { DailyScreen } from './view/DailyScreen/DailyScreen';
import { OnlineLobbyScreen } from './view/OnlineScreen/OnlineLobbyScreen';
import { NotFoundScreen } from './view/NotFoundScreen/NotFoundScreen';
import { GameSettingsProvider } from './contexts/GameSettingsContext';
import { getArenaMap } from './content/arenaMaps';
import { CityLoadingCard } from './view/CityArena/CityArena';
import { MenuPad } from './input/MenuPad';
import { TouchMode } from './input/TouchMode';
import { UpdateReadyNote } from './view/UpdateNote/UpdateReadyNote';
import {
  dailyMatchChunk,
  dojoRoomChunk,
  gameScreenChunk,
  onlineGameChunk,
  hubScreenChunk,
  replaysChunk,
  replayLinkChunk,
  lazyScreen,
  usePrefetchGameScreen,
  usePrefetchGameScreenWhenIdle,
  usePrefetchHubScreen,
} from './view/routeChunks';

// The match (three.js, the scene, the HUD) is about 255 KB gzip that the menus
// never run, so it loads on demand. The menus start the download early.
const GameScreen = lazyScreen(gameScreenChunk, 'GameScreen');
const OnlineGameScreen = lazyScreen(onlineGameChunk, 'OnlineGameScreen');
const DojoRoomScreen = lazyScreen(dojoRoomChunk, 'DojoRoomScreen');
const DailyMatchScreen = lazyScreen(dailyMatchChunk, 'DailyMatchScreen');
const HubScreen = lazyScreen(hubScreenChunk, 'HubScreen');
const ReplaysScreen = lazyScreen(replaysChunk, 'ReplaysScreen');
const ReplayLinkScreen = lazyScreen(replayLinkChunk, 'ReplayLinkScreen');

// Quick Play skips the Mission Deck, so the title screen fetches the match
// once it is idle; the Mission Deck fetches it as soon as it opens.
const PrefetchGameWhenIdle = () => {
  usePrefetchGameScreenWhenIdle();
  return null;
};
const PrefetchGame = () => {
  usePrefetchGameScreen();
  return null;
};
// The dojo's room list fetches the room screen (and the match it runs).
const PrefetchDojoRoom = () => {
  useEffect(() => {
    dojoRoomChunk.prefetch();
  }, []);
  return null;
};
// Today's challenge fetches its match while the player reads the brief.
const PrefetchDailyMatch = () => {
  useEffect(() => {
    dailyMatchChunk.prefetch();
  }, []);
  return null;
};
const PrefetchHub = () => {
  usePrefetchHubScreen();
  return null;
};

// While a screen's chunk downloads: a skeleton shaped like the match (the
// HUD strip over the square arena), not a spinner.
const gameLoading = (
  <div
    role="status"
    style={{
      minHeight: '100dvh',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      gap: 16,
      padding: 24,
      color: 'var(--anime-paper-light)',
      background: 'var(--anime-night)',
    }}
  >
    <span className="caption-4">Loading game...</span>
    <div className="skeleton" aria-hidden="true" style={{ width: 'min(960px, 100%)', height: 48 }} />
    <div
      className="skeleton"
      aria-hidden="true"
      style={{ width: 'min(640px, 100%, calc(100dvh - 160px))', aspectRatio: '1 / 1' }}
    />
  </div>
);

// A city match's route adds the city's name, map and OpenStreetMap credit.
const GameRouteLoading = () => {
  const { selectedMap } = useParams();
  const arena = getArenaMap(selectedMap);
  if (arena?.family !== 'city') return gameLoading;
  return (
    <div style={{ position: 'relative' }}>
      {gameLoading}
      <CityLoadingCard entry={arena} />
    </div>
  );
};

export function App() {
  return (
    <GameSettingsProvider>
      <ThemeProvider theme={theme}>
        {/* Gamepads drive every screen's menus and dialogs. */}
        <MenuPad />
        {/* Touch controls on touch screens, until a keyboard or pad is used. */}
        <TouchMode />
        {/* A newer build took over: offer the reload, outside matches. */}
        <UpdateReadyNote />
        {/* One landmark for every screen; MUI dialogs portal outside it. */}
        <main id="main-content">
          <Routes>
            <Route
              path="/"
              element={(
                <>
                  <PrefetchGameWhenIdle />
                  <WelcomeScreen />
                </>
              )}
            />
            <Route
              path="/config"
              element={(
                <>
                  <PrefetchGame />
                  <PrefetchHub />
                  <ConfigScreen />
                </>
              )}
            />
            <Route path="/instructions" element={<InstructionsScreen />} />
            <Route
              path="/replays"
              element={<Suspense fallback={gameLoading}><ReplaysScreen /></Suspense>}
            />
            {/* REPLAY_LINK_PATH: the match rides in the fragment, never sent here. */}
            <Route
              path="/watch"
              element={<Suspense fallback={gameLoading}><ReplayLinkScreen /></Suspense>}
            />
            <Route path="/online" element={<OnlineLobbyScreen />} />
            <Route path="/online/:roomId" element={<OnlineLobbyScreen />} />
            <Route
              path="/online/:roomId/play"
              element={<Suspense fallback={gameLoading}><OnlineGameScreen /></Suspense>}
            />
            <Route
              path="/dojo"
              element={(
                <>
                  <PrefetchDojoRoom />
                  <DojoScreen />
                </>
              )}
            />
            <Route
              path="/dojo/:roomId"
              element={<Suspense fallback={gameLoading}><DojoRoomScreen /></Suspense>}
            />
            <Route
              path="/daily"
              element={(
                <>
                  <PrefetchDailyMatch />
                  <DailyScreen />
                </>
              )}
            />
            <Route
              path="/daily/play"
              element={<Suspense fallback={gameLoading}><DailyMatchScreen /></Suspense>}
            />
            <Route
              path="/hub/:stageId"
              element={(
                <>
                  <PrefetchGame />
                  <Suspense fallback={gameLoading}><HubScreen /></Suspense>
                </>
              )}
            />
            <Route
              path="/game/:numOfPlayers/:numOfRounds/:selectedMap"
              element={<Suspense fallback={<GameRouteLoading />}><GameScreen /></Suspense>}
            />
            <Route path="*" element={<NotFoundScreen />} />
          </Routes>
        </main>
      </ThemeProvider>
    </GameSettingsProvider>
  );
}
