"use client"

import { useEffect, useRef } from "react"

import { usePost } from "@/hooks/usePost"
import { recountInbox } from "@/lib/activity/inboxRecount"

/** One view per open once `ready`; on success, recount the Inbox, then `recorded`. */
export function useRecordView(endpoint: string, key: "doc_uuid" | "board_uuid", id: string | undefined, ready: boolean, recorded?: () => void): void {
  const { makeRequest } = usePost()
  const done = useRef<string | null>(null)
  useEffect(() => {
    if (!id || !ready || done.current === id) return
    done.current = id
    makeRequest({ apiEndpoint: endpoint, payload: { [key]: id }, showErrorToast: false })
      .then(() => {
        recountInbox()
        recorded?.()
      })
      .catch(() => {})
  }, [endpoint, key, id, ready, recorded, makeRequest])
}
