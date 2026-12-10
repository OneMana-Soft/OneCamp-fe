"use client"

import { useMemo, useState } from "react"
import { Loader2, Search } from "@/lib/icons"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { useFetch } from "@/hooks/useFetch"
import { useSearchPicks } from "@/hooks/useSearchPicks"
import { OWN_ERRORS } from "@/lib/axiosInstance"
import { hitRef } from "@/lib/search/hitRef"
import { cn } from "@/lib/utils/helpers/cn"
import { safeLink, TAB_NOUN, tabCalls, type ConversationTabs, type NewTab, type TabbedRef, type TabKind } from "@/lib/conversation/tabs"
import { GetEndpointUrl } from "@/services/endPoints"
import type { DataTable } from "@/services/tableService"
import { TabMark } from "./TabMark"
import type { useTabs } from "./useTabs"

/** What the picker offers from the workspace search: the kinds a tab shows live. */
const SEARCHED: readonly TabKind[] = ["doc", "board", "project"]

interface Pick {
  kind: Exclude<TabKind, "link">
  id: string
  title: string
}

/**
 * Adds a tab (chat B16): find a doc, whiteboard or project with the workspace
 * search (only what the reader can open; asked once typing rests, as every
 * picker asks it), or a table among the reader's own tables, or give a link
 * and its name. A dialog on a computer and a sheet on a phone, its actions
 * pinned at its foot. Whatever is already a tab says so.
 */
export function TabPicker({
  conversation,
  tabs,
  run,
  onClose,
  onAdded,
}: {
  conversation: TabbedRef
  tabs: ConversationTabs
  run: ReturnType<typeof useTabs>["run"]
  onClose: () => void
  onAdded: (id: string | null) => void
}) {
  const [mode, setMode] = useState<"find" | "link">("find")
  const [query, setQuery] = useState("")
  const [url, setUrl] = useState("")
  const [label, setLabel] = useState("")
  const [adding, setAdding] = useState(false)

  const found = useSearchPicks(query, (r) => {
    const hit = hitRef(r)
    return hit && (SEARCHED as readonly string[]).includes(hit.kind) ? ({ kind: hit.kind, id: hit.id, title: hit.title } as Pick) : null
  })
  // The reader's own tables (the workspace search holds none), read once the picker opens.
  const tableList = useFetch<{ data: DataTable[] }>(mode === "find" ? GetEndpointUrl.GetTables : "", undefined, undefined, OWN_ERRORS)
  const q = query.trim().toLowerCase()
  const tables = useMemo<Pick[]>(
    () => (q ? (tableList.data?.data ?? []).filter((t) => t.name.toLowerCase().includes(q)).slice(0, 5).map((t) => ({ kind: "table", id: t.id, title: t.name })) : []),
    [q, tableList.data],
  )
  const picks = [...found.items, ...tables]
  const held = new Set(tabs.tabs.map((t) => `${t.kind}:${t.item_id ?? ""}`))
  const link = safeLink(url.trim())

  const add = async (tab: NewTab) => {
    setAdding(true)
    const before = new Set(tabs.tabs.map((t) => t.id))
    const next = await run("add the tab", () => tabCalls.add(conversation, tab))
    setAdding(false)
    if (!next) return
    const made = next.tabs.find((t) => !before.has(t.id))
    onClose()
    onAdded(made && made.kind !== "link" ? made.id : null)
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>Add a tab</DialogTitle>
          <DialogDescription>Pin a doc, whiteboard, table, project or link here. Everyone sees it live; only people who can open it see what it is.</DialogDescription>
        </DialogHeader>
        <div role="radiogroup" aria-label="What to add" className="flex gap-1 rounded-lg bg-sunken p-0.5">
          {(["find", "link"] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={mode === m}
              onClick={() => setMode(m)}
              aria-label={m === "find" ? "Find a doc, whiteboard, table or project" : "Add a link"}
              className="h-7 flex-1 rounded-md text-ui-sm text-ink-2 transition-colors aria-checked:bg-raised aria-checked:text-ink aria-checked:shadow-e1 focus-visible:outline-2 focus-visible:outline-ring"
            >
              {/* Short, so each fits its pill at 390; the description above names the kinds. */}
              {m === "find" ? "Find" : "Link"}
            </button>
          ))}
        </div>
        {mode === "find" ? (
          <div className="flex min-h-[220px] flex-col gap-2">
            <div className="flex items-center gap-2 rounded-md border border-line px-2.5">
              <Search className="size-4 shrink-0 text-ink-3" aria-hidden="true" />
              <Input dense autoFocus aria-label="Search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by name…" className="h-9 border-0 p-0 shadow-none focus-visible:ring-0" />
            </div>
            <ul role="listbox" aria-label="Found" className="max-h-[300px] overflow-y-auto">
              {picks.map((p) => {
                const already = held.has(`${p.kind}:${p.id.toLowerCase()}`)
                return (
                  <li key={`${p.kind}:${p.id}`} role="option" aria-selected={false} aria-disabled={already || adding}>
                    <button
                      type="button"
                      disabled={already || adding}
                      onClick={() => void add({ kind: p.kind, item_id: p.id })}
                      className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-ui-sm text-ink hover:bg-hover focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-60"
                    >
                      <TabMark tab={{ kind: p.kind }} />
                      <span className="min-w-0 flex-1 truncate">{p.title}</span>
                      <span className="shrink-0 text-meta text-ink-3">{already ? "Already a tab" : TAB_NOUN[p.kind]}</span>
                    </button>
                  </li>
                )
              })}
            </ul>
            <p aria-live="polite" className={cn("text-center text-meta text-ink-3", picks.length > 0 && "sr-only")}>
              {found.searching ? (
                <span className="inline-flex items-center gap-1.5">
                  <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> Searching…
                </span>
              ) : found.failed ? (
                <button type="button" className="underline" onClick={found.retry}>
                  Search didn&apos;t answer. Try again
                </button>
              ) : q ? (
                picks.length ? `${picks.length} found` : "Nothing you can open matches that."
              ) : (
                "Type to find what to pin."
              )}
            </p>
          </div>
        ) : (
          <form
            id="tab-link"
            className="flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              if (link) void add({ kind: "link", url: link, label: label.trim() || undefined })
            }}
          >
            <Input autoFocus aria-label="Link" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" />
            <Input aria-label="Name (optional)" value={label} maxLength={80} onChange={(e) => setLabel(e.target.value)} placeholder="Name (optional)" />
            <p className="text-meta text-ink-3">A link opens in a new window.</p>
          </form>
        )}
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          {mode === "link" ? (
            <Button type="submit" form="tab-link" disabled={!link || adding}>
              Add link
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
