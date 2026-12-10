// The snooze's eager half: it reads the Inbox's own modules, so the lazy picker is handed props (app/inboxSnoozeLazy.test).
import { activityHref } from "@/lib/activity/activityHref"
import { sentenceOf, type FeedEntry } from "@/lib/activity/notification"
import { displayNameOf } from "@/lib/personName"
import { appMutate } from "@/lib/swrMutate"
import { removeHtmlTags } from "@/lib/utils/removeHtmlTags"
import type { SaveLaterInput } from "@/services/laterService"

// Every page of the Inbox's feed asks again: a snooze back, a Priority mark.
export function refetchInboxFeed(): void {
  void appMutate((key) => typeof key === "string" && key.startsWith("/activity/unified"))
}

/** A row's snooze as Later keeps it: the keys of EVERY item it holds, head first (MAIN N1), its words and link. */
export function snoozeInputOf(entry: FeedEntry, me: string | undefined): Omit<SaveLaterInput, "remind_at"> & { keys: string[] } {
  const keys = [entry.item, ...entry.others].flatMap((a) => (a.key ? [a.key] : []))
  const s = sentenceOf(entry.item)
  const said = `${displayNameOf(s.actor) || "Someone"} ${s.verb}${s.place ? ` ${s.place}` : ""}`
  const title = removeHtmlTags(s.preview || "").trim().slice(0, 140) || said
  return { item_type: "inbox", keys, link: activityHref(entry.item, me) ?? "/app/inbox", title, context: "Snoozed from Inbox" }
}
