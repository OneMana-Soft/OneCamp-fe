"use client"

import axiosInstance from "@/lib/axiosInstance"
import { inboxFeedKey, INBOX_PAGE_SIZE } from "@/lib/activity/inboxFeedKey"
import { appMutate, cachedData } from "@/lib/swrMutate"
import { GetEndpointUrl } from "@/services/endPoints"

let reading = false

/**
 * Reads the Inbox's first page into the app's cache before the Inbox opens
 * (fluid-02): on intent, with the route's code (IntentLink, the phone's tab
 * bar). The Inbox asked for it only once its code had run, so on a computer
 * the open waited a round trip after the click (271 ms, 160 of them the read).
 *
 * As lib/docPrefetch does for a doc: an answer already there is kept, only an
 * empty entry is filled, and one read is out at a time. A cached page is what
 * the Inbox opens on after any earlier visit too; it reads that page again
 * before it marks anything seen (components/activity/activityListTabs).
 */
export function prefetchInboxPage(): void {
  const key = inboxFeedKey(GetEndpointUrl.GetUnifiedActivity, INBOX_PAGE_SIZE)
  if (reading || cachedData(key) !== undefined) return
  reading = true
  axiosInstance
    // @ts-expect-error a quiet read: no loading bar, no toast (the Inbox says so itself if it can't read)
    .get(key, { suppressErrorToast: true, silent: true })
    .then((res) => appMutate(key, (current: unknown) => current ?? res.data, { revalidate: false }))
    .catch(() => {})
    .finally(() => {
      reading = false
    })
}
