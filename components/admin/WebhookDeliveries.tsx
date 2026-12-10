"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { RotateCw } from "@/lib/icons"
import { Button } from "@/components/ui/button"
import type { ErrorRow as ErrorRowView } from "@/components/ui/error-row"
import { SkeletonRows } from "@/components/ui/skeletonRows"
import { NeutralChip, StateWord } from "@/components/admin/connectParts"
import type { toast as appToast } from "@/hooks/use-toast"
import { apiErrorMessage } from "@/lib/utils/apiError"
import { saidHere } from "@/lib/http/saidHere"
import { shortDateTime } from "@/lib/utils/date/shortDate"
import { maskSecrets } from "@/components/admin/webhookSecrets"
import {
  canSendAgain,
  deliveryLine,
  listDeliveries,
  replayDelivery,
  replayFailedDeliveries,
  type DeliveriesHttp,
  type WebhookDelivery,
} from "@/components/admin/webhookDeliveries"

type Lists = { waiting: WebhookDelivery[]; failed: WebhookDelivery[]; more: { pending?: string; dead?: string } }
type ListState = "pending" | "dead"

/**
 * Now, read again every `everyMs` while `on`: hooks/useNow's clock, kept here.
 * Importing the house hook put this lazy chunk in a group with the call
 * modules that share it, and Turbopack cut that group again on every route
 * (+25 KB gz whole, 9 Dec 2026); lazy chunks import no shared core.
 */
function useNow(on: boolean, everyMs: number): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!on) return
    setNow(Date.now())
    const t = window.setInterval(() => setNow(Date.now()), everyMs)
    return () => window.clearInterval(t)
  }, [on, everyMs])
  return now
}

/** The refusals but one. */
const without = (r: Record<string, string>, key: string) => Object.fromEntries(Object.entries(r).filter(([k]) => k !== key))

/**
 * An outgoing webhook's deliveries that need a look (Admin › Webhooks, under
 * its row): those waiting, to be tried again or for the resume, and those
 * that failed every try, each with Send again. One that arrived is in Recent
 * deliveries below, with each try's request and answer. A delivery sent again
 * keeps its event id, so the far end can tell a resend from a new event.
 *
 * Each Send again goes once: a second press while the first is on its way
 * does nothing (a ref as well as the Button's busy, which a double tap in one
 * task beats before the render), since a resend that has already arrived
 * would arrive again. One that went is offered no Send again until the lists
 * are read again, and still none if that read fails (it says so under the
 * rows, with Try again); a row's Send again waits while Send all failed again
 * is on its way, and the other way round. The server sends only a failed one
 * again, so a second Send again from anywhere is refused (409). A refusal (an
 * admin no longer one, one sent again already) is said on its row or under
 * the heading, in the server's words, and nothing about the list changes.
 *
 * Waiting and failed are two groups under the one heading, each with its own
 * More under it, so a page lands where it was asked for. A More pressed twice
 * reads its page once. The list reads again when its webhook is paused or
 * resumed, and "next in 40 s" counts down while a try is ahead. The server
 * hides what looks like a credential in each error (business/Hooks
 * MaskSecrets); maskSecrets is a second layer, the signing secret too.
 *
 * A chunk of its own, fetched when an outgoing row first opens (WebhooksCard's
 * lazyPart), which reaches no shared core: the card hands it its client, its
 * toast and its error row (app/adminFirstLoad.test.ts).
 */
export interface WebhookDeliveriesProps {
  webhookId: string
  paused: boolean
  /** The webhook's signing secret, if it has one: hidden should an error carry it. */
  secret?: string
  /** The card's client (lib/axiosInstance), which every read and Send again goes through. */
  http: DeliveriesHttp
  /** The card's toast, which says a Send again went. */
  toast: typeof appToast
  /**
   * The card's error row (components/ui/error-row), drawn when a list can't be
   * read: it says the failure in place, which keeps the read's toast quiet
   * (lib/http/loadFailure), and that module reaches the shared core.
   */
  ErrorRow: typeof ErrorRowView
}

export function WebhookDeliveries({ webhookId, paused, secret, http, toast, ErrorRow }: WebhookDeliveriesProps) {
  const [lists, setLists] = useState<Lists>({ waiting: [], failed: [], more: {} })
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  // Why the last More couldn't be read, and which list it was.
  const [moreError, setMoreError] = useState<{ state: ListState; why: string } | null>(null)
  const [loadingMore, setLoadingMore] = useState<Partial<Record<ListState, boolean>>>({})
  const moreInFlight = useRef(new Set<ListState>())
  const [sending, setSending] = useState<Record<number, boolean>>({})
  const [sendingAll, setSendingAll] = useState(false)
  // Those sent again since the lists were read: no Send again until a read shows where they are.
  const [sent, setSent] = useState<ReadonlySet<number>>(() => new Set())
  // Why a Send again was refused, by delivery id ("all" for Send all failed again).
  const [refused, setRefused] = useState<Record<string, string>>({})
  const inFlight = useRef(new Set<number | "all">())

  const load = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    setMoreError(null)
    try {
      const [p, d] = await Promise.all([listDeliveries(http, webhookId, "pending"), listDeliveries(http, webhookId, "dead")])
      setLists({ waiting: p.items, failed: d.items, more: { pending: p.next_cursor, dead: d.next_cursor } })
      setSent(new Set())
    } catch (e) {
      setLoadError(apiErrorMessage(e, "Try again in a moment."))
    } finally {
      setLoading(false)
    }
  }, [http, webhookId])

  // Read again when the webhook is paused or resumed: its waiting rows wait for
  // the resume, or go at once.
  useEffect(() => {
    void load()
  }, [load, paused])

  // "next in 40 s" counts down while a try is ahead of a webhook that isn't paused.
  const ticking = !paused && lists.waiting.some((d) => d.attempts > 0 && Date.parse(d.next_at) > Date.now())
  const now = useNow(ticking, 5000)

  const loadMore = async (state: ListState) => {
    const cursor = lists.more[state]
    if (!cursor || moreInFlight.current.has(state)) return
    moreInFlight.current.add(state)
    setLoadingMore((m) => ({ ...m, [state]: true }))
    setMoreError(null)
    try {
      const page = await listDeliveries(http, webhookId, state, cursor)
      setLists((l) => {
        // A page read twice (a stale cursor) lists nothing twice.
        const listed = new Set([...l.waiting, ...l.failed].map((d) => d.id))
        const fresh = page.items.filter((d) => !listed.has(d.id))
        return {
          waiting: state === "pending" ? [...l.waiting, ...fresh] : l.waiting,
          failed: state === "dead" ? [...l.failed, ...fresh] : l.failed,
          more: { ...l.more, [state]: page.next_cursor },
        }
      })
    } catch (e) {
      setMoreError({ state, why: apiErrorMessage(e, "Try again in a moment.") })
    } finally {
      moreInFlight.current.delete(state)
      setLoadingMore((m) => ({ ...m, [state]: false }))
    }
  }

  const sendAgain = async (d: WebhookDelivery) => {
    if (inFlight.current.has(d.id) || inFlight.current.has("all") || sent.has(d.id)) return
    inFlight.current.add(d.id)
    setSending((s) => ({ ...s, [d.id]: true }))
    setRefused((r) => without(r, String(d.id)))
    try {
      await replayDelivery(http, webhookId, d.id)
      setSent((s) => new Set(s).add(d.id))
      toast({
        title: "Sending it again",
        description: paused ? "It goes when you resume the webhook." : "With the same event id, so the far end can tell it's a resend.",
        tone: "success",
      })
      await load()
    } catch (e) {
      // Claimed here, before anything awaits or renders: the shared toast's
      // task may run first (lib/http/writeFailure), and a claim inside the
      // state updater came too late, so the refusal was said twice.
      const why = saidHere(e, "Couldn't send it again. Try again in a moment.")
      setRefused((r) => ({ ...r, [String(d.id)]: why }))
    } finally {
      inFlight.current.delete(d.id)
      setSending((s) => ({ ...s, [d.id]: false }))
    }
  }

  // After an outage, every failed one again in one go: each keeps its event id.
  const sendAllAgain = async () => {
    if (inFlight.current.size > 0) return
    inFlight.current.add("all")
    setSendingAll(true)
    setRefused((r) => without(r, "all"))
    const listed = lists.failed.map((d) => d.id)
    try {
      const count = await replayFailedDeliveries(http, webhookId)
      setSent((s) => new Set([...s, ...listed]))
      toast({
        title: count === 1 ? "Sending 1 delivery again" : `Sending ${count} deliveries again`,
        description: paused ? "They go when you resume the webhook." : "Each with its own event id, so the far end can tell a resend.",
        tone: "success",
      })
      await load()
    } catch (e) {
      const why = saidHere(e, "Couldn't send them again. Try again in a moment.")
      setRefused((r) => ({ ...r, all: why }))
    } finally {
      inFlight.current.delete("all")
      setSendingAll(false)
    }
  }

  const rows = [...lists.waiting, ...lists.failed]

  // One row: its kind and state, the time and its action at the right (a slot
  // every row keeps from md up, so the times line up), and its last error on
  // a line of its own under them, two lines at most, read in full by a finger
  // as well as a pointer (the title holds the rest).
  const deliveryRow = (d: WebhookDelivery) => {
    const resent = sent.has(d.id)
    const line = resent ? { tone: "neutral" as const, word: "Sent again" } : deliveryLine(d, now, paused)
    const why = refused[String(d.id)]
    // An error can carry the address it was sent to, a token in its query among it.
    const lastError = d.last_error ? maskSecrets(d.last_error, [secret]).text : ""
    return (
      <li key={d.id} data-delivery-state={d.state} className="rounded-md px-1.5 py-1.5 text-xs">
        <div className="flex min-h-8 flex-wrap items-center gap-x-2 gap-y-1">
          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <NeutralChip className="font-mono">{d.event_type}</NeutralChip>
            <StateWord tone={line.tone}>{line.word}</StateWord>
          </span>
          <span className="ml-auto flex shrink-0 items-center gap-2">
            <span className="tabular-nums text-muted-foreground" data-delivery-time="">
              {shortDateTime(new Date(d.created_at))}
            </span>
            <span data-delivery-action="" className="max-md:contents md:flex md:w-28 md:shrink-0 md:justify-end">
              {canSendAgain(d) && !resent && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="max-md:h-11"
                  busy={sending[d.id]}
                  disabled={sendingAll}
                  aria-label={`Send the ${d.event_type} delivery again`}
                  onClick={() => void sendAgain(d)}
                >
                  <RotateCw aria-hidden="true" />
                  Send again
                </Button>
              )}
            </span>
          </span>
          {lastError && (
            <span data-delivery-error="" className="order-last basis-full text-muted-foreground line-clamp-2 [overflow-wrap:anywhere]" title={lastError}>
              {d.last_status ? `${d.last_status} · ` : ""}
              {lastError}
            </span>
          )}
        </div>
        {why && (
          <p role="alert" data-delivery-refused={d.id} className="mt-1 text-danger-ink">
            {why}
          </p>
        )}
      </li>
    )
  }

  // A group's rows, then what is wrong with its next page, then its More: a
  // page lands right under the press.
  const group = (state: ListState, name: string, items: WebhookDelivery[]) => {
    if (items.length === 0) return null
    const id = `wh-${state}-${webhookId}`
    return (
      <div data-delivery-group={state} className="mt-1">
        <h5 id={id} className="px-1.5 pt-1 text-2xs font-medium text-muted-foreground">
          {name}
        </h5>
        <ul className="space-y-0.5" aria-labelledby={id}>
          {items.map(deliveryRow)}
        </ul>
        {moreError?.state === state && (
          <ErrorRow
            className="mt-2"
            subject={state === "pending" ? "more waiting deliveries" : "more failed deliveries"}
            detail={moreError.why}
            onRetry={() => void loadMore(state)}
          />
        )}
        {lists.more[state] && (
          <Button type="button" variant="ghost" size="sm" className="mt-1 text-xs max-md:h-11" busy={loadingMore[state]} onClick={() => void loadMore(state)}>
            {state === "pending" ? "More waiting" : "More failed"}
          </Button>
        )}
      </div>
    )
  }

  return (
    <section data-webhook-deliveries="" aria-labelledby={`wh-waiting-${webhookId}`}>
      <div className="mb-2 flex min-h-8 flex-wrap items-center justify-between gap-2">
        <h4 id={`wh-waiting-${webhookId}`} className="text-xs font-medium text-muted-foreground">
          Waiting and failed
        </h4>
        {(lists.failed.length > 1 || lists.more.dead) && (
          <Button type="button" variant="ghost" size="sm" className="h-8 text-xs" busy={sendingAll} onClick={() => void sendAllAgain()}>
            <RotateCw aria-hidden="true" />
            Send all failed again
          </Button>
        )}
      </div>
      {refused.all && (
        <p role="alert" data-delivery-refused="all" className="mb-2 text-xs text-danger-ink">
          {refused.all}
        </p>
      )}
      {loading && rows.length === 0 ? (
        <div role="status" aria-label="Loading waiting and failed deliveries">
          <SkeletonRows rows={2} avatar={false} lines={1} />
        </div>
      ) : loadError && rows.length === 0 ? (
        <ErrorRow subject="the waiting and failed deliveries" detail={loadError} onRetry={() => void load()} retrying={loading} />
      ) : rows.length === 0 ? (
        <p data-deliveries-empty="" className="text-xs text-muted-foreground">
          Nothing is waiting or failed.
        </p>
      ) : (
        <>
          {group("pending", "Waiting", lists.waiting)}
          {group("dead", "Failed", lists.failed)}
          {/* A read again that failed (after a Send again, a pause): the rows
              stay as last read, and say so. */}
          {loadError && (
            <ErrorRow className="mt-2" subject="the waiting and failed deliveries again" detail={loadError} onRetry={() => void load()} retrying={loading} />
          )}
        </>
      )}
    </section>
  )
}
