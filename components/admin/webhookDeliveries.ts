import type { AxiosInstance } from "axios"
import type { StateTone } from "@/components/admin/connectParts"
import { webhookRoutes } from "@/components/admin/webhookRoutes"

/**
 * An outgoing webhook's deliveries, as Admin › Webhooks shows them (platform
 * P-API part 2, the server's business/Hooks). Each event a webhook is sent is
 * written down before it goes, and tried until it arrives: again after each
 * failure, waiting longer each time, up to 10 tries over about a day, after
 * which it has failed and an admin can send it again, one at a time or all at
 * once. A paused webhook's deliveries wait, and go when it is resumed.
 *
 * Who may: every route here is under /admin, which a workspace admin's
 * session reaches and nobody else's: a member, a guest and the demo's visitor
 * are refused, and an API or MCP token never reaches /admin at all
 * (router/testdata/route-access.tsv). The web asks the same at the page
 * (app/app/admin/layout.tsx), so a member never sees these actions; the
 * server refuses them anyway. A log's bodies come cut to what the reader may
 * read (business/Webhook/reach.go shownTo); maskSecrets (webhookSecrets.ts)
 * hides what looks like a credential in what is left.
 *
 * The feature's own module: its types and calls live here, its routes in
 * webhookRoutes.ts, not in services/endpoints. Its calls go through the
 * client the card hands down (DeliveriesHttp): the waiting and failed list is
 * a chunk of its own, and one that reached the shared core would re-cut every
 * route's chunks (app/adminFirstLoad.test.ts).
 */

export type DeliveryState = "pending" | "done" | "dead" | "cancelled"

export interface WebhookDelivery {
  id: number
  webhook_id: string
  event_id: string
  event_type: string
  state: DeliveryState
  attempts: number
  next_at: string
  last_status?: number
  last_error?: string
  last_ms?: number
  created_at: string
  finished_at?: string
}

/** The tries a delivery gets before it has failed (business/Hooks MaxTries). */
export const MAX_TRIES = 10

/** How many of each list one read brings. */
export const DELIVERY_PAGE = 10

export interface DeliveryLine {
  tone: StateTone
  word: string
}

/** A wait in a few words: "40 s", "3 min", "1 h". Pure. */
export function waitWords(ms: number): string {
  const s = Math.max(1, Math.round(ms / 1000))
  if (s < 60) return `${s} s`
  const m = Math.round(s / 60)
  if (m < 60) return `${m} min`
  return `${Math.round(m / 60)} h`
}

const tries = (n: number) => `${n} ${n === 1 ? "try" : "tries"}`

/**
 * What one delivery's row says, given the time it is read at and whether its
 * webhook is paused (a waiting delivery then waits for the resume). Pure.
 */
export function deliveryLine(d: WebhookDelivery, now: number = Date.now(), paused = false): DeliveryLine {
  switch (d.state) {
    case "done":
      return { tone: "success", word: d.attempts > 1 ? `Delivered on try ${d.attempts}` : "Delivered" }
    case "dead":
      return { tone: "danger", word: `Failed after ${tries(d.attempts)}` }
    case "cancelled":
      return { tone: "neutral", word: "Not sent" }
    default: {
      if (paused) return { tone: "neutral", word: d.attempts > 0 ? `Waiting while paused · ${tries(d.attempts)} failed` : "Waiting while paused" }
      if (d.attempts === 0) return { tone: "neutral", word: "Waiting to send" }
      const next = Date.parse(d.next_at)
      const when = Number.isFinite(next) && next > now ? ` · next in ${waitWords(next - now)}` : ""
      return { tone: "warning", word: `Retrying · try ${d.attempts} of ${MAX_TRIES} failed${when}` }
    }
  }
}

/** Whether an admin can send a delivery again from its row: one that failed every try. Pure. */
export const canSendAgain = (d: WebhookDelivery) => d.state === "dead"

/** The client the list's reads and writes go through: the card's (lib/axiosInstance), handed down. */
export type DeliveriesHttp = Pick<AxiosInstance, "get" | "post">

export interface DeliveryPage {
  items: WebhookDelivery[]
  next_cursor?: string
}

/** A page of a webhook's waiting (pending) or failed (dead) deliveries, newest first. */
export async function listDeliveries(http: DeliveriesHttp, webhookId: string, state: "pending" | "dead", cursor?: string): Promise<DeliveryPage> {
  const params = new URLSearchParams({ state, limit: String(DELIVERY_PAGE) })
  if (cursor) params.set("cursor", cursor)
  const res = await http.get<{ data?: DeliveryPage }>(`${webhookRoutes.deliveries(webhookId)}?${params}`)
  const page = res.data?.data
  return { items: Array.isArray(page?.items) ? page.items : [], next_cursor: page?.next_cursor || undefined }
}

/** Sends one delivery again from its first try, with the same body and event id. */
export const replayDelivery = (http: DeliveriesHttp, webhookId: string, deliveryId: number) => http.post<{ msg?: string }>(webhookRoutes.replay(webhookId, deliveryId))

/** Sends every failed delivery of a webhook again; answers how many go. */
export async function replayFailedDeliveries(http: DeliveriesHttp, webhookId: string): Promise<number> {
  const res = await http.post<{ data?: { count?: number } }>(webhookRoutes.replayFailed(webhookId))
  return res.data?.data?.count ?? 0
}
