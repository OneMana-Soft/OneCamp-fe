import { beforeEach, describe, expect, it, vi } from "vitest"

const patched: { key: unknown; update: (d: unknown) => unknown }[] = []
const mutated: unknown[] = []
const cached = new Map<unknown, unknown>()
vi.mock("@/lib/swrMutate", () => ({
  cachedData: (key: unknown) => cached.get(key),
  patchCached: (key: unknown, update: (d: unknown) => unknown) => patched.push({ key, update }),
  appMutate: (key: unknown) => { mutated.push(key); return Promise.resolve() },
}))

const { followSystemLine } = await import("@/lib/conversation/liveSystemLine")
const { GetEndpointUrl } = await import("@/services/endPoints")
const { tabsKey } = await import("@/lib/conversation/tabsKey")

const dispatched: { type: string; payload: unknown }[] = []
const dispatch = ((a: { type: string; payload: unknown }) => { dispatched.push(a); return a }) as never
const GROUP = { kind: "group" as const, id: "grp1", latestKey: `${GetEndpointUrl.GetGroupChatLatestMessage}/grp1` }
// The sidebar's DMs and groups as they are when the line arrives.
const other = { dm_grouping_id: "dm7", dm_name: undefined }
const CHATS = [{ dm_grouping_id: "grp1", dm_name: "Old" }, other] as never

beforeEach(() => {
  patched.length = 0
  mutated.length = 0
  cached.clear()
  dispatched.length = 0
})

describe("a system line arriving live", () => {
  it("names the group in the sidebar and its header at once", () => {
    followSystemLine(dispatch, GROUP, "system", JSON.stringify({ kind: "group.renamed", actor: "maya", name: "Launch crew" }), CHATS)
    expect(dispatched).toEqual([expect.objectContaining({
      type: "users/createUserChatList",
      payload: { chatUsersDm: [{ dm_grouping_id: "grp1", dm_name: "Launch crew" }, other] },
    })])
    // The other conversations are the same objects, so their rows don't redraw.
    expect((dispatched[0].payload as { chatUsersDm: unknown[] }).chatUsersDm[1]).toBe(other)
    expect(patched[0].key).toBe(`${GetEndpointUrl.GetDmGroupParticipants}/grp1`)
    const before = { data: { dm_grouping_id: "grp1", dm_participants: [] } }
    expect(patched[0].update(before)).toEqual({ data: { dm_grouping_id: "grp1", dm_participants: [], dm_name: "Launch crew" } })
    // Already so: nothing to write.
    const named = { data: { dm_grouping_id: "grp1", dm_name: "Launch crew" } }
    expect(patched[0].update(named)).toBe(named)
  })

  it("takes a name away", () => {
    followSystemLine(dispatch, GROUP, "system", JSON.stringify({ kind: "group.renamed", actor: "maya" }), CHATS)
    expect(dispatched[0].payload).toEqual({ chatUsersDm: [{ dm_grouping_id: "grp1", dm_name: undefined }, other] })
    expect(patched[0].update({ data: { dm_name: "Old" } })).toEqual({ data: { dm_name: undefined } })
  })

  it("reads the latest page again once a share has finished, so the copies show", () => {
    followSystemLine(dispatch, GROUP, "system", JSON.stringify({ kind: "history.shared", actor: "maya", from: "old", count: 40 }))
    expect(mutated).toEqual([GROUP.latestKey])
    expect(dispatched).toEqual([])
  })

  it("says a channel's new topic in its header at once, and takes a removed one away", () => {
    const CHANNEL = { kind: "channel" as const, id: "ch1", latestKey: `${GetEndpointUrl.GetChannelLatestPost}/ch1` }
    const key = `${GetEndpointUrl.ChannelBasicInfo}/ch1`
    const info = { msg: "", channel_info: { ch_uuid: "ch1", ch_about: "Ship on Friday" } }
    followSystemLine(dispatch, CHANNEL, "system", JSON.stringify({ kind: "channel.topic", actor: "sam", name: "Ship on Monday" }))
    expect(patched[0].key).toBe(key)
    expect(patched[0].update(info)).toEqual({ msg: "", channel_info: { ch_uuid: "ch1", ch_about: "Ship on Monday" } })
    // "Sam removed the topic.": the line has no name.
    followSystemLine(dispatch, CHANNEL, "system", JSON.stringify({ kind: "channel.topic", actor: "sam" }))
    expect(patched[1].key).toBe(key)
    expect(patched[1].update(info)).toEqual({ msg: "", channel_info: { ch_uuid: "ch1", ch_about: "" } })
    // Already so: nothing to write.
    const none = { msg: "", channel_info: { ch_uuid: "ch1", ch_about: "" } }
    expect(patched[1].update(none)).toBe(none)
    // A group's line of that kind is no channel's.
    followSystemLine(dispatch, GROUP, "system", JSON.stringify({ kind: "channel.topic", actor: "sam" }))
    expect(patched).toHaveLength(2)
    expect([dispatched, mutated]).toEqual([[], []])
  })

  it("reads a channel's or group's tabs again for a tab added or removed that they don't show yet (chat B16)", () => {
    const CHANNEL = { kind: "channel" as const, id: "ch1", latestKey: "latest" }
    const line = (kind: string, to: string) => JSON.stringify({ kind, actor: "maya", to })
    // No tabs read yet: nothing to bring up to date.
    followSystemLine(dispatch, CHANNEL, "system", line("tab.added", "t1"))
    expect(mutated).toEqual([])
    cached.set(tabsKey("channel", "ch1"), { data: { tabs: [{ id: "t1" }] } })
    cached.set(tabsKey("group", "grp1"), { data: { tabs: [] } })
    // The person who added it has it already, from the write's answer.
    followSystemLine(dispatch, CHANNEL, "system", line("tab.added", "t1"))
    followSystemLine(dispatch, GROUP, "system", line("tab.removed", "t9"))
    expect(mutated).toEqual([])
    followSystemLine(dispatch, CHANNEL, "system", line("tab.removed", "t1"))
    followSystemLine(dispatch, GROUP, "system", line("tab.added", "t2"))
    expect(mutated).toEqual([tabsKey("channel", "ch1"), tabsKey("group", "grp1")])
    // A DM holds no tabs.
    followSystemLine(dispatch, { kind: "dm", id: "grp1", latestKey: "dm" }, "system", line("tab.added", "t3"))
    expect(mutated).toHaveLength(2)
    expect([dispatched, patched]).toEqual([[], []])
  })

  it("changes nothing else, and nothing for a person's message", () => {
    followSystemLine(dispatch, GROUP, "system", JSON.stringify({ kind: "group.continued", actor: "maya", to: "grp2" }), CHATS)
    followSystemLine(dispatch, GROUP, undefined, JSON.stringify({ kind: "group.renamed", name: "x" }), CHATS)
    followSystemLine(dispatch, GROUP, "system", "not json", CHATS)
    expect([dispatched, patched, mutated]).toEqual([[], [], []])
  })
})
