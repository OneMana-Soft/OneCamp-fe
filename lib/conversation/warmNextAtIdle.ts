"use client"

/**
 * The reading ahead of the conversations you may open next (warmNext.ts, fluid-03), its code loaded at idle: it stays
 * out of a conversation's first load (MAIN's size ruling, 7 Dec 2026: the conversation routes grow at most +300 gz
 * canonical). Once loaded, every later conversation starts it at once. On a data saver or a slow link it loads but reads nothing.
 */
import { useEffect } from "react"
import { useStore } from "react-redux"
import { useRouter } from "next/navigation"
import axiosInstance from "@/lib/axiosInstance"
import { holdAhead } from "@/lib/http/readAhead"
import { cachedData } from "@/lib/swrMutate"
import { onSessionEnd } from "@/lib/sessionEnd"
import { isExternalUser } from "@/lib/utils/isExternalUser"
import { isZeroEpoch } from "@/lib/utils/validation/isZeroEpoch"
import { GetEndpointUrl as E } from "@/services/endPoints"
import type { RootState } from "@/store/store"

/** What warmNext uses of the first load, handed to it: its lazy chunk imports none of it (see warmNext's Deps). */
export const warmDeps = { axios: axiosInstance, holdAhead, cachedData, onSessionEnd, isExternalUser, isZeroEpoch, E }

let loaded: typeof import("@/lib/conversation/warmNext") | undefined

// None in a view's unit test: it only prefetches a page's code.
function useRouterIfAny(): ReturnType<typeof useRouter> | null {
  try {
    return useRouter()
  } catch {
    return null
  }
}

/** While a conversation (its kind and id) is open, warmNext's startWarmNext, once its code is in (asked a second after the first open). self: your id; idle: a computer. */
export function useWarmNext(kind: "channel" | "dm" | "group", id: string, self: string | undefined, idle: boolean) {
  const store = useStore<RootState>()
  const router = useRouterIfAny()
  useEffect(() => {
    if (!self) return
    if (loaded) return loaded.startWarmNext(warmDeps, store, router, kind, id, self, idle)
    let stop: (() => void) | undefined
    let gone = false
    const load = () =>
      void import("@/lib/conversation/warmNext")
        .then((m) => {
          loaded = m
          if (!gone) stop = m.startWarmNext(warmDeps, store, router, kind, id, self, idle)
        })
        .catch(() => {})
    // A second after the open, its own reads done (a timer: Safari has no requestIdleCallback). Its warms wait for idle.
    const later = setTimeout(load, 1_000)
    return () => {
      gone = true
      clearTimeout(later)
      stop?.()
    }
  }, [kind, id, self, idle, store, router])
}
