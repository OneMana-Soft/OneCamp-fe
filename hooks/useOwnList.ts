"use client"
// A list the signed-in person reads for themselves, and where its read stands:
// loading, offline (useFetch asks again when back), failed (retry), ready (none
// is []). No toast: the caller says a failure in place.
import { useCallback, useMemo, useSyncExternalStore } from "react"
import { useFetch } from "@/hooks/useFetch"
import { isAppOffline, subscribeConnectivity } from "@/lib/connectivity"
import { OWN_ERRORS } from "@/lib/http/ownErrors"

export type OwnListStatus = "loading" | "offline" | "failed" | "ready"

export function useOwnList<T>(path: string, enabled = true): { list?: T[]; status: OwnListStatus; retry: () => void } {
  const { data, isError, mutate } = useFetch<{ data: T[] | null }>(enabled ? path : "", undefined, undefined, OWN_ERRORS)
  const offline = useSyncExternalStore(subscribeConnectivity, isAppOffline, () => false)
  const list = useMemo(() => (data ? (Array.isArray(data.data) ? data.data : []) : undefined), [data])
  // A click handed to mutate would be taken for the answer.
  const retry = useCallback(() => { void mutate() }, [mutate])
  return { list, status: list ? "ready" : isError ? "failed" : offline ? "offline" : "loading", retry }
}
