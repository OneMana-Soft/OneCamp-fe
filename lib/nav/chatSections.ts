import type { DesktopChildrenNavType } from "@/types/nav"
import type { ChatSection, ChatSectionRule } from "@/types/chatSection"

export type { ChatSection, ChatSectionRule }

/**
 * A person's own sidebar sections (slack-02 B1), as the sidebar's one read
 * sends them (in order) and the sidebar lays them out. Free on every plan.
 *
 * A custom section holds the channels and DMs the person filed into it. A
 * rule section lists what matches its rule, from the rows the sidebar already
 * has, so it follows live: Unread (anything bold or badged: a message
 * arriving puts it there, reading it takes it out), External (someone from
 * outside the workspace is in it) and Agents (a DM with a bot or an AI
 * agent). Starred is a section too, its rows the person's stars. The API can
 * keep its place on a node of rule "starred", but nothing in the web makes one
 * yet: Starred has no node, stays first and can't be moved, and its fold is the
 * sidebar's cookie.
 *
 * A conversation is in one place: Starred, else the custom section it was
 * filed in, else Channels or Direct messages. A rule section shows it as
 * well, unless the person chose "Only show here" on that rule section: then
 * it shows there alone while it matches.
 *
 * Lazy code (components/navigationBar/sections/SectionMenus, the sections'
 * one chunk): nothing here is in the sidebar's first load, and nothing here
 * takes a module that is (a row's signal comes in as an argument).
 */

/** A row's unread signal, as the sidebar draws it (lib/nav/sidebarSignal's rowSignal, handed in). */
export type RowSignal = (r: DesktopChildrenNavType) => { unread: boolean; badge?: string }

/**
 * What a channel's or a DM's row is about: its conversation, as
 * "channel:<uuid>" or "dm:<grouping id>" (what a section files it by), and
 * whether someone from outside the workspace is in it (the External section).
 * The rows carry neither (they ride every page's first load): the sections'
 * chunk finds it by the row's path, from the sidebar's lists.
 */
export interface RowAbout {
  conv: string
  external: boolean
}

/** A row's RowAbout; undefined for a row that is no conversation (a starred doc or board). */
export type RowAboutOf = (r: DesktopChildrenNavType) => RowAbout | undefined

/** What a rule section is called; a custom one says its own name. */
export const RULE_TITLES: Record<Exclude<ChatSectionRule, "">, string> = {
  unread: "Unread",
  external: "External",
  agents: "Agents",
  starred: "Starred",
}

export const sectionTitle = (s: ChatSection) => (s.chat_section_rule ? RULE_TITLES[s.chat_section_rule] : s.chat_section_name)

type Rule = "unread" | "external" | "agents"
const matchers = (signal: RowSignal, about: RowAboutOf): Record<Rule, (r: DesktopChildrenNavType) => boolean> => ({
  unread: (r) => {
    const s = signal(r)
    return s.unread || !!s.badge
  },
  external: (r) => !!about(r)?.external,
  agents: (r) => !!about(r)?.conv.startsWith("dm:") && !!r.userProfile?.is_bot,
})

// A list nothing was taken from keeps its array (the caller's, held by
// lib/ui/stableRows), so its section draws again only when it changed.
const kept = <T,>(all: readonly T[], rest: T[]) => (rest.length === all.length ? (all as T[]) : rest)

export interface LaidSection {
  section: ChatSection
  title: string
  rows: DesktopChildrenNavType[]
}

export interface SidebarLayout {
  /** The person's sections in their order, Starred among them. */
  sections: LaidSection[]
  /** Channels and DMs in no section. */
  channels: DesktopChildrenNavType[]
  dms: DesktopChildrenNavType[]
}

/** Starred's place while it has no node of its own (always, today: nothing in the web makes one): first. */
export const STARRED_DEFAULT: ChatSection = {
  chat_section_uuid: "",
  chat_section_name: "",
  chat_section_rule: "starred",
  chat_section_only_here: false,
  chat_section_collapsed: false,
}

/**
 * Lays the sidebar out: sections in order (Starred first, unless a node of
 * rule "starred" places it: none does yet), each with its rows; the rest stay in Channels and DMs.
 * starred are the Starred rows (starred channels first, then docs and
 * boards), channels every other channel A to Z, dms the conversations as
 * listed; signal a row's unread signal (Unread follows it), about what a
 * row is about (its conversation; External). Pure.
 */
export function layoutSections(
  sections: readonly ChatSection[],
  starred: readonly DesktopChildrenNavType[],
  channels: readonly DesktopChildrenNavType[],
  dms: readonly DesktopChildrenNavType[],
  signal: RowSignal,
  about: RowAboutOf,
): SidebarLayout {
  const matches = matchers(signal, about)
  const list = sections.some((s) => s.chat_section_rule === "starred") ? [...sections] : [STARRED_DEFAULT, ...sections]
  const filed = new Map<string, string>()
  for (const s of list) {
    if (s.chat_section_rule) continue
    for (const c of s.chat_section_channels ?? []) if (!filed.has(`channel:${c.ch_uuid}`)) filed.set(`channel:${c.ch_uuid}`, s.chat_section_uuid)
    for (const d of s.chat_section_dms ?? []) if (!filed.has(`dm:${d.dm_grouping_id}`)) filed.set(`dm:${d.dm_grouping_id}`, s.chat_section_uuid)
  }
  const conversations = [...starred.filter((r) => about(r)), ...channels, ...dms]
  // A row that matches an "only show here" rule shows in rule sections alone.
  const onlyRules = list.filter((s) => s.chat_section_only_here && s.chat_section_rule in matches)
  const elsewhere = (r: DesktopChildrenNavType) => onlyRules.some((s) => matches[s.chat_section_rule as Rule](r))

  const rowsOf = new Map<string, DesktopChildrenNavType[]>()
  const into = (id: string, r: DesktopChildrenNavType) => {
    const rows = rowsOf.get(id)
    if (rows) rows.push(r)
    else rowsOf.set(id, [r])
  }
  const restChannels: DesktopChildrenNavType[] = []
  const restDms: DesktopChildrenNavType[] = []
  for (const r of [...channels, ...dms]) {
    const key = about(r)?.conv ?? ""
    const home = key ? filed.get(key) : undefined
    if (elsewhere(r)) continue
    if (home) into(home, r)
    else if (key.startsWith("dm:")) restDms.push(r)
    else restChannels.push(r)
  }
  const laid: LaidSection[] = list.map((s) => {
    const rule = s.chat_section_rule
    let rows: DesktopChildrenNavType[]
    if (rule === "starred") rows = kept(starred, starred.filter((r) => !elsewhere(r)))
    else if (rule) rows = conversations.filter(matches[rule])
    else rows = rowsOf.get(s.chat_section_uuid) ?? []
    return { section: s, title: sectionTitle(s), rows }
  })
  return { sections: laid, channels: kept(channels, restChannels), dms: kept(dms, restDms) }
}
