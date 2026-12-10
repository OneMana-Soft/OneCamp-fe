// Customers and their requests (linear-25), as the server answers them
// (business/Customer): a customer is a row of the workspace's Customers table;
// a request keeps what a customer asked, in their words, where a member read
// it, and links it to a task. Revenue comes only to the people money is for (a
// workspace admin, or an admin of the task's project): it is left out of every
// answer to anyone else, so the web never decides who sees it.

import axiosInstance, { OWN_ERRORS } from "@/lib/axiosInstance"

export interface Customer {
  id: string
  name: string
  domain?: string
  tier?: string
  /** Set for the people money is for only. */
  revenue?: number
}

/** How many customers asked for a task (each once), in how many requests, and, for the people money is for, their revenue. */
export interface Demand {
  customers: number
  requests: number
  revenue?: number
}

/**
 * Where a request was quoted from: a channel message, a chat message, a comment (a client's among them), a mail in
 * the person's own Mail, or a form's answer (a table's row). The server reads each by its own rule.
 */
export type SourceKind = "message" | "chat" | "comment" | "mail" | "table_row"

/** "from a message", "from a mail": a request's way back, in words. */
export const SOURCE_WORDS: Record<SourceKind, string> = {
  message: "from a message",
  chat: "from a message",
  comment: "from a comment",
  mail: "from a mail",
  // A row of any table: a form's answer is one, but a request doesn't say which table, or whether a form wrote it.
  table_row: "from a table row",
}

export interface RequestSource {
  kind: SourceKind
  id: string
  /** The source's path in the app. */
  link?: string
  /** Where it came from, in words, when the entry point knows more than its kind ("from a row in Customers"); never sent. */
  words?: string
}

/** A message or a comment as its menu knows it: the dialog makes it a source (messageSource), so a conversation's first load carries none of this. */
export interface MessageRef {
  postUUID?: string
  chatMessageID?: string
  commentUUID?: string
  link?: string | null
}

/** A message's or a comment's source: a comment first (a reply or a task's comment), then a channel message, then a chat message. */
export function messageSource(m: MessageRef): RequestSource | null {
  const link = m.link || undefined
  if (m.commentUUID) return { kind: "comment", id: m.commentUUID, link }
  if (m.postUUID) return { kind: "message", id: m.postUUID, link }
  if (m.chatMessageID) return { kind: "chat", id: m.chatMessageID, link }
  return null
}

/** A mail's source: its id names its owner (the person adding it) and the conversation, as the server names a mail; its link opens it in Mail. */
export function mailSource(owner: string, thread: string): RequestSource {
  return { kind: "mail", id: `${owner.toLowerCase()}:${thread}`, link: `/app/mail?thread=${encodeURIComponent(thread)}` }
}

export interface CustomerRequest {
  id: string
  customer: Customer
  quote: string
  source_kind?: SourceKind
  /** Left out when the reader can't open the source. */
  source_link?: string
  added_by?: string
  added_at: string
  can_remove: boolean
}

export interface TaskRequests {
  requests: CustomerRequest[]
  demand: Demand
  /** After an add: the request it added (or brought back), for Undo. */
  added?: string
}

export const taskRequestsPath = (taskUUID: string) => `/task/${taskUUID}/requests`

/** The workspace's customers whose name or domain holds q. */
export async function listCustomers(q = ""): Promise<Customer[]> {
  const res = await axiosInstance.get<{ customers: Customer[] }>("/customers", { ...OWN_ERRORS, params: q ? { q } : undefined })
  return res.data.customers ?? []
}

/** What a request adds: the task, a listed customer or a new one, the quote and its source. */
export interface NewRequest {
  taskUUID: string
  customerID?: string
  newCustomer?: { name: string; domain?: string }
  quote: string
  source?: RequestSource
}

/** Adds a request, and answers the task's requests as they read now. */
export async function addRequest(r: NewRequest): Promise<TaskRequests> {
  const res = await axiosInstance.post<TaskRequests>(
    "/customers/requests",
    {
      task_uuid: r.taskUUID,
      customer_id: r.customerID ?? "",
      new_customer: r.newCustomer,
      quote: r.quote,
      source_kind: r.source?.kind ?? "",
      source_id: r.source?.id ?? "",
      source_link: r.source?.link ?? "",
    },
    OWN_ERRORS,
  )
  demandChanged()
  return res.data
}

/** Takes a request off its task (the server keeps it, stamped with who). */
export async function removeRequest(taskUUID: string, id: string): Promise<TaskRequests> {
  const res = await axiosInstance.post<TaskRequests>(`${taskRequestsPath(taskUUID)}/delete`, { id }, OWN_ERRORS)
  demandChanged()
  return res.data
}

/** The window event an add or a removal sends, so the lists' counts (components/customers/demandChip) are read again. */
export const DEMAND_CHANGED = "customers:demand"
const demandChanged = () => window.dispatchEvent(new Event(DEMAND_CHANGED))

/** How many customers asked for each of tasks (at most 500) the reader can see; a task nobody asked for is left out. */
export async function readDemand(tasks: string[]): Promise<Record<string, Demand>> {
  if (tasks.length === 0) return {}
  const res = await axiosInstance.post<{ demand: Record<string, Demand> }>("/customers/demand", { tasks: tasks.slice(0, 500) }, OWN_ERRORS)
  return res.data.demand ?? {}
}

/**
 * Revenue in words: whole units, thousands as k and millions as M, with no currency sign. The answers don't carry the
 * Revenue column's currency (an admin may change it), and a wrong sign is worse than none.
 */
export function revenueWords(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1).replace(/\.0$/, "")}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 10_000 ? 0 : 1).replace(/\.0$/, "")}k`
  return `${Math.round(n)}`
}

/** "3 customers" or "1 customer". */
export function customersWords(n: number): string {
  return `${n} ${n === 1 ? "customer" : "customers"}`
}
