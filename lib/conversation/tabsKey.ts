import { conversationPath } from "@/lib/conversation/conversationPath"

/**
 * The key a channel's or group's tabs are read and cached under (chat B16,
 * lib/conversation/tabs). Pure. Its own module: a live tab line reads it on
 * every chat page (lib/conversation/liveSystemLine), and the pages that only
 * reach conversationPath never carry it.
 */
export function tabsKey(kind: "channel" | "group", id: string): string {
  return conversationPath(kind, id, "tabs")
}
