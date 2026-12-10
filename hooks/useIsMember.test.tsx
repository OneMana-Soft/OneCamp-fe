import { beforeEach, describe, expect, it, vi } from "vitest"
import { renderHook } from "@testing-library/react"

// Whether the signed-in person is a member (linear-25): the one rule a member-only entry point (adding a customer
// request, booking a room) is offered by. A guest (a client among them) and a bot never are, nor anyone unread yet.

const fetched = vi.hoisted(() => ({ profile: undefined as unknown, urls: [] as string[] }))
vi.mock("@/hooks/useFetch", () => ({
  useFetchOnlyOnce: (url: string) => {
    fetched.urls.push(url)
    return { data: fetched.profile }
  },
}))

import { useIsMember } from "@/hooks/useIsMember"
import { GetEndpointUrl } from "@/services/endPoints"

const as = (me: Record<string, unknown> | undefined) => {
  fetched.profile = me ? { data: me } : undefined
  return renderHook(() => useIsMember()).result.current
}

beforeEach(() => {
  fetched.profile = undefined
  fetched.urls = []
})

describe("useIsMember", () => {
  it("reads the person's own profile, once", () => {
    as(undefined)
    expect(fetched.urls).toEqual([GetEndpointUrl.SelfProfile])
  })

  it("is a member for a signed-in person who is neither a guest nor a bot", () => {
    expect(as({ user_uuid: "u1" })).toBe(true)
    expect(as({ user_uuid: "u1", is_external: false, is_bot: false })).toBe(true)
  })

  it("is never a guest, a bot, or anyone before their profile is read", () => {
    expect(as(undefined)).toBe(false)
    expect(as({})).toBe(false)
    expect(as({ user_uuid: "u2", is_external: true })).toBe(false)
    expect(as({ user_uuid: "b1", is_bot: true })).toBe(false)
  })
})
