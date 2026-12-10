"use client"
import { useFetch } from "@/hooks/useFetch"
import { OWN_ERRORS } from "@/lib/http/ownErrors"
import { PeopleGet } from "@/services/endpoints/people"
import type { ChannelInfoInterfaceResp } from "@/types/channel"

/**
 * A channel's members, each with whether they are its admin: one read under
 * one key, so the channel's Details sheet (useChannelMembers) and a channel
 * call's Ring (RingPeople) share it. Its reader says a failed read in place.
 */
export function useChannelMemberList(channelId: string) {
  return useFetch<ChannelInfoInterfaceResp>(channelId ? `${PeopleGet.ChannelMemberInfoWithAdminFlagInfo}/${channelId}` : "", undefined, undefined, OWN_ERRORS)
}
