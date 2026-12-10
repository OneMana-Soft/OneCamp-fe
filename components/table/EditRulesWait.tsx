"use client"

/**
 * The edit rules' room in a table's Share dialog while their read can't show
 * them yet: their heading over a calm block while it comes, what kept them
 * with Try again when it failed, or that the app is offline. EditRules draws
 * it in the rules' own place, so nothing moves as they arrive. A failure is
 * said here, once: the failed read raises no toast besides (SaysLoadFailure).
 */

import { ShareHeading } from "@/components/dialog/shareParts"
import { Button } from "@/components/ui/button"
import { SaysLoadFailure } from "@/lib/http/loadFailure"

export function EditRulesWait({ failed = false, offline = false, retry }: { failed?: boolean; offline?: boolean; retry?: () => void }) {
  return (
    <section className="mb-4 space-y-2" data-edit-rules={failed ? "error" : offline ? "offline" : "loading"} aria-busy={!failed && !offline ? true : undefined}>
      <ShareHeading>Rows and columns</ShareHeading>
      {failed ? (
        <div className="flex items-center gap-3 rounded-xl bg-sunken p-3">
          <span className="min-w-0 flex-1 text-ui-sm text-ink-2">Couldn&apos;t load the edit rules.<SaysLoadFailure /></span>
          <Button variant="secondary" size="sm" onClick={retry}>
            Try again
          </Button>
        </div>
      ) : offline ? (
        <p className="rounded-xl bg-sunken p-3 text-ui-sm text-ink-2">You&apos;re offline. The edit rules show once you&apos;re back.</p>
      ) : (
        <div className="h-[68px] animate-pulse rounded-xl bg-sunken" />
      )}
    </section>
  )
}
