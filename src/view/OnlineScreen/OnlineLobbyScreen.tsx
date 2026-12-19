import React, { useEffect, useMemo, useState } from 'react';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import GroupIcon from '@mui/icons-material/Group';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import PersonIcon from '@mui/icons-material/Person';
import PublicIcon from '@mui/icons-material/Public';
import ReplayIcon from '@mui/icons-material/Replay';
import SportsKabaddiIcon from '@mui/icons-material/SportsKabaddi';
import WhatshotIcon from '@mui/icons-material/Whatshot';
import {
  Button, ListSubheader, MenuItem, Select, ToggleButton, ToggleButtonGroup,
} from '@mui/material';
import { useNavigate, useParams } from 'react-router-dom';
import {
  CHARACTER_DEFINITIONS, CharacterId, STAGE_DEFINITIONS, StageId, getBossDefinition,
  getStageDefinition,
} from '../../content';
import { getOnlineSession } from '../../network/onlineSession';
import {
  ONLINE_CITY_MAPS, ONLINE_ROUND_OPTIONS, OnlineArenaMapId, OnlineRoomMode, OnlineRounds,
} from '../../network/protocol';
import { getArenaMap } from '../../content/arenaMaps';
import { formatEmbers } from '../../content/hubShop';
import { raidRewardFor } from '../../content/raidRewards';
import {
  DEFAULT_DIFFICULTY, DIFFICULTIES, DIFFICULTY_IDS, DifficultyId,
} from '../../engine/difficulty';
import { useOnlineSessionSnapshot } from '../../hooks/useOnlineGame';
import { MAIN_MENU_LABEL } from '../ConfigScreen/menuCopy';
import {
  CharacterButton, CharacterGrid, ChoiceCopy, ChoiceHint, CompactButton, ErrorActions,
  ExperienceChoice, ExperienceGrid, Field, InviteLink, OnlineError, OnlineHeader, OnlinePage,
  OnlinePanel, OnlineShell, PlayerList, RoomCode, RoomSkeleton, RoundToggles, SetupGrid,
} from './OnlineScreen.styles';
import { CONNECTING_MESSAGE, describeOnlineError } from './onlineCopy';
import { WakingServerNote } from './WakingServerNote';
import { OfflineNote } from './OfflineNote';

function savedName(): string {
  try {
    return localStorage.getItem('shinobiOnlineName') ?? '';
  } catch {
    return '';
  }
}

type Attempt = 'create' | 'join';
type CopyState = 'idle' | 'copied' | 'failed';

const ROOM_LABELS: Record<OnlineRoomMode, string> = {
  coop: 'Co-op Campaign',
  arena: 'Online Arena',
  raid: 'Boss Raid',
};

const CREATE_HEADINGS: Record<OnlineRoomMode, string> = {
  coop: 'Create a co-op mission',
  arena: 'Create an arena',
  raid: 'Create a boss raid',
};

const START_LABELS: Record<OnlineRoomMode, string> = {
  coop: 'Start mission',
  arena: 'Start battle',
  raid: 'Start raid',
};

/**
 * What each campaign difficulty means in a raid. The campaign's own lines
 * speak of enemies and lives, which a raid sets differently: no enemies, and
 * one shared life per player at every difficulty (engine/bossRaid.ts).
 */
const RAID_DIFFICULTY_NOTES: Record<DifficultyId, string> = {
  story: 'For learning the beast: less health and slower attacks.',
  normal: 'The intended challenge.',
  hard: 'The original pressure: full health and the fastest attacks.',
};

function raidDifficultyDetail(difficulty: DifficultyId): string {
  const { embers, firstClearEmbers } = raidRewardFor(difficulty);
  return `${RAID_DIFFICULTY_NOTES[difficulty]} A win pays each player ${formatEmbers(embers)}, ${formatEmbers(embers + firstClearEmbers)} on their first win of this raid.`;
}

/** A raid names its beast first: two villages share Kurama. */
function raidTargetName(stageId: StageId): string {
  const stage = getStageDefinition(stageId);
  return `${getBossDefinition(stage.bossId).name} · ${stage.name}`;
}

/** While a socket opens: the room's invite and seat panels as skeletons. */
function RoomLoading({ message, connecting }: { message: string; connecting: boolean }) {
  const bar = (width: string, height: number) => (
    <div className="skeleton" aria-hidden="true" style={{ width, height }} />
  );
  return (
    <RoomSkeleton role="status">
      <span>{message}</span>
      <WakingServerNote connecting={connecting} />
      <SetupGrid aria-hidden="true">
        <OnlinePanel>
          {bar('45%', 32)}
          {bar('70%', 48)}
          {bar('100%', 44)}
          {bar('60%', 20)}
        </OnlinePanel>
        <OnlinePanel>
          {bar('35%', 32)}
          {[0, 1, 2, 3].map((seat) => <React.Fragment key={seat}>{bar('100%', 48)}</React.Fragment>)}
          {bar('100%', 44)}
        </OnlinePanel>
      </SetupGrid>
    </RoomSkeleton>
  );
}

export function OnlineLobbyScreen() {
  const navigate = useNavigate();
  const { roomId: routeRoomId } = useParams();
  const session = useMemo(getOnlineSession, []);
  const online = useOnlineSessionSnapshot(session);
  const [name, setName] = useState(savedName);
  const [roomCode, setRoomCode] = useState(routeRoomId?.toUpperCase() ?? '');
  const [characterId, setCharacterId] = useState<CharacterId>('naruto');
  const [roomMode, setRoomMode] = useState<OnlineRoomMode>('coop');
  const [stageId, setStageId] = useState<StageId>('hiddenLeaf');
  // An arena room's map: any village, or a city.
  const [arenaMapId, setArenaMapId] = useState<OnlineArenaMapId>('hiddenLeaf');
  const [totalRounds, setTotalRounds] = useState<OnlineRounds>(3);
  // A raid's difficulty: the campaign's levels, Normal until the host picks.
  const [raidDifficulty, setRaidDifficulty] = useState<DifficultyId>(DEFAULT_DIFFICULTY);
  const [copyState, setCopyState] = useState<CopyState>('idle');
  // The last create or join, so an error can offer the same try again.
  const [attempt, setAttempt] = useState<Attempt | null>(null);

  useEffect(() => {
    if (routeRoomId && online.status === 'idle') session.resumeStored(routeRoomId.toUpperCase());
  }, [online.status, routeRoomId, session]);

  useEffect(() => {
    if (online.status === 'playing' && online.roomId) {
      navigate(`/online/${online.roomId}/play`, { replace: true });
    }
  }, [navigate, online.roomId, online.status]);

  const rememberName = () => {
    try {
      localStorage.setItem('shinobiOnlineName', name.trim());
    } catch {
      // The room can still open when storage is unavailable.
    }
  };

  const createRoom = () => {
    if (!name.trim()) return;
    rememberName();
    setAttempt('create');
    if (roomMode === 'arena') {
      // A city is no stage: the room still names a village for its stage.
      const village = STAGE_DEFINITIONS.find((stage) => stage.id === arenaMapId)?.id ?? stageId;
      session.create(name, characterId, roomMode, village, totalRounds, arenaMapId);
    } else if (roomMode === 'raid') {
      // One fight: the round count is only there for the arena.
      session.create(name, characterId, roomMode, stageId, 1, undefined, raidDifficulty);
    } else {
      session.create(name, characterId, roomMode, stageId, totalRounds);
    }
  };

  const joinRoom = () => {
    if (!name.trim() || roomCode.length !== 6) return;
    rememberName();
    setAttempt('join');
    session.join(roomCode, name, characterId);
  };

  const chooseCharacter = (next: CharacterId) => {
    setCharacterId(next);
    if (online.status === 'lobby') session.selectCharacter(next);
  };

  const ownPlayer = online.players.find((player) => player.seat === online.seat);
  const isHost = online.seat === 0;
  const allReady = online.players.length >= 2
    && online.players.every((player) => player.connected && player.ready);
  const openSeats = Math.max(0, online.capacity - online.players.length);
  const roomStage = getStageDefinition(online.stageId);
  let roomMapName = roomStage.name;
  if (online.roomMode === 'arena') roomMapName = getArenaMap(online.arenaMapId)?.name ?? roomStage.name;
  if (online.roomMode === 'raid') {
    roomMapName = raidTargetName(online.stageId);
    if (online.difficulty) roomMapName += ` · ${DIFFICULTIES[online.difficulty].label}`;
  }
  const roomLabel = ROOM_LABELS[online.roomMode];
  const inviteUrl = online.roomId ? `${window.location.origin}/online/${online.roomId}` : '';
  const copyInvite = async () => {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopyState('copied');
      window.setTimeout(() => setCopyState('idle'), 1500);
    } catch {
      // No clipboard (an insecure page, or permission refused): show the link.
      setCopyState('failed');
    }
  };
  const leave = () => {
    session.leave();
    navigate('/');
  };

  // Opening a socket, or rejoining after a drop: the room is on its way.
  const busy = online.status === 'connecting' || online.status === 'reconnecting';
  const problem = online.error && !busy ? describeOnlineError(online.error) : null;
  const canRetry = Boolean(problem?.retry && (online.token || attempt));
  const retry = () => {
    // A seat the session still holds is tried again, never swapped for a new room.
    if (online.token) session.rejoin();
    else if (attempt === 'join') joinRoom();
    else createRoom();
  };

  let body: React.ReactNode;
  if (busy) {
    body = (
      <RoomLoading
        message={online.status === 'reconnecting' && online.error ? online.error : CONNECTING_MESSAGE}
        connecting={online.status === 'connecting'}
      />
    );
  } else if (online.status !== 'lobby') {
    body = (
      <>
        <OnlinePanel>
          <h2>Your fighter</h2>
          <Field>
            Display name
            <input aria-label="display name" value={name} maxLength={16} autoComplete="nickname" onChange={(event) => setName(event.target.value)} />
          </Field>
          <CharacterGrid aria-label="choose fighter">
            {CHARACTER_DEFINITIONS.map((character) => (
              <CharacterButton key={character.id} variant="outlined" chosen={characterId === character.id} aria-pressed={characterId === character.id} onClick={() => chooseCharacter(character.id)}>
                {character.name}
              </CharacterButton>
            ))}
          </CharacterGrid>
        </OnlinePanel>
        <ExperienceGrid>
          <ExperienceChoice
            variant="outlined"
            startIcon={<PersonIcon />}
            onClick={() => navigate('/config?mode=solo')}
          >
            <ChoiceCopy>
              <span>Solo Campaign</span>
              <ChoiceHint>Continue your own village journey.</ChoiceHint>
            </ChoiceCopy>
          </ExperienceChoice>
          <ExperienceChoice
            variant={roomMode === 'coop' ? 'contained' : 'outlined'}
            startIcon={<GroupIcon />}
            aria-pressed={roomMode === 'coop'}
            onClick={() => setRoomMode('coop')}
          >
            <ChoiceCopy>
              <span>Co-op Campaign</span>
              <ChoiceHint>Share missions, lives, enemies, and bosses.</ChoiceHint>
            </ChoiceCopy>
          </ExperienceChoice>
          <ExperienceChoice
            variant={roomMode === 'arena' ? 'contained' : 'outlined'}
            startIcon={<SportsKabaddiIcon />}
            aria-pressed={roomMode === 'arena'}
            onClick={() => setRoomMode('arena')}
          >
            <ChoiceCopy>
              <span>Online Arena</span>
              <ChoiceHint>Last shinobi standing wins the round.</ChoiceHint>
            </ChoiceCopy>
          </ExperienceChoice>
          <ExperienceChoice
            variant={roomMode === 'raid' ? 'contained' : 'outlined'}
            startIcon={<WhatshotIcon />}
            aria-pressed={roomMode === 'raid'}
            onClick={() => setRoomMode('raid')}
          >
            <ChoiceCopy>
              <span>Boss Raid</span>
              <ChoiceHint>Team up against one tailed beast.</ChoiceHint>
            </ChoiceCopy>
          </ExperienceChoice>
        </ExperienceGrid>
        <SetupGrid>
          <OnlinePanel>
            <h2>{CREATE_HEADINGS[roomMode]}</h2>
            {roomMode === 'raid' && (
              <Field>
                Tailed beast
                <Select
                  inputProps={{ 'aria-label': 'tailed beast' }}
                  size="small"
                  value={stageId}
                  onChange={(event) => setStageId(event.target.value as StageId)}
                >
                  {STAGE_DEFINITIONS.map((stage) => (
                    <MenuItem key={stage.id} value={stage.id}>{raidTargetName(stage.id)}</MenuItem>
                  ))}
                </Select>
              </Field>
            )}
            {roomMode === 'raid' && (
              <RoundToggles>
                <ToggleButtonGroup
                  exclusive
                  fullWidth
                  size="small"
                  value={raidDifficulty}
                  aria-label="raid difficulty"
                  onChange={(_, value: DifficultyId | null) => {
                    if (value) setRaidDifficulty(value);
                  }}
                >
                  {DIFFICULTY_IDS.map((id) => (
                    <ToggleButton key={id} value={id} aria-describedby="raid-difficulty-detail">
                      {DIFFICULTIES[id].label}
                    </ToggleButton>
                  ))}
                </ToggleButtonGroup>
              </RoundToggles>
            )}
            {roomMode === 'coop' && (
              <Field>
                Village
                <Select
                  inputProps={{ 'aria-label': 'village' }}
                  size="small"
                  value={stageId}
                  onChange={(event) => setStageId(event.target.value as StageId)}
                >
                  {STAGE_DEFINITIONS.map((stage) => (
                    <MenuItem key={stage.id} value={stage.id}>{stage.name}</MenuItem>
                  ))}
                </Select>
              </Field>
            )}
            {roomMode === 'arena' && (
              <Field>
                Arena
                <Select
                  inputProps={{ 'aria-label': 'arena' }}
                  size="small"
                  value={arenaMapId}
                  onChange={(event) => setArenaMapId(event.target.value as OnlineArenaMapId)}
                >
                  <ListSubheader>Villages</ListSubheader>
                  {STAGE_DEFINITIONS.map((stage) => (
                    <MenuItem key={stage.id} value={stage.id}>{stage.name}</MenuItem>
                  ))}
                  <ListSubheader>Cities</ListSubheader>
                  {ONLINE_CITY_MAPS.map((id) => (
                    <MenuItem key={id} value={id}>{getArenaMap(id)?.name ?? id}</MenuItem>
                  ))}
                </Select>
              </Field>
            )}
            {roomMode === 'arena' && (
              <RoundToggles>
                <ToggleButtonGroup
                  exclusive
                  fullWidth
                  size="small"
                  value={totalRounds}
                  aria-label="match rounds"
                  onChange={(_, value: OnlineRounds | null) => {
                    if (value) setTotalRounds(value);
                  }}
                >
                  {ONLINE_ROUND_OPTIONS.map((rounds) => (
                    <ToggleButton key={rounds} value={rounds} aria-label={`${rounds} rounds`}>
                      {rounds === 1 ? '1 Round' : `Best of ${rounds}`}
                    </ToggleButton>
                  ))}
                </ToggleButtonGroup>
              </RoundToggles>
            )}
            {roomMode === 'raid' && (
              <p id="raid-difficulty-detail">{raidDifficultyDetail(raidDifficulty)}</p>
            )}
            <p>
              {roomMode === 'raid'
                ? 'Two to four shinobi start in the beast\'s arena and share one pool of lives. The beast grows tougher for every player.'
                : 'Invite anyone you like. The room holds up to four shinobi.'}
            </p>
            <Button variant="contained" startIcon={<PublicIcon />} disabled={!name.trim()} onClick={createRoom}>Create room</Button>
          </OnlinePanel>
          <OnlinePanel>
            <h2>Join a room</h2>
            <Field>
              Room code
              <input aria-label="room code" value={roomCode} maxLength={6} autoCapitalize="characters" onChange={(event) => setRoomCode(event.target.value.toUpperCase())} />
            </Field>
            <p>Ask the host for the six character code on their invite.</p>
            <Button variant="outlined" disabled={!name.trim() || roomCode.length !== 6} onClick={joinRoom}>Join room</Button>
          </OnlinePanel>
        </SetupGrid>
      </>
    );
  } else {
    body = (
      <SetupGrid>
        <OnlinePanel>
          <h2>Invite code</h2>
          <RoomCode>{online.roomId}</RoomCode>
          <Button startIcon={<ContentCopyIcon />} variant="outlined" onClick={copyInvite}>
            {copyState === 'copied' ? 'Invite link copied' : 'Copy invite link'}
          </Button>
          {copyState === 'failed' && (
            <>
              <p role="alert">Could not copy the link. Select it below and copy it by hand.</p>
              <InviteLink>{inviteUrl}</InviteLink>
            </>
          )}
          <p>
            {`${roomLabel} · ${roomMapName}`}
            {online.roomMode === 'arena' ? ` · Best of ${online.totalRounds}` : ''}
          </p>
        </OnlinePanel>
        <OnlinePanel>
          <h2>Players</h2>
          <PlayerList aria-label="room players">
            {Array.from({ length: online.capacity }, (_, seat) => {
              const player = online.players.find((item) => item.seat === seat);
              let playerStatus = '';
              if (player) playerStatus = player.ready ? 'Ready' : 'Choosing';
              return (
                <li key={seat} data-open={!player}>
                  <span>
                    {player ? `P${seat + 1} · ${player.name}${seat === 0 ? ' · Host' : ''}` : `P${seat + 1} · Open`}
                  </span>
                  <span>{playerStatus}</span>
                </li>
              );
            })}
          </PlayerList>
          <p>
            {online.players.length < 2
              ? 'Invite at least one teammate or rival.'
              : `${openSeats} open ${openSeats === 1 ? 'seat' : 'seats'}. The host starts when everyone is ready.`}
          </p>
          <Button variant={ownPlayer?.ready ? 'outlined' : 'contained'} disabled={!ownPlayer || !online.connected} onClick={() => session.setReady(!ownPlayer?.ready)}>
            {ownPlayer?.ready ? 'Not ready' : 'Ready'}
          </Button>
          {isHost && (
            <Button
              variant="contained"
              startIcon={<PlayArrowIcon />}
              disabled={!allReady || !online.connected}
              onClick={() => session.startMatch()}
            >
              {START_LABELS[online.roomMode]}
            </Button>
          )}
        </OnlinePanel>
      </SetupGrid>
    );
  }

  return (
    <OnlinePage>
      <OnlineShell>
        <OnlineHeader>
          <div>
            <h1>Online Room</h1>
            <p>Fight together in a mission or a boss raid, or face one another in the arena.</p>
          </div>
          <CompactButton startIcon={<ArrowBackIcon />} color="inherit" onClick={leave}>{MAIN_MENU_LABEL}</CompactButton>
        </OnlineHeader>
        <OfflineNote />
        {problem && (
          <OnlineError role="alert" aria-labelledby="online-problem-title">
            <h2 id="online-problem-title">{problem.title}</h2>
            <p>{problem.detail}</p>
            {/* In a room the panels below hold the next step. */}
            {online.status !== 'lobby' && (
              <ErrorActions>
                {canRetry && (
                  <Button variant="contained" startIcon={<ReplayIcon />} onClick={retry}>Try again</Button>
                )}
                <Button variant="outlined" startIcon={<ArrowBackIcon />} onClick={leave}>{MAIN_MENU_LABEL}</Button>
              </ErrorActions>
            )}
          </OnlineError>
        )}
        {body}
      </OnlineShell>
    </OnlinePage>
  );
}
