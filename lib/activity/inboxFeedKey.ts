// The Inbox's key, in a file of its own: the Inbox's first page is read ahead
// (lib/activity/inboxPrefetch, a lazy chunk), and taking the key from
// lib/activity/feedPages put a second copy of that whole file in that chunk.

/**
 * The inbox's page of the feed: notices included (activity type NOTICE), which
 * the API sends only to an app that asks, since an older one has no badge for
 * them. The tabs' counts and the list read the same key, so they share a cache.
 */
/** The inbox's page size; the tabs count its first page. */
export const INBOX_PAGE_SIZE = 20

export function inboxFeedKey(endpoint: string, limit: number, cursor = ""): string {
  return `${endpoint}?limit=${limit}&notices=1${cursor ? `&beforeTime=${encodeURIComponent(cursor)}` : ""}`
}
