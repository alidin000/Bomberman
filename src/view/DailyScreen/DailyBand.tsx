import React from 'react';
import {
  DailyChallenge,
  dailyObjectiveTitle,
  describeDailyObjective,
  formatChallengeClock,
  formatDailyDate,
} from '../../content/dailyChallenge';
import { getArenaModifier } from '../../content/arenaModifiers';
import { EngineSelector, EngineStore, useEngineSelector } from '../../hooks/engineStore';
import { getChallengeScore, getChallengeTimeLeftMs } from '../../engine/challenge';
import { hudZoom } from '../GameScreen/scene/cameraFraming';
import { useViewportSize } from '../GameScreen/useViewportSize';
import {
  DojoBand,
  DojoBandHeader,
  DojoBandRoot,
  DojoControlRow,
  DojoGoalLine,
  DojoGoalText,
} from '../DojoScreen/DojoGoalBand.styles';
import { formatDailyScore } from './dailyCopy';

export interface DailyBandView {
  /** Whole seconds on the clock, rounded up like the clock shows them. */
  secondsLeft: number;
  /** Enemies or crates so far toward the target; 0 for survival. */
  done: number;
  bombsLeft: number | null;
  score: number;
}

/**
 * The band's numbers. It hands back the previous view while none of them
 * changes, so the band re-renders about once a second, not per tick.
 */
export const selectDailyBand: EngineSelector<DailyBandView | null> = (state, previous) => {
  const challenge = state?.challenge;
  if (!state || !challenge) return null;
  const objective = state.config.challenge?.objective;
  let done = 0;
  if (objective?.kind === 'hunt') done = challenge.defeated;
  if (objective?.kind === 'demolish') done = challenge.cratesBroken;
  const next: DailyBandView = {
    secondsLeft: Math.ceil(getChallengeTimeLeftMs(state) / 1000),
    done,
    bombsLeft: challenge.bombsLeft,
    score: getChallengeScore(state).score,
  };
  if (
    previous
    && previous.secondsLeft === next.secondsLeft
    && previous.done === next.done
    && previous.bombsLeft === next.bombsLeft
    && previous.score === next.score
  ) return previous;
  return next;
};

/** "2 of 4 enemies", "12 of 40 crates", "Hold out". */
export function dailyProgressText(challenge: DailyChallenge, done: number): string {
  const { objective } = challenge.setup;
  if (objective.kind === 'hunt') return `${Math.min(done, objective.target)} of ${objective.target} enemies`;
  if (objective.kind === 'demolish') return `${Math.min(done, objective.target)} of ${objective.target} crates`;
  return 'Hold out';
}

type DailyBandProps = {
  challenge: DailyChallenge;
  store: EngineStore;
  hudScale: number;
  /** The ghost of the day's best walks this try: the band says what it is. */
  // eslint-disable-next-line react/require-default-props -- no ghost by default
  ghost?: boolean;
};

/**
 * The daily's goal over the arena, in the dojo band's place: the
 * objective, the clock, the progress, the bombs left and the score.
 */
export function DailyBand({
  challenge, store, hudScale, ghost = false,
}: DailyBandProps) {
  const viewport = useViewportSize();
  const zoom = hudZoom(hudScale, viewport.width, viewport.height);
  const view = useEngineSelector(store, selectDailyBand);
  const rule = getArenaModifier(challenge.modifier);
  const clock = formatChallengeClock((view?.secondsLeft ?? 0) * 1000);
  const progress = dailyProgressText(challenge, view?.done ?? 0);
  const score = formatDailyScore(view?.score ?? 0);
  const bombs = view?.bombsLeft ?? null;

  return (
    <DojoBandRoot hudZoom={zoom}>
      <DojoBand aria-label="daily challenge">
        <DojoBandHeader>
          <strong>{`Daily · ${formatDailyDate(challenge.dateKey)}`}</strong>
          <span>{`${dailyObjectiveTitle(challenge.setup.objective.kind)} · ${challenge.arena.name} · ${rule.name}`}</span>
        </DojoBandHeader>
        {/* Progress only: a clock read aloud every second would drown the match. */}
        <p className="visually-hidden" aria-live="polite">{progress}</p>
        <DojoGoalText>{describeDailyObjective(challenge.setup)}</DojoGoalText>
        <DojoControlRow aria-label="challenge status">
          <li>{`Time ${clock}`}</li>
          <li>{progress}</li>
          {bombs !== null && <li>{`Bombs ${bombs}`}</li>}
          <li>{`Score ${score}`}</li>
          {ghost && <li>Ghost: today&apos;s best</li>}
        </DojoControlRow>
        <DojoGoalLine aria-hidden="true">
          {[clock, progress, bombs !== null ? `${bombs} bombs` : '', `${score} pts`, ghost ? 'ghost' : '']
            .filter(Boolean)
            .join(' · ')}
        </DojoGoalLine>
      </DojoBand>
    </DojoBandRoot>
  );
}
