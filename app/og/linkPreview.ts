// What a shared OneCamp link's card (app/opengraph-image.tsx, which
// app/twitter-image.tsx re-exports) says, apart from its drawing: where the
// workspace runs, as the server says it, and the words for it.
//
// The card said "Self-hosted workspace … One install, on your server" on
// every workspace until 8 Dec 2026, a OneCamp Cloud one's too, whose own
// sign-in page says "run by OneMana for your team" (UX-REVIEW 7 Dec A32).
// It asks GET /auth/providers (anyone may: business/Settings Hosting, one
// answer for every screen that says so) and says nothing when no answer comes
// in time: a card is never late, and never claims what it doesn't know.

export type Hosting = "self" | "cloud" | "demo"

/** The card's line over its title, by where the workspace runs; none when that isn't known. */
export const EYEBROW: Record<Hosting, string> = {
  cloud: "OneCamp Cloud",
  self: "Self-hosted",
  demo: "Live demo",
}

/** How long a card waits for the server's answer before it is drawn without one. */
export const ASK_MS = 1500
/** How long an answer is kept: where a workspace runs changes with a move, not by the hour. */
const KEEP_MS = 60 * 60 * 1000

let kept: { at: number; hosting: Hosting } | null = null

/**
 * Where the workspace runs, as GET /auth/providers says: within ASK_MS or
 * null, and kept an hour once said (here and in Next's data cache), as the
 * sign-in answer is kept (lib/auth/signInAnswer). No answer isn't kept, so
 * the next card asks again.
 */
export async function hostingOf(api = process.env.NEXT_PUBLIC_BACKEND_URL, now = Date.now()): Promise<Hosting | null> {
  if (!api) return null
  if (kept && now - kept.at < KEEP_MS) return kept.hosting
  const stop = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  // The wait is the card's, not the request's: an answer, its body included, or nothing at ASK_MS.
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      stop.abort()
      resolve(null)
    }, ASK_MS)
  })
  const ask = async (): Promise<Hosting | null> => {
    const res = await fetch(`${api}auth/providers`, { signal: stop.signal, credentials: "omit", next: { revalidate: KEEP_MS / 1000 } } as RequestInit)
    if (!res.ok) return null
    const said = ((await res.json()) as { hosting?: unknown } | null)?.hosting
    return said === "cloud" || said === "self" || said === "demo" ? said : null
  }
  try {
    const hosting = await Promise.race([ask(), late])
    if (hosting) kept = { at: now, hosting }
    return hosting
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

/** For a test: forget the kept answer. */
export function forgetHostingForTest(): void {
  kept = null
}
