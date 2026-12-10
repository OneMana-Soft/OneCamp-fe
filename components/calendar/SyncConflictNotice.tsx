"use client"

/**
 * Your change, kept (gcal-8 H3w): a change of yours that Google or Outlook
 * replaced, said in place on its event's card and listed from the Calendars
 * panel (one provider's at a time), each with Keep mine (yours back, through
 * the ordinary event edit) and Dismiss (theirs stays; resolved, nothing
 * deleted). A chunk of its own, loaded only once there is a conflict to show.
 */

import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { SaysLoadFailure } from "@/lib/http/loadFailure"
import { cn } from "@/lib/utils/helpers/cn"
import { apiErrorMessage, apiErrorStatus } from "@/lib/utils/apiError"
import { isAppOffline, subscribeConnectivity } from "@/lib/connectivity"
import { SYNC, type SyncProvider } from "@/lib/calendar/syncProviders"
import { conflictHead, conflictWas, dismissConflict, keepMine, listConflicts, useSyncConflicts, type SyncConflict } from "@/lib/calendar/syncConflicts"
import type { CalendarEventInterface } from "@/types/calendar"

/** How long "That's already been sorted." stays before the conflicts are read again (and it goes). */
export const SORTED_MS = 1500

type Act = "kept" | "dismissed"
export type Settled = (conflict: SyncConflict, how: Act | "sorted") => void
type Said = { text: string; sorted?: boolean; retry?: Act }

const online = () => !isAppOffline()
const assumeOnline = () => true
const TAP = "pointer-coarse:h-11 pointer-coarse:px-4"

/**
 * One conflict: whose change won, what yours was (only what differs from the
 * event now, given it), and the two actions. It goes once settled; a 404
 * (already kept or dismissed elsewhere) says so, then settles as "sorted".
 */
export function SyncConflictNotice({ conflict, event, onSettled, className }: { conflict: SyncConflict; event?: CalendarEventInterface; onSettled: Settled; className?: string }) {
  const on = useSyncExternalStore(subscribeConnectivity, online, assumeOnline)
  const [acting, setActing] = useState<Act | null>(null)
  const [said, setSaid] = useState<Said | null>(null)
  const [gone, setGone] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  const act = async (how: Act) => {
    setActing(how)
    setSaid(null)
    try {
      await (how === "kept" ? keepMine : dismissConflict)(conflict.id)
      setGone(true)
      onSettled(conflict, how)
    } catch (err) {
      const status = apiErrorStatus(err)
      if (status === 404) {
        setSaid({ text: "That's already been sorted.", sorted: true })
        timer.current = setTimeout(() => onSettled(conflict, "sorted"), SORTED_MS)
      } else {
        const fallback = how === "kept" ? "Couldn't put yours back. Try again." : "Couldn't dismiss it. Try again."
        // A refusal says the server's own why; a server or network failure may be tried again.
        setSaid(status >= 400 && status < 500 ? { text: apiErrorMessage(err, fallback) } : { text: apiErrorMessage(err, fallback), retry: how })
      }
    } finally {
      setActing(null)
    }
  }

  if (gone) return null
  const head = conflictHead(conflict.provider)
  const button = (how: Act, label: string, primary: boolean) => (
    <Button size="sm" variant={primary ? "default" : "ghost"} busy={acting === how} disabled={!on || (!!acting && acting !== how)} onClick={() => void act(how)} className={TAP}>
      {said?.retry === how ? "Try again" : label}
    </Button>
  )
  return (
    <section aria-label={head} data-sync-conflict={conflict.id} className={cn("grid gap-1 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2.5", className)}>
      <p className="text-ui-sm font-medium text-warning-ink">{head}</p>
      <p className="break-words text-meta text-ink-2">{conflictWas(conflict, event)}</p>
      {said ? (
        <p role={said.sorted ? "status" : "alert"} className={cn("text-meta", said.sorted ? "text-ink-2" : "text-danger-ink")}>
          {said.text}
        </p>
      ) : null}
      {!on ? (
        <p role="status" className="text-meta text-ink-3">
          You&apos;re offline.
        </p>
      ) : null}
      {said?.sorted ? null : (
        <div className="-ml-1 flex flex-wrap gap-2 pt-1" data-touch-group="">
          {button("kept", "Keep mine", true)}
          {button("dismissed", "Dismiss", false)}
        </div>
      )}
    </section>
  )
}

/**
 * The changes of yours one provider replaced, from the Calendars panel's
 * count: each the same notice (without the event, so yours is said whole),
 * paged by the server's next. A dialog, a sheet on a phone.
 */
export function SyncConflictList({ provider, onClose, onSettled }: { provider: SyncProvider; onClose: () => void; onSettled?: Settled }) {
  const first = useSyncConflicts(true)
  const [more, setMore] = useState<SyncConflict[]>([])
  const [cursor, setCursor] = useState<string | undefined>()
  const [paged, setPaged] = useState(false)
  const [done, setDone] = useState<string[]>([])
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const next = paged ? cursor : first.next
  const ids = new Set(first.conflicts.map((c) => c.id))
  const rows = [...first.byProvider(provider), ...more.filter((c) => c.provider === provider && !ids.has(c.id))].filter((c) => !done.includes(c.id))
  const name = SYNC[provider].name

  const showMore = async () => {
    if (!next || loading) return
    setLoading(true)
    setFailed(false)
    try {
      const page = await listConflicts(next)
      setMore((m) => [...m, ...page.conflicts])
      setCursor(page.next)
      setPaged(true)
    } catch {
      setFailed(true)
    } finally {
      setLoading(false)
    }
  }
  const settled: Settled = (c, how) => {
    setDone((d) => [...d, c.id])
    void first.refresh()
    onSettled?.(c, how)
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      {/* The overlay layout (app/overlay.css) by its marks, not OverlayBody: this chunk
          never brings components/ui/overlay, which no caller of it holds. The dialog holds
          the body, the one scroller, as markOverlayColumn would mark it (the body is its child). */}
      <DialogContent className="sm:max-w-md" data-sync-conflicts={provider} data-overlay-holds-body="">
        <DialogHeader>
          <DialogTitle>Changes {name} replaced</DialogTitle>
          <DialogDescription>Keep mine puts yours back, in OneCamp and in {name}. Dismiss leaves {name}&apos;s.</DialogDescription>
        </DialogHeader>
        <div data-overlay-body="" className="-mx-1 grid min-h-0 gap-2 p-1">
          {rows.map((c) => (
            <SyncConflictNotice key={c.id} conflict={c} onSettled={settled} />
          ))}
          {!rows.length && !next ? <p className="py-2 text-meta text-ink-3">Nothing left to sort out.</p> : null}
          {failed ? (
            <p role="alert" className="text-meta text-danger-ink">
              Couldn&apos;t load more. Try again.
              <SaysLoadFailure />
            </p>
          ) : null}
          {next ? (
            <Button size="sm" variant="ghost" onClick={() => void showMore()} busy={loading} className={cn("justify-self-start", TAP)}>
              Show more
            </Button>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  )
}
