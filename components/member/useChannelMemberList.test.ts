// A channel's members: one read under one key, for the Details sheet and a
// channel call's Ring (V-1436), so the two share a cache.
import { describe, expect, it, vi } from "vitest"

const fetches = vi.fn()
vi.mock("@/hooks/useFetch", () => ({ useFetch: (...a: unknown[]) => fetches(...a) }))

import { useChannelMemberList } from "./useChannelMemberList"
import { OWN_ERRORS } from "@/lib/http/ownErrors"

describe("useChannelMemberList", () => {
  it("reads the channel's members with their admin flag, its reader saying a failure", () => {
    useChannelMemberList("c1")
    expect(fetches).toHaveBeenCalledWith("/ch/channelInfoWithMemberAdminFlag/c1", undefined, undefined, OWN_ERRORS)
  })
  it("reads nothing without a channel", () => {
    useChannelMemberList("")
    expect(fetches).toHaveBeenLastCalledWith("", undefined, undefined, OWN_ERRORS)
  })
})
