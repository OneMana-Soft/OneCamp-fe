"use client"

import { useFetchOnlyOnce } from "@/hooks/useFetch"
import { GetEndpointUrl } from "@/services/endPoints"
import type { UserProfileInterface } from "@/types/user"

/**
 * Whether the signed-in person is a member of the workspace: a guest (a
 * client among them) or a bot never, and nobody before their profile is read.
 * What a member alone may do (book a room, add a customer request) is offered
 * by this one rule; the server refuses everyone else whatever the page shows.
 */
export function useIsMember(): boolean {
  return !!useMemberId()
}

/** The signed-in member's uuid by the same rule (a mail's way back is its owner's): null for a guest, a bot, and before the profile is read. */
export function useMemberId(): string | null {
  const me = useFetchOnlyOnce<UserProfileInterface>(GetEndpointUrl.SelfProfile).data?.data
  return me?.user_uuid && !me.is_external && !me.is_bot ? me.user_uuid : null
}
