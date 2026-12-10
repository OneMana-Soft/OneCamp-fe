"use client"

import { useMemo } from "react"
import { fromAway, useAppRouter, type AppRouter } from "@/lib/navigation/appRouter"

/**
 * The moves of a way that goes anywhere from anywhere (the command palette and its actions): each asks before it
 * leaves unsaved work even when only the query changes, as a link's press does, where a move the page makes to its
 * own query never asks (components/ui/UnsavedChangesGuard; components/ui/unsavedLeave.test.tsx).
 */
export function useAwayRouter(): AppRouter {
  const router = useAppRouter()
  return useMemo(
    () => ({
      ...router,
      push: (...a) => fromAway(() => router.push(...a)),
      replace: (...a) => fromAway(() => router.replace(...a)),
    }),
    [router],
  )
}
