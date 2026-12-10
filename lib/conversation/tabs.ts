import axiosInstance, { OWN_ERRORS } from "@/lib/axiosInstance"
import { tabsKey as keyOf } from "@/lib/conversation/tabsKey"
import type { ConversationRef } from "@/lib/conversation/types"
import { tablePath } from "@/lib/tables/route"
import { app_board_path, app_doc_path, app_project_path } from "@/types/paths"

/**
 * Conversation tabs (chat B16; business/ConversationTab): a doc, a
 * whiteboard, a table, a project's list or board, or a link, pinned beside a
 * channel's or a group DM's messages and shown live there by the item's own
 * view. Whoever may pin a message there adds and reorders tabs; the adder and
 * the conversation's admins rename and remove them. A reader who can't open
 * an item gets a locked tab: the server sends neither its title nor the tab's
 * own name. A conversation holds up to 20. Read and changed at
 * /conversations/{kind}/{id}/tabs.
 *
 * Only the chat screens reach this file, never services/endPoints.ts.
 */

/** The kinds of item a tab holds, as the server names them. */
export type TabKind = "doc" | "board" | "table" | "project" | "link"

/** One tab as the reader sees it: title, label and url are empty on a locked tab. */
export interface ConversationTab {
  id: string
  kind: TabKind
  item_id?: string
  title?: string
  label?: string
  url?: string
  locked?: boolean
  gone?: boolean
  added_by?: string
  added_at?: string
  /** Whether the reader may rename and remove it. */
  can_change: boolean
}

/** A conversation's tabs in order, and whether the reader may add (and reorder) them. */
export interface ConversationTabs {
  tabs: ConversationTab[]
  can_add: boolean
  max: number
}

/** The conversations that hold tabs. */
export type TabbedRef = Extract<ConversationRef, { kind: "channel" | "group" }>

/** The conversation tabs belong to, or null for one that holds none (a DM). Pure. */
export function tabbedRef(ref: ConversationRef | null | undefined): TabbedRef | null {
  return ref && (ref.kind === "channel" || ref.kind === "group") && ref.id ? (ref as TabbedRef) : null
}

/** The key a conversation's tabs are read and cached under. Pure. */
export function tabsKey(ref: TabbedRef): string {
  return keyOf(ref.kind, ref.id)
}

/** The search parameter the open tab is named by (Messages when absent). */
export const TAB_PARAM = "tab"

/** What each kind is called, and in a sentence. */
export const TAB_NOUN: Record<TabKind, string> = {
  doc: "Doc",
  board: "Whiteboard",
  table: "Table",
  project: "Project",
  link: "Link",
}

/** The tab's name on its button: its title, or what it is when there's none to show. Pure. */
export function tabName(tab: ConversationTab): string {
  if (tab.locked) return `Private ${TAB_NOUN[tab.kind].toLowerCase()}`
  if (tab.gone) return `Deleted ${TAB_NOUN[tab.kind].toLowerCase()}`
  return tab.title?.trim() || TAB_NOUN[tab.kind]
}

/** Where "Open in full" goes: the item's own page, or the link. "" when there's nowhere. Pure. */
export function tabHref(tab: Pick<ConversationTab, "kind" | "item_id" | "url">): string {
  const id = tab.item_id ? encodeURIComponent(tab.item_id) : ""
  switch (tab.kind) {
    case "doc":
      return id ? `${app_doc_path}/${id}` : ""
    case "board":
      return id ? `${app_board_path}/${id}` : ""
    case "project":
      return id ? `${app_project_path}/${id}` : ""
    case "table":
      return tab.item_id ? tablePath(tab.item_id) : ""
    case "link":
      return safeLink(tab.url)
  }
}

/** A link a tab may open: http(s) only, else "". Pure. */
export function safeLink(raw: string | undefined): string {
  if (!raw) return ""
  try {
    const u = new URL(raw)
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : ""
  } catch {
    return ""
  }
}

/** The ids in order after moving the tab at `from` by `by` places (clamped). Pure. */
export function movedIds(tabs: readonly ConversationTab[], id: string, by: number): string[] {
  const ids = tabs.map((t) => t.id)
  const from = ids.indexOf(id)
  if (from < 0) return ids
  const to = Math.max(0, Math.min(ids.length - 1, from + by))
  if (to === from) return ids
  ids.splice(from, 1)
  ids.splice(to, 0, id)
  return ids
}

/** A tab to add: an item by its kind and id, or a link and its name. */
export type NewTab = { kind: Exclude<TabKind, "link">; item_id: string; label?: string } | { kind: "link"; url: string; label?: string }

/** The calls; each answers the tabs as they are now. A refusal says why (apiErrorMessage). */
export const tabCalls = {
  add: async (ref: TabbedRef, tab: NewTab) => (await axiosInstance.post<{ data: ConversationTabs }>(tabsKey(ref), tab, OWN_ERRORS)).data.data,
  rename: async (ref: TabbedRef, id: string, label: string) =>
    (await axiosInstance.patch<{ data: ConversationTabs }>(`${tabsKey(ref)}/${encodeURIComponent(id)}`, { label }, OWN_ERRORS)).data.data,
  remove: async (ref: TabbedRef, id: string) =>
    (await axiosInstance.delete<{ data: ConversationTabs }>(`${tabsKey(ref)}/${encodeURIComponent(id)}`, OWN_ERRORS)).data.data,
  order: async (ref: TabbedRef, ids: string[]) => (await axiosInstance.post<{ data: ConversationTabs }>(`${tabsKey(ref)}/order`, { ids }, OWN_ERRORS)).data.data,
}
