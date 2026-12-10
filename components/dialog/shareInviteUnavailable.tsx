"use client"

/**
 * The Invite row (components/dialog/shareInviteRow, a part of its own) whose
 * code couldn't come, said in the share box with a way to try again. It is no
 * read: the chunk's failure raises no toast (lib/lazy/lazyPiece's codeOrSaid
 * only warns), so these words are the one saying, and they take back no read's
 * toast (no SaysLoadFailure: a read that failed beside it, the doc's or the
 * dialog's own, still says itself). It imports nothing, so the share dialogs'
 * chunks carry only these lines.
 */
export function ShareInviteUnavailable({ retry }: { retry: () => void }) {
  return (
    <p className="px-2 pb-1.5 text-meta text-ink-3" data-share-invite-unavailable="">
      Couldn&apos;t load the invite. Check your connection, then{" "}
      <button type="button" data-touch-target="" onClick={retry} className="rounded-xs text-ink underline decoration-ink-3 underline-offset-2 hover:decoration-ink">
        try again
      </button>
    </p>
  )
}
