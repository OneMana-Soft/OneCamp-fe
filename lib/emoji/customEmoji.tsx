/**
 * A workspace's own emoji (chat B25b, PROGRAM.md D-M8): the catalogue every
 * surface draws them from (the `:` suggestions, a message's `:name:`, the
 * pickers' Custom group, the admin card). The server holds them
 * (GET /emoji); a name or alias never shadows a standard emoji, so any
 * `:name:` emoji-mart doesn't know may be one of these. A deleted one is
 * simply not in the list, and its `:name:` stays words.
 *
 * Reached only by import() (never statically from first-load code), and it
 * imports nothing of the app's core but React: whoever loads it hands it the
 * API's get. Its default export is a reaction's picture (reactionPill's lazy
 * part), so the pill, the `:` suggestions and a message's draw (lib/emoji/customEmojiLoader)
 * load the one chunk.
 */

import { useState, type ReactNode } from "react"

/** One custom emoji as GET /emoji answers it. */
export interface CustomEmoji {
  id: string
  name: string
  aliases: string[]
  created_by: string
  created_at: string
  /** The reader added it: they may delete it. */
  mine: boolean
}

/** The catalogue: the emoji, each name and alias to its emoji, and whether the reader may add one. */
export interface Catalogue {
  list: CustomEmoji[]
  byName: Map<string, CustomEmoji>
  mayAdd: boolean
  /** The read failed: nothing is known, and the next ask reads again. */
  failed?: boolean
}

/** What loads it: the API's get (lib/axiosInstance's), passed in. */
export type Get = (url: string, config: typeof QUIET) => Promise<{ data: { data?: CustomEmoji[]; may_add?: boolean } }>
// The read's failure says no toast (lib/http/ownErrors OWN_ERRORS' flag): a
// `:name:` stays words, and the admin card says it in place.
const QUIET = { suppressErrorToast: true } as const

const backend = () => (process.env.NEXT_PUBLIC_BACKEND_URL || "").replace(/\/+$/, "")

/** A custom emoji's picture, by its name or an alias: the server redirects to it, or answers 404 once it's deleted. */
export const pictureOf = (name: string) => `${backend()}/emoji/${encodeURIComponent(name)}/picture`

/** The catalogue of list. Pure. */
export function catalogueOf(list: CustomEmoji[], mayAdd: boolean): Catalogue {
  const byName = new Map<string, CustomEmoji>()
  for (const e of list) {
    byName.set(e.name, e)
    for (const a of e.aliases ?? []) if (!byName.has(a)) byName.set(a, e)
  }
  return { list, byName, mayAdd }
}

const EMPTY = catalogueOf([], false)
const FAILED: Catalogue = { ...EMPTY, failed: true }
let loaded: Promise<Catalogue> | null = null
let current: Catalogue | null = null
const listeners = new Set<(c: Catalogue) => void>()

/**
 * The catalogue, read once a page (every surface shares the one read); fresh
 * reads it again (after an add or a delete here). A read that fails is an
 * empty catalogue that says so, tried again on the next ask: a `:name:` stays words.
 */
export function catalogue(get: Get, fresh = false): Promise<Catalogue> {
  if (!loaded || fresh) {
    const read = get("/emoji", QUIET).then(
      (res) => catalogueOf(res.data?.data ?? [], !!res.data?.may_add),
      () => {
        if (loaded === read) loaded = null
        return FAILED
      },
    )
    loaded = read
    void read.then((c) => {
      if (loaded !== read) return
      current = c
      listeners.forEach((l) => l(c))
    })
  }
  return loaded
}

/** The catalogue read so far, null before the first read answers. */
export const known = () => current

/** Tells listen of every catalogue read from now on; the returned function stops it. */
export function listen(l: (c: Catalogue) => void): () => void {
  listeners.add(l)
  return () => listeners.delete(l)
}

/** A custom emoji the `:` suggestions offer: it goes in as its `:name:` (native). */
export interface CustomHit {
  id: string
  native: string
  url: string
}

/**
 * The custom emoji whose name or an alias starts with query (shorter first),
 * then those that contain it, each once, up to limit. Pure.
 */
export function searchCustom(c: Catalogue, query: string, limit = 8): CustomHit[] {
  const q = query.toLowerCase()
  if (q.length < 2) return []
  const starts: CustomEmoji[] = []
  const contains: CustomEmoji[] = []
  for (const e of c.list) {
    const names = [e.name, ...(e.aliases ?? [])]
    if (names.some((n) => n.startsWith(q))) starts.push(e)
    else if (names.some((n) => n.includes(q))) contains.push(e)
  }
  const byLength = (a: CustomEmoji, b: CustomEmoji) => a.name.length - b.name.length
  return [...starts.sort(byLength), ...contains.sort(byLength)].slice(0, limit).map((e) => ({ id: e.name, native: `:${e.name}:`, url: pictureOf(e.name) }))
}

/** The `:name:` words in text, with where each starts: what may be a custom emoji. */
export const TOKEN = /:([a-z0-9][a-z0-9_+-]{0,63}):/g

/**
 * The custom emoji the `:` suggestions offer for query, from the catalogue,
 * each shown as its picture (made here, so the suggestion row's first-load
 * code only shows what it's handed).
 */
export async function suggest(get: Get, query: string): Promise<(CustomHit & { pic: ReactNode })[]> {
  return searchCustom(await catalogue(get), query).map((hit) => ({
    ...hit,
    // eslint-disable-next-line @next/next/no-img-element -- served by this workspace's server, behind its session
    pic: <img src={hit.url} alt="" className="size-5 object-contain" />,
  }))
}

/**
 * How a `:name:` is drawn in a message: its picture over the words, which
 * stay the text (copying says `:name:`, a screen reader reads it).
 */
const styleOf = (name: string) =>
  `display:inline-block;width:1.375em;height:1.375em;overflow:hidden;white-space:nowrap;vertical-align:-0.3em;color:transparent;background-image:url("${pictureOf(name)}");background-size:contain;background-position:center;background-repeat:no-repeat`

// Whether each name's picture loaded, asked once a page.
const pictures = new Map<string, Promise<boolean>>()
function loads(name: string): Promise<boolean> {
  let p = pictures.get(name)
  if (!p) {
    p = new Promise((done) => {
      const img = new Image()
      img.onload = () => done(true)
      img.onerror = () => done(false)
      img.src = pictureOf(name)
    })
    pictures.set(name, p)
  }
  return p
}

/** A body's words that may be drawn: not in code, nor drawn already. */
function wordsIn(el: HTMLElement): Text[] {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  const texts: Text[] = []
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!n.parentElement?.closest("code, pre, [data-custom-emoji]")) texts.push(n as Text)
  }
  return texts
}

/**
 * Draws each `:name:` of a live custom emoji in a message read as HTML
 * (textInput's StaticRichText, every body with no code, images or tables):
 * the words are wrapped in a span drawn with the picture. React leaves the body's
 * nodes alone until its HTML changes, and then the body asks again. Code
 * keeps its words, and words already drawn are passed over.
 *
 * A name is drawn only once its picture has loaded: until then, and when it
 * doesn't (an emoji deleted since this tab read the catalogue answers 404),
 * its `:name:` stays words, as the reaction pill's does.
 */
export async function drawStatic(el: HTMLElement, get: Get): Promise<void> {
  const c = await catalogue(get)
  if (!c.list.length || !el.isConnected) return
  const named = new Set<string>()
  for (const text of wordsIn(el)) for (const m of text.data.matchAll(TOKEN)) if (c.byName.has(m[1])) named.add(m[1])
  const shown = new Set<string>()
  await Promise.all([...named].map(async (n) => (await loads(n)) && shown.add(n)))
  if (!shown.size || !el.isConnected) return
  for (const text of wordsIn(el)) {
    // From the last, so each earlier match keeps its place in text.
    for (const m of [...text.data.matchAll(TOKEN)].reverse()) {
      if (!shown.has(m[1])) continue
      const words = text.splitText(m.index)
      words.splitText(m[0].length)
      const span = document.createElement("span")
      span.dataset.customEmoji = m[1]
      span.title = m[0]
      span.setAttribute("style", styleOf(m[1]))
      words.replaceWith(span)
      span.append(words)
    }
  }
}

/**
 * A workspace's own emoji where a reaction names it (chat B25b): its picture
 * by name, or its `:name:` in words once the server has none by that name (it
 * was deleted, D-M8). It takes the size of the words around it: 16px in a
 * pill, 32px in its tooltip. reactionPill loads it lazily, only for a reaction
 * emoji-mart doesn't know.
 */
export default function CustomEmojiPicture({ name }: { name: string }) {
  const [gone, setGone] = useState(false)
  if (gone) return <span className="text-meta leading-none">:{name}:</span>
  // eslint-disable-next-line @next/next/no-img-element -- served by this workspace's server, behind its session
  return <img src={pictureOf(name)} alt="" draggable={false} onError={() => setGone(true)} className="inline-block size-[1em] object-contain align-[-0.125em]" />
}
