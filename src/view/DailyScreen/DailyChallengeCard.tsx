import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@mui/material';
import EventOutlinedIcon from '@mui/icons-material/EventOutlined';
import {
  DAILY_PATH,
  createDailyChallenge,
  dailyDateKey,
  dailyObjectiveTitle,
  describeDailyObjective,
  formatDailyDate,
} from '../../content/dailyChallenge';
import { getArenaModifier } from '../../content/arenaModifiers';
import { loadDailyBest } from '../../story/dailyProgress';
import { DAILY_TITLE, describeDailyBest } from './dailyCopy';
import { DailyCard } from './DailyScreen.styles';

type DailyChallengeCardProps = {
  /** The clock that picks "today" (UTC); tests pass a fixed one. */
  // eslint-disable-next-line react/require-default-props -- the real clock by default
  now?: () => Date;
};

/**
 * Today's challenge on the Mission Deck: what it asks, where, and this
 * device's best so far, with the way in.
 */
export function DailyChallengeCard({ now = () => new Date() }: DailyChallengeCardProps) {
  const navigate = useNavigate();
  // Read once: the card keeps the day it opened on.
  const [dateKey] = useState(() => dailyDateKey(now()));
  const challenge = useMemo(() => createDailyChallenge(dateKey), [dateKey]);
  const [best] = useState(() => loadDailyBest(dateKey));
  const rule = getArenaModifier(challenge.modifier);

  return (
    <DailyCard aria-labelledby="daily-card-title">
      <span>{`${DAILY_TITLE} · ${formatDailyDate(dateKey)}`}</span>
      <h3 id="daily-card-title">
        {`${dailyObjectiveTitle(challenge.setup.objective.kind)} in ${challenge.arena.name}`}
      </h3>
      <p>{`${describeDailyObjective(challenge.setup)} · ${rule.name}`}</p>
      <p>{`Today's best: ${describeDailyBest(best)}`}</p>
      <Button
        variant="contained"
        startIcon={<EventOutlinedIcon />}
        onClick={() => navigate(DAILY_PATH)}
      >
        Today&apos;s challenge
      </Button>
    </DailyCard>
  );
}
