"use client"

import { useCallback } from "react"
import { usePathname, useRouter } from "next/navigation"
import { goBack } from "@/lib/navigation/back"

/**
 * Leaving a call page: a window opened just for the call closes; otherwise
 * back where the person came from in the app, or up to the call's
 * conversation when the call is where they came in (lib/navigation/back).
 *
 * It read window.history.length until 8 Dec 2026, which counts pages outside
 * the app: opened from a notification in the installed app there was nothing
 * behind it and window.close() is ignored for a window no script opened, so
 * Leave did nothing; opened from an email in the same tab, it left OneCamp
 * (UX-REVIEW 7 Dec A25).
 */
export function useLeaveCallPage() {
  const router = useRouter()
  const pathname = usePathname()
  return useCallback(() => {
    if (window.opener) window.close()
    else goBack(router, pathname ?? "")
  }, [router, pathname])
}
