import { appMutate } from "@/lib/swrMutate"

// Key and recount only, so a lazy chunk never reaches the shared core.
export const INBOX_UNREAD = "/activity/unread"

export function recountInbox(): void {
  void appMutate(INBOX_UNREAD)
}
