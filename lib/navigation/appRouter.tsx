"use client"

// The router's moves without the address; a move writes what waits first (appRouter.test.tsx says why), and asks
// before it leaves unsaved work (components/ui/unsavedLeave.test.tsx). Next's own useRouter's callers get the ask
// alone: their moves are Next's own, as before, behind the ask (CR 4980). Only the call to the ask is here: the ask
// is a chunk that comes with the first unsaved work (lib/unsavedChanges, components/ui/unsavedGuard; CR 4988).
import { createContext, useContext, useState, type ReactNode } from "react"
import { useRouter } from "next/navigation"
import { AppRouterContext, type AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime"
import type { discardAsk } from "@/lib/unsavedChanges"

export type AppRouter = Pick<ReturnType<typeof useRouter>, "push" | "replace" | "prefetch" | "back" | "forward" | "refresh">

const Moves = createContext<AppRouter | null>(null)

export const waiting = new Set<() => void>()
const first = () => waiting.forEach((now) => now())

/** Takers of a move in place (lib/navigation/inPlace): one that takes the move makes it with no move. */
export const inPlace = new Set<(href: string) => boolean>()
const taken = (href: string) => [...inPlace].some((take) => take(href))

/**
 * Before a move to href: go() now, or once the person says so (components/ui/unsavedGuard sets `ask`, and
 * lib/unsavedChanges holds a move until it comes). `away` while a move comes from a way that goes anywhere from
 * anywhere (a link's press, the command palette: fromAway), which asks even when only the query changes; a move
 * the page makes to its own query never asks. `moves` are useAppRouter's, for the move a link's press becomes;
 * `confirm` opens the house's confirm, where the app's pages hand it the store's (lib/unsavedChanges askThrough).
 */
export const leaving: {
  ask: (href: string, go: () => void) => void
  away: boolean
  moves?: AppRouter
  confirm?: (ask: ReturnType<typeof discardAsk>) => void
} = { ask: (_href, go) => go(), away: false }

/** Makes the moves move() makes as ones from away from the page (leaving.away). */
export function fromAway(move: () => void) {
  leaving.away = true
  try {
    move()
  } finally {
    leaving.away = false
  }
}

export function AppRouterProvider({ children }: { children: ReactNode }) {
  const next = useRouter()
  const [moves] = useState<AppRouter>(() => (leaving.moves = {
    ...next,
    push: (...a) => void (taken(a[0]) || leaving.ask(a[0], () => (first(), next.push(...a)))),
    replace: (...a) => void (taken(a[0]) || leaving.ask(a[0], () => (first(), next.replace(...a)))),
  }))
  // Next's own router, the very one its useRouter reads (next/dist/client/components/navigation.js), handed on to
  // every caller of it with only the ask before a push or a replace: no address writes that wait, no takers in place.
  const own = useContext(AppRouterContext) as AppRouterInstance
  const [asks] = useState<AppRouterInstance>(() => ({
    ...own,
    push: (...a) => leaving.ask(a[0], () => own.push(...a)),
    replace: (...a) => leaving.ask(a[0], () => own.replace(...a)),
  }))
  return (
    <AppRouterContext.Provider value={asks}>
      <Moves.Provider value={moves}>{children}</Moves.Provider>
    </AppRouterContext.Provider>
  )
}

export function useAppRouter(): AppRouter {
  // eslint-disable-next-line react-hooks/rules-of-hooks -- in the provider for its whole life or never
  return useContext(Moves) ?? useRouter()
}

