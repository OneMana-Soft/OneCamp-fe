import type { Dispatch } from "@reduxjs/toolkit"
import { appMutate, cachedData, patchCached } from "@/lib/swrMutate"
import { GetEndpointUrl } from "@/services/endPoints"
import { nameSidebarChat } from "@/lib/conversation/sidebarChats"
import { isSystemLine, readSystemLine } from "@/lib/conversation/systemLine"
import { tabsKey } from "@/lib/conversation/tabsKey"
import type { RawUserDMInterface, UserDMInterface } from "@/types/user"
import type { ChannelInfoInterfaceResp } from "@/types/channel"

/** Where a live line arrived: the conversation, and its latest page's key. */
export interface LiveLinePlace {
  kind: "channel" | "dm" | "group"
  /** A channel's uuid, or a DM's or group's grouping id. */
  id: string
  latestKey: string
}

/**
 * What a system line arriving live changes beyond its own row
 * (lib/conversation/systemLine):
 *   - a group named, or its name taken away: the sidebar and the group's
 *     header say so at once, for everyone in it;
 *   - a shared history finished: the copies sit before the conversation's
 *     first line, which the list has already read past, so it reads its
 *     latest page again and pages back from there;
 *   - a channel's topic set, or removed (no name: "Sam removed the topic."):
 *     the channel's header and details say the new topic, or none, at once.
 *     (lineRuns draws a .topic line as a topic set, "Sam set the topic: Ship
 *     on Friday", or, with no name, a topic removed; told here, off the
 *     conversation's first screen, where lineRuns' every byte counts.)
 *   - a tab added or removed (chat B16): the conversation's tabs are read
 *     again, unless they already say so (the person who made the change has
 *     them from the write's answer).
 * Anything else is only its row. chats is the sidebar's DMs and groups as they
 * are now (a group's name is written into them).
 */
export function followSystemLine(dispatch: Dispatch, place: LiveLinePlace, kind: string | undefined, system: string | undefined, chats?: UserDMInterface[]): void {
  if (!isSystemLine(kind)) return
  const facts = readSystemLine(system)
  if (!facts) return
  if (facts.kind === "group.renamed" && place.kind === "group") {
    const name = facts.name ?? ""
    nameSidebarChat(dispatch, chats, place.id, name)
    patchCached<RawUserDMInterface>(`${GetEndpointUrl.GetDmGroupParticipants}/${place.id}`, (d) =>
      !d?.data || (d.data.dm_name ?? "") === name ? d : { ...d, data: { ...d.data, dm_name: name || undefined } },
    )
  }
  if (facts.kind === "channel.topic" && place.kind === "channel") {
    const topic = facts.name ?? ""
    patchCached<ChannelInfoInterfaceResp>(`${GetEndpointUrl.ChannelBasicInfo}/${place.id}`, (d) =>
      !d?.channel_info || (d.channel_info.ch_about ?? "") === topic ? d : { ...d, channel_info: { ...d.channel_info, ch_about: topic } },
    )
  }
  if (facts.kind === "history.shared" && place.latestKey) void appMutate(place.latestKey)
  if ((facts.kind === "tab.added" || facts.kind === "tab.removed") && facts.to && place.kind !== "dm") {
    const key = tabsKey(place.kind, place.id)
    const shown = cachedData<{ data?: { tabs?: { id: string }[] } }>(key)?.data?.tabs
    if (shown && shown.some((t) => t.id === facts.to) !== (facts.kind === "tab.added")) void appMutate(key)
  }
}
