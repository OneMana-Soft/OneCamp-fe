"use client"

import { useEffect } from "react"
import { useAppRouter } from "@/lib/navigation/appRouter"
import { notePageTop } from "@/lib/ui/leaveForPage"

// In full: "auto" stops at the layout, without the page's own payload (as the right panel's PRELOAD_ROUTES).
const FULL = { kind: "full" } as never

/** The routes behind some places: a #card is its page's route, fetched once. */
export const routesOf = (hrefs: readonly string[]) => [...new Set(hrefs.map((href) => href.split("#")[0]))]

/**
 * Fetches the routes a menu's places go to, in full, as the menu opens. Drawn
 * inside the menu's content, which mounts with each open, so a place's payload
 * is fresh at the press: a preload made once a page life had gone stale by
 * then, and the press on Settings fetched its route again (fluid-14). Once per
 * mount: never per render, nor per pointer over the menu's rows. Give it only
 * places every viewer of the menu can open.
 */
export function WarmRoutes({ hrefs }: { hrefs: readonly string[] }) {
  const router = useAppRouter()
  const routes = routesOf(hrefs).join("\n")
  useEffect(() => {
    for (const href of routes.split("\n")) router.prefetch(href, FULL)
    // And whether the page under the menu sits at its top, which its places open from (lib/ui/leaveForPage).
    notePageTop()
  }, [router, routes])
  return null
}
