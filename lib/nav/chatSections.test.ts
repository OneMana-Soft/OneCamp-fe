import { describe, expect, it } from "vitest"
import { layoutSections as layWith, type ChatSection, type RowAbout } from "@/lib/nav/chatSections"
import { rowSignal } from "@/lib/nav/sidebarSignal"
import type { DesktopChildrenNavType } from "@/types/nav"

/** A row with what it is about on it (the sections' chunk finds that by the row's path; here the row says it). */
type Row = DesktopChildrenNavType & Partial<RowAbout>

/** The layout with the sidebar's own row signal, as the sidebar hands it in, and each row's RowAbout from the row. */
const layoutSections = (...a: Parameters<typeof layWith> extends [...infer Head, unknown, unknown] ? Head : never) =>
  layWith(...a, rowSignal, (r) => {
    const { conv, external = false } = r as Row
    return conv ? { conv, external } : undefined
  })

const ch = (id: string, extra: Partial<Row> = {}): Row => ({
  title: id,
  path: `/app/channel/${id}`,
  kind: "channel",
  conv: `channel:${id}`,
  ...extra,
})
const dm = (id: string, extra: Partial<Row> = {}): Row => ({
  title: id,
  path: `/app/chat/${id}`,
  badge: true,
  conv: `dm:${id}`,
  ...extra,
})
const section = (id: string, extra: Partial<ChatSection> = {}): ChatSection => ({
  chat_section_uuid: id,
  chat_section_name: id,
  chat_section_rule: "",
  chat_section_only_here: false,
  chat_section_collapsed: false,
  ...extra,
})
const titles = (rows: DesktopChildrenNavType[]) => rows.map((r) => r.title)

describe("layoutSections", () => {
  it("files conversations into custom sections, leaves the rest in Channels and DMs, and puts Starred first unless placed", () => {
    const clients = section("Clients", { chat_section_channels: [{ ch_uuid: "acme" }], chat_section_dms: [{ dm_grouping_id: "priya" }] })
    const out = layoutSections([clients], [ch("starred-one")], [ch("acme"), ch("general")], [dm("priya"), dm("sam")])
    expect(out.sections.map((s) => s.title)).toEqual(["Starred", "Clients"])
    expect(titles(out.sections[1].rows)).toEqual(["acme", "priya"])
    expect(titles(out.channels)).toEqual(["general"])
    expect(titles(out.dms)).toEqual(["sam"])
    expect(titles(out.sections[0].rows)).toEqual(["starred-one"])

    const placed = layoutSections([clients, section("s", { chat_section_rule: "starred" })], [ch("starred-one")], [], [])
    expect(placed.sections.map((s) => s.title)).toEqual(["Clients", "Starred"])
  })

  it("a deleted section's conversations are back where they were: no section, no filing", () => {
    const out = layoutSections([], [], [ch("acme"), ch("general")], [dm("priya")])
    expect(titles(out.channels)).toEqual(["acme", "general"])
    expect(titles(out.dms)).toEqual(["priya"])
  })

  it("Unread follows a message arriving and its read, and shows the row in its own section too", () => {
    const sections = [section("Clients", { chat_section_channels: [{ ch_uuid: "acme" }] }), section("u", { chat_section_rule: "unread" })]
    const quiet = layoutSections(sections, [], [ch("acme"), ch("general")], [dm("priya")])
    expect(titles(quiet.sections[2].rows)).toEqual([])
    // A message arrives in acme and a DM from priya.
    const arrived = layoutSections(sections, [], [ch("acme", { unread_count: 2 }), ch("general")], [dm("priya", { unread_count: 1 })])
    expect(titles(arrived.sections[2].rows)).toEqual(["acme", "priya"])
    expect(titles(arrived.sections[1].rows)).toEqual(["acme"])
    // acme is read: it leaves Unread at once.
    const read = layoutSections(sections, [], [ch("acme", { unread_count: 0 }), ch("general")], [dm("priya", { unread_count: 1 })])
    expect(titles(read.sections[2].rows)).toEqual(["priya"])
    // A muted channel's chatter isn't unread; a mention in it is.
    const muted = layoutSections(sections, [], [ch("acme", { unread_count: 5, muted: true }), ch("general", { unread_count: 3, muted: true, mentions: 1 })], [])
    expect(titles(muted.sections[2].rows)).toEqual(["general"])
  })

  it("Only show here takes a matching row out of its other place while it matches", () => {
    const sections = [section("Clients", { chat_section_channels: [{ ch_uuid: "acme" }] }), section("u", { chat_section_rule: "unread", chat_section_only_here: true })]
    const out = layoutSections(sections, [ch("fav", { unread_count: 1 })], [ch("acme", { unread_count: 1 }), ch("general", { unread_count: 1 }), ch("calm")], [dm("priya", { unread_count: 1 })])
    expect(titles(out.sections[2].rows)).toEqual(["fav", "acme", "general", "priya"])
    expect(titles(out.sections[0].rows)).toEqual([])
    expect(titles(out.sections[1].rows)).toEqual([])
    expect(titles(out.channels)).toEqual(["calm"])
    expect(titles(out.dms)).toEqual([])
  })

  it("External lists rows with someone from outside; Agents lists DMs with bots, not channels", () => {
    const bot = { user_uuid: "b", is_bot: true } as DesktopChildrenNavType["userProfile"]
    const sections = [section("e", { chat_section_rule: "external" }), section("a", { chat_section_rule: "agents" })]
    const out = layoutSections(sections, [], [ch("shared", { external: true }), ch("general")], [dm("guest-group", { external: true }), dm("ai", { userProfile: bot }), dm("sam")])
    expect(titles(out.sections[1].rows)).toEqual(["shared", "guest-group"])
    expect(titles(out.sections[2].rows)).toEqual(["ai"])
    // Rule sections show, they don't file: everything is still in its list.
    expect(titles(out.channels)).toEqual(["shared", "general"])
    expect(titles(out.dms)).toEqual(["guest-group", "ai", "sam"])
  })

  it("hands a list nothing was taken from back as the same array, so its section doesn't draw again", () => {
    const starred = [ch("starred-one")]
    const channels = [ch("acme"), ch("general")]
    const dms = [dm("sam")]
    const none = layoutSections([], starred, channels, dms)
    expect(none.sections[0].rows).toBe(starred)
    expect(none.channels).toBe(channels)
    expect(none.dms).toBe(dms)
    const filed = layoutSections([section("Clients", { chat_section_channels: [{ ch_uuid: "acme" }] })], starred, channels, dms)
    expect(titles(filed.channels)).toEqual(["general"])
    expect(filed.dms).toBe(dms)
    expect(filed.sections[0].rows).toBe(starred)
  })
})
