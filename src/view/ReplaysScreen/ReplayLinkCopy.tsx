import React, {
  useCallback, useEffect, useRef, useState,
} from 'react';
import { Button } from '@mui/material';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import { PackedReplay } from '../../network/replay';
import { REPLAY_TOO_LONG_MESSAGE, createReplayLink } from '../../network/replayLink';
import { ReplayLinkNote } from './ReplaysScreen.styles';

// "Copy link" for a replay (replayLink.ts): from the Replays list and from
// the result screen. The status line under it says what happened: copied,
// too long to share, or, when the browser keeps the clipboard shut, the
// link itself to copy by hand.

export type ReplayLinkCopyState =
  | { kind: 'idle' }
  | { kind: 'working' }
  | { kind: 'copied' }
  | { kind: 'too-long' }
  | { kind: 'unshareable' }
  | { kind: 'blocked'; url: string };

/** How long "Link copied" stays up. */
const COPIED_MS = 4000;

export function useReplayLinkCopy() {
  const [state, setState] = useState<ReplayLinkCopyState>({ kind: 'idle' });
  const mounted = useRef(true);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      window.clearTimeout(timer.current);
    };
  }, []);

  const copy = useCallback(async (replay: PackedReplay) => {
    window.clearTimeout(timer.current);
    setState({ kind: 'working' });
    let next: ReplayLinkCopyState;
    try {
      const link = await createReplayLink(replay);
      if (!link.ok) {
        next = { kind: link.problem };
      } else {
        try {
          await navigator.clipboard.writeText(link.url);
          next = { kind: 'copied' };
        } catch {
          // No clipboard (an insecure page, or permission refused).
          next = { kind: 'blocked', url: link.url };
        }
      }
    } catch {
      next = { kind: 'unshareable' };
    }
    if (!mounted.current) return;
    setState(next);
    if (next.kind === 'copied') {
      timer.current = window.setTimeout(() => setState({ kind: 'idle' }), COPIED_MS);
    }
  }, []);

  return { state, copy };
}

function statusText(state: ReplayLinkCopyState): string {
  switch (state.kind) {
    case 'working': return 'Making the link…';
    case 'copied': return 'Link copied. Anyone who opens it watches this match.';
    case 'too-long': return REPLAY_TOO_LONG_MESSAGE;
    case 'unshareable': return 'This match cannot be shared as a link.';
    case 'blocked': return 'The browser kept the clipboard closed. Copy the link from here:';
    default: return '';
  }
}

/** What the last "Copy link" did; a live region, so it is read out. */
export function ReplayLinkStatus({ state }: { state: ReplayLinkCopyState }) {
  return (
    <ReplayLinkNote role="status">
      {statusText(state)}
      {state.kind === 'blocked' && (
        <input
          readOnly
          value={state.url}
          aria-label="replay link"
          onFocus={(event) => event.currentTarget.select()}
        />
      )}
    </ReplayLinkNote>
  );
}

type CopyReplayLinkButtonProps = {
  replay: PackedReplay;
  label: string;
  // eslint-disable-next-line react/require-default-props -- the label reads well on its own
  ariaLabel?: string;
};

/**
 * "Copy link" and, on a line of its own after it, what it did. Mounted per
 * replay, so a new match starts with no old message.
 */
export function CopyReplayLinkButton({ replay, label, ariaLabel }: CopyReplayLinkButtonProps) {
  const { state, copy } = useReplayLinkCopy();
  return (
    <>
      <Button
        variant="outlined"
        startIcon={<ContentCopyIcon />}
        onClick={() => { copy(replay); }}
        aria-label={ariaLabel}
      >
        {label}
      </Button>
      <ReplayLinkStatus state={state} />
    </>
  );
}
