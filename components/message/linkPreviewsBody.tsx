"use client"

// The cards of a message's links to other sites (chat P4, C26, Slack's
// unfurls), beside WorkLinkCards' cards for this workspace's own tasks, docs
// and projects: the lazy part of components/message/LinkPreviews, loaded with
// the first message that has a web link. It finds the links here
// (lib/links/externalLinks) and imports nothing the app's first load carries:
// the API client comes in as a prop (the app's own axios, with its session and
// its error toast), so this chunk never re-cuts the shared ones.
//
// Additive: the message's own text never changes here; a link with no card
// stays a link.
//
// What a card shows was read once by the workspace's server, never by the
// reader's browser: the title, site and description as text (React escapes
// them; no HTML from the page is ever drawn), the picture and the site's icon
// through GET /unfurl/picture, which serves only the picture of that link's
// own card. A link the server couldn't read, or any link while an admin has
// previews switched off, shows no card: it stays a plain link.

import { useEffect, useMemo, useState, useSyncExternalStore } from "react"
import { externalLinksIn, REMOVE_PREVIEWS_EVENT } from "@/lib/links/externalLinks"
import type { LinkCard } from "@/services/unfurlService"

export type PreviewKind = "post" | "chat" | "comment"

/** The message the links are in, as its delete names it: a root by its post or chat, a reply by its comment. */
export interface PreviewOf {
  kind: PreviewKind
  id: string
}

/** LinkPreviews' props: a message's HTML, and which message it is. */
export interface PreviewsOf extends PreviewOf {
  text: string
  /**
   * Whether the reader may take its cards off here: its sender, or an admin of
   * its channel (as with deletes), never on a server-written message. A phone
   * takes them off from the message's sheet instead.
   */
  mayRemove?: boolean
}

/** The slice of the app's API client this part uses: the app's axios is one, as it is. */
export interface PreviewApi {
  get(url: string, config: { params: Record<string, string>; silent: boolean; suppressErrorToast: boolean }): Promise<{ data?: { data?: LinkCard } }>
  post(url: string, body: unknown): Promise<unknown>
}

const quiet = { silent: true, suppressErrorToast: true }

// Cards asked of the server, kept for the page's life: a link in many
// messages, or a row drawn again, asks once. Bounded: the oldest go first.
// A failed request isn't kept (a 429 once a person's minute of cards is
// spent, a 5xx, the page offline): the link's next draw asks again.
const cards = new Map<string, Promise<LinkCard>>()
function cardOf(api: PreviewApi, url: string): Promise<LinkCard> {
  let card = cards.get(url)
  if (!card) {
    card = api.get("/unfurl", { params: { url, in: "message" }, ...quiet }).then(
      (res) => res.data?.data ?? { url, fetched: false },
      () => {
        cards.delete(url)
        return { url, fetched: false, reason: "unreachable" }
      },
    )
    cards.set(url, card)
    if (cards.size > 200) cards.delete(cards.keys().next().value as string)
  }
  return card
}

// Cards taken off on this page, shown gone at once, before the server's live
// update of the message's HTML (which marks the link off for every reader)
// arrives. A refusal puts the card back; the app's client says why.
const hidden = new Set<string>()
const listeners = new Set<() => void>()
let version = 0
const changed = () => {
  version++
  listeners.forEach((l) => l())
}
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

/** Takes the card off one link of a message: at once here, then on the server. */
export function removePreview(api: PreviewApi, of: PreviewOf, url: string): Promise<void> {
  const key = `${of.id} ${url}`
  if (hidden.has(key)) return Promise.resolve()
  hidden.add(key)
  changed()
  return api.post("/unfurl/hide", { kind: of.kind, id: of.id, url }).then(
    () => undefined,
    () => {
      hidden.delete(key)
      changed()
    },
  )
}

const backend = () => (process.env.NEXT_PUBLIC_BACKEND_URL || "").replace(/\/+$/, "")

/** A card's picture or the site's icon, as this workspace's server serves it. */
export const pictureUrl = (url: string, kind: "thumb" | "icon") => `${backend()}/unfurl/picture?kind=${kind}&url=${encodeURIComponent(url)}`

const domainOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "")
  } catch {
    return url
  }
}

/** A card's room while it comes: the card's own size, so nothing moves when it lands. */
export function PreviewSkeleton() {
  return (
    <div data-card-skeleton="" role="status" aria-label="Loading the link's preview" className="flex w-full max-w-[520px] min-w-0 gap-3 rounded-xl bg-raised p-3 shadow-e1">
      <span className="flex min-w-0 flex-1 flex-col gap-2 py-1">
        <span className="h-2.5 w-1/4 rounded-[5px] bg-press motion-safe:animate-shimmer" />
        <span className="h-2.5 w-3/5 rounded-[5px] bg-press motion-safe:animate-shimmer" />
        <span className="h-2.5 w-4/5 rounded-[5px] bg-press motion-safe:animate-shimmer" />
      </span>
      <span className="size-[72px] shrink-0 rounded-lg bg-sunken" />
    </div>
  )
}

export function PreviewCard({ card, mayRemove, onRemove }: { card: LinkCard; mayRemove?: boolean; onRemove: () => void }) {
  const [thumb, setThumb] = useState(!!card.image_url)
  const [icon, setIcon] = useState(!!card.icon_url)
  const site = card.site_name || domainOf(card.url)
  return (
    <div data-link-preview="" className="group/preview relative w-full max-w-[520px] min-w-0">
      <a
        href={card.url}
        target="_blank"
        rel="noopener noreferrer nofollow"
        className="hover-lift flex w-full min-w-0 gap-3 rounded-xl bg-raised p-3 text-left shadow-e1 active:translate-y-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <span className="flex min-w-0 flex-1 flex-col justify-center">
          <span className="flex min-w-0 items-center gap-1.5 text-meta text-ink-3">
            {/* eslint-disable-next-line @next/next/no-img-element -- served by this workspace's server, behind its session */}
            {icon && <img src={pictureUrl(card.url, "icon")} alt="" width={16} height={16} loading="lazy" className="size-4 shrink-0 rounded-[4px]" onError={() => setIcon(false)} />}
            <span className="truncate">{site}</span>
          </span>
          {card.title && <span className="mt-0.5 block truncate text-ui font-medium text-ink">{card.title}</span>}
          {card.description && <span className="mt-0.5 line-clamp-2 text-meta text-ink-2">{card.description}</span>}
        </span>
        {thumb && (
          // eslint-disable-next-line @next/next/no-img-element -- served by this workspace's server, behind its session
          <img
            src={pictureUrl(card.url, "thumb")}
            alt=""
            width={72}
            height={72}
            loading="lazy"
            className="size-[72px] shrink-0 rounded-lg bg-sunken object-cover"
            onError={() => setThumb(false)}
          />
        )}
      </a>
      {mayRemove && (
        // On a computer: shown on hover or focus, and Tab reaches it after the
        // card. A phone takes cards off from the message's sheet instead.
        <button
          type="button"
          aria-label={`Remove the preview of ${site}`}
          title="Remove preview"
          onClick={onRemove}
          className="absolute -right-2 -top-2 flex size-6 items-center justify-center rounded-sm bg-raised text-ink-2 opacity-0 shadow-e1 transition-opacity hover:text-ink focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-ring group-hover/preview:opacity-100 [@media(hover:none)]:hidden"
        >
          <svg viewBox="0 0 16 16" aria-hidden="true" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M4 4l8 8M12 4l-8 8" />
          </svg>
        </button>
      )}
    </div>
  )
}

function OneLink({ url, of, mayRemove, api }: { url: string; of: PreviewOf; mayRemove: boolean; api: PreviewApi }) {
  const [card, setCard] = useState<LinkCard | null>(null)
  useEffect(() => {
    let live = true
    void cardOf(api, url).then((c) => live && setCard(c))
    return () => {
      live = false
    }
  }, [api, url])
  if (!card) return <PreviewSkeleton />
  if (!card.fetched || (!card.title && !card.description)) return null
  return <PreviewCard card={card} mayRemove={mayRemove} onRemove={() => void removePreview(api, of, url)} />
}

export default function LinkPreviewsBody({ text, kind, id, mayRemove, api }: PreviewsOf & { api: PreviewApi }) {
  useSyncExternalStore(subscribe, () => version, () => 0)
  const links = useMemo(() => externalLinksIn(text || "", typeof window === "undefined" ? "" : window.location.host), [text])
  const of = useMemo(() => ({ kind, id }), [kind, id])
  // The phone's sheet takes every card of this message off: it showed the
  // action to the sender or an admin, and the server checks again.
  useEffect(() => {
    if (!id || links.length === 0) return
    const off = (e: Event) => {
      if ((e as CustomEvent<string>).detail === id) links.forEach((url) => void removePreview(api, of, url))
    }
    window.addEventListener(REMOVE_PREVIEWS_EVENT, off)
    return () => window.removeEventListener(REMOVE_PREVIEWS_EVENT, off)
  }, [api, of, id, links])
  const shown = links.filter((url) => !hidden.has(`${id} ${url}`))
  if (shown.length === 0) return null
  // 8px under the body, 6px between cards (C07's rhythm, as WorkLinkCards');
  // /collapse hides them with the pictures (app/globals.css). Tagged with the
  // message, so its phone sheet offers "Remove preview" only for cards drawn.
  return (
    <div data-link-previews="" data-previews-of={id} data-message-media="" className="mt-2 flex flex-col gap-1.5 empty:hidden">
      {shown.map((url) => (
        <OneLink key={url} url={url} of={of} mayRemove={!!mayRemove && !!id} api={api} />
      ))}
    </div>
  )
}
