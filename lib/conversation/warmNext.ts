"use client"

/**
 * The conversations you may open next, read before you do (fluid-03), so a switch draws its rows at once: on the
 * pointer's rest on a link to one, its press or focus, and at idle the likeliest few of your sidebar's. What is read
 * is the open's own first reads (opensWith), with your session and the read-ahead header, held outside SWR's cache
 * (lib/http/readAhead holdAhead) until the open's reads of those very addresses take it; a refusal is never held.
 * Let go once it may be stale: its conversation's live message, a write of yours naming it, the connection back (what
 * was said while it was down reached no one), the tab hidden, sign-out, leaving the conversations, WARM_MS at most.
 * None on a data saver or a slow link.
 */

import type { useRouter } from "next/navigation"
import type { warmDeps } from "@/lib/conversation/warmNextAtIdle"
import type { RootState } from "@/store/store"

/**
 * The first load's code it uses (the client, the held reads, the cache, sign-out, the endpoints, two checks), handed in
 * by warmNextAtIdle: this module is a lazy chunk, and a lazy chunk that imports shared modules re-cuts every route's
 * chunks (Turbopack, MAIN's size ruling 7 Dec 2026). Types only are imported here.
 */
type Deps = typeof warmDeps
let dep: Deps | undefined

/**
 * Sent with every read ahead (READAHEAD-BE-1): the server skips the one write a read makes, a DM's or group's
 * "seen" mark on its latest page, so those are read ahead only while it is sent. null: only reads that write nothing.
 */
export const READ_AHEAD: Readonly<Record<string, string>> | null = { "X-Read-Ahead": "1" }

export const WARM_MS = 60_000
/** A read on the pointer's notice: a click follows within moments, or never. */
export const HOVER_MS = 3_000
/** The pointer's rest first: one crossing the sidebar reads nothing. */
export const REST_MS = 50
export const WARM_MOST = 5
export const LEAVE_MS = 5_000
/** Raised by the realtime layer for each message (hooks/useMqttMessageHandler), the raw message its detail. */
export const LIVE_EVENT = "onecamp:live"
/**
 * Raised by the realtime layer each time a connection's subscriptions are answered (components/mqtt/RealtimeEngine
 * onSubscribed): what was said before then reached no one, and the open conversations read it (useLiveAgain); a
 * conversation read ahead is not open, so what it holds goes.
 */
export const RESUBSCRIBED_EVENT = "onecamp:resubscribed"

const FULL = { kind: "full" } as never
const PATH = /^\/app\/(channel|chat)\/(?:(group)\/)?([\w-]+)$/

export function slowLink(): boolean {
  const c = (navigator as { connection?: { saveData?: boolean; effectiveType?: string } }).connection
  return !!c && (!!c.saveData || /2g/.test(c.effectiveType ?? ""))
}

/** What opening path reads first that may be read ahead: its own read and latest page (a DM's or group's page only with the header). */
export function opensWith(path: string, header = READ_AHEAD): string[] {
  const m = PATH.exec(path)
  if (!m) return []
  const [, place, group, id] = m
  const E = dep!.E
  if (place === "channel") return [`${E.ChannelBasicInfo}/${id}`, `${E.GetChannelLatestPost}/${id}`]
  const reads = group ? [`${E.GetDmGroupParticipants}/${id}`, `${E.GetGroupChatLatestMessage}/${id}`] : [`${E.SelfProfile}/${id}`, `${E.GetChatLatestMessage}/${id}`]
  return header ? reads : reads.slice(0, 1)
}

const warm = new Map<string, () => void>()
const dropAll = () => warm.forEach((drop) => drop())
// Those a text (a live change) names: their ids appear in it.
const dropNamed = (text: string) => warm.forEach((drop, path) => text.includes(path.slice(path.lastIndexOf("/") + 1)) && drop())
const bodyText = (data: unknown): string | null => {
  if (data == null || typeof data === "string") return data ?? ""
  try {
    return data instanceof FormData || data instanceof Blob ? null : JSON.stringify(data)
  } catch {
    return null
  }
}

/** Takes the first load's code, once, and from then lets go of what may be stale. */
export function installWarmNext(deps: Deps) {
  if (dep) return
  dep = deps
  dep.onSessionEnd(dropAll)
  window.addEventListener(LIVE_EVENT, (e) => dropNamed(String((e as CustomEvent).detail ?? "")))
  window.addEventListener(RESUBSCRIBED_EVENT, dropAll)
  document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && dropAll())
  // Watches writes (a body it can't read lets go of all); changes no request.
  dep.axios.interceptors?.request.use((config) => {
    const method = (config.method ?? "get").toLowerCase()
    if (warm.size && method !== "get" && method !== "head") dropWritten(bodyText(config.data), config.url ?? "")
    return config
  })
}

/**
 * A write lets go of what it may have changed: the conversations it names (all of them, when its body can't be read).
 * Never the one on screen (its address is the page's): its reads are taking what was read for them as it opens, and its
 * first write, the seen mark a channel sends on entering, would otherwise stop those reads, so the open asked again and
 * a read-ahead channel opened as slowly as a cold one (fluid-03, 7 Dec). A read of it made now would race that write
 * just the same. Its live changes still let it go, and what is left of it goes at idle.
 */
function dropWritten(body: string | null, url: string) {
  const shown = window.location.pathname
  warm.forEach((drop, path) => {
    if (path !== shown && (body == null || `${url} ${body}`.includes(path.slice(path.lastIndexOf("/") + 1)))) drop()
  })
}

/** Reads ahead what opening path asks first, unless cached or held; true when it asked. Let go after life at most. */
export function warmConversation(path: string, life = WARM_MS): boolean {
  if (warm.has(path) || slowLink()) return false
  const keys = opensWith(path).filter((key) => dep!.cachedData(key) === undefined)
  if (!keys.length) return false
  const drops = keys.map((key) => dep!.holdAhead(key, { headers: READ_AHEAD ?? undefined, life }))
  const timer = setTimeout(() => drop(), life)
  const drop = () => {
    if (warm.get(path) !== drop) return
    warm.delete(path)
    clearTimeout(timer)
    drops.forEach((d) => d())
  }
  warm.set(path, drop)
  return true
}

type Sidebar = RootState["users"]["userSidebar"]

/** Your sidebar's conversations you may read (no channel left or archived, no outside-only DM): unread, then latest, then its order. Pure. */
export function likelyNext(s: Sidebar, self: string): { path: string; unread: boolean; at: string }[] {
  const all: { path: string; unread: boolean; at: string }[] = []
  for (const c of s.userChannels ?? []) {
    if (!c || c.ch_is_member === false || !dep!.isZeroEpoch(c.ch_deleted_at ?? "")) continue
    all.push({ path: `/app/channel/${c.ch_uuid}`, unread: !!(c.unread_post_count || c.unread_mention_count), at: c.ch_posts?.[0]?.post_created_at ?? "" })
  }
  for (const d of s.userChats ?? []) {
    const others = d?.dm_participants?.filter((p) => p && p.user_uuid !== self) ?? []
    if (!others.length || (others.length === 1 && dep!.isExternalUser(others[0]))) continue
    const path = others.length > 1 ? `/app/chat/group/${d.dm_grouping_id}` : `/app/chat/${others[0].user_uuid}`
    all.push({ path, unread: !!d.dm_unread, at: d.dm_chats?.[0]?.chat_created_at ?? "" })
  }
  return all.sort((a, b) => Number(b.unread) - Number(a.unread) || (b.at > a.at ? 1 : b.at < a.at ? -1 : 0))
}

let leaving: ReturnType<typeof setTimeout> | undefined
const pathAt = (target: EventTarget | null): string => {
  const href = target instanceof Element ? target.closest("a[href]")?.getAttribute("href") : null
  return href && PATH.test(href) ? href : ""
}

/**
 * While the conversation kind/id (its address: open) is open: on the pointer's notice, that conversation; at idle (idle: a computer), the
 * likeliest others with their pages' code, WARM_MOST held at most, once the connection is live (its first subscriptions,
 * answered later, would let them go). Only your sidebar's readable ones. self: your id.
 * Returns its stop. lib/conversation/warmNextAtIdle's useWarmNext starts it: this module's code loads after the first open.
 */
export function startWarmNext(
  deps: Deps,
  store: { getState(): RootState },
  router: Pick<ReturnType<typeof useRouter>, "prefetch"> | null,
  kind: "channel" | "dm" | "group",
  id: string,
  self: string,
  idle: boolean,
): () => void {
  installWarmNext(deps)
  const open = `/app/${kind === "channel" ? "channel" : kind === "dm" ? "chat" : "chat/group"}/${id}`
  clearTimeout(leaving)
  let rest: ReturnType<typeof setTimeout> | undefined
  const mine = (path: string) => !!path && likelyNext(store.getState().users.userSidebar, self).some((c) => c.path === path)
  const now = (e: Event) => void (mine(pathAt(e.target)) && warmConversation(pathAt(e.target), HOVER_MS))
  const over = (e: Event) => {
    clearTimeout(rest)
    const path = pathAt(e.target)
    if (mine(path)) rest = setTimeout(() => warmConversation(path, HOVER_MS), REST_MS)
  }
  const on = [["pointerover", over], ["pointerdown", now], ["focusin", now]] as const
  on.forEach(([type, f]) => document.addEventListener(type, f))
  const atIdle = () => {
    // The open one's reads took theirs by now: the rest goes, making room.
    warm.get(open)?.()
    for (const { path } of likelyNext(store.getState().users.userSidebar, self)) {
      if (warm.size >= WARM_MOST) break
      if (path !== open && warmConversation(path)) router?.prefetch(path, FULL)
    }
  }
  const idleId =
    idle && typeof requestIdleCallback === "function"
      ? requestIdleCallback(
          // Not live yet: on its subscriptions' answer, after what it lets go (installWarmNext's listener came first).
          () => (store.getState().messageResync?.catchUpNonce ? atIdle() : window.addEventListener(RESUBSCRIBED_EVENT, atIdle, { once: true })),
          { timeout: 2_000 },
        )
      : undefined
  return () => {
    if (idleId !== undefined) cancelIdleCallback(idleId)
    window.removeEventListener(RESUBSCRIBED_EVENT, atIdle)
    clearTimeout(rest)
    on.forEach(([type, f]) => document.removeEventListener(type, f))
    leaving = setTimeout(dropAll, LEAVE_MS)
  }
}
