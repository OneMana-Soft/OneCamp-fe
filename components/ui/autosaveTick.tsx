"use client"

import { SavedTick, type SaveStatus } from "@/components/ui/saveStatus"
import { cn } from "@/lib/utils/helpers/cn"

/**
 * A field saved as it is typed (hooks/useAutosave): a row's SavedTick, which
 * says "Saved" and holds the live region, and also "Saving…" while a save
 * lasts past half a second, and "Not saved" with a Retry that sends it again.
 * A module of its own, apart from saveStatus: SavedTick is drawn in about a
 * hundred chunks, and only the task's title and description need these words.
 */
export function AutosaveTick({ status, className, onRetry }: { status?: SaveStatus; className?: string; onRetry: () => void }) {
  const state = status?.state ?? "idle"
  return (
    <>
      <SavedTick status={status} className={className} />
      {state === "saving" && (
        <span data-saving="" aria-hidden="true" className={cn("text-2xs font-medium text-ink-3 [animation:saved-tick-in_220ms_var(--ease-out)_500ms_both]", className)}>
          Saving…
        </span>
      )}
      {state === "error" && (
        <span data-not-saved="" className={cn("inline-flex items-center gap-1 text-2xs font-medium text-danger-ink", className)}>
          Not saved ·
          <button type="button" data-touch-target="" onClick={onRetry} className="rounded-sm underline underline-offset-2 hover:text-foreground">
            Retry
          </button>
        </span>
      )}
    </>
  )
}
