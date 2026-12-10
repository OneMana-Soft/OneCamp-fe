"use client"

import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react"
import { useSearchParams } from "next/navigation"
import { ChevronDown, ExternalLink, MessageSquare, Plus } from "@/lib/icons"
import { WithTooltip } from "@/components/common/withTooltip"
import { useInSplitPane } from "@/hooks/useLinkTarget"
import { lazyPart } from "@/lib/lazy/lazyPart"
import { cn } from "@/lib/utils/helpers/cn"
import { safeLink, TAB_PARAM, tabName, type TabbedRef } from "@/lib/conversation/tabs"
import { TabMark } from "./TabMark"
import { TabMenu } from "./TabMenu"
import { useTabs } from "./useTabs"

// The picker comes when "+" is first pressed: its search and the tables list with it.
const TabPicker = lazyPart(() => import("./TabPicker").then((m) => m.TabPicker)).Part

const TAB =
  "group/tab relative inline-flex h-7 max-w-[220px] shrink-0 snap-start items-center gap-1.5 rounded-md px-2.5 text-ui-sm text-ink-2 transition-colors hover:bg-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring aria-selected:bg-raised aria-selected:text-ink aria-selected:shadow-e1"

/** The tab named in the address, on the conversation's own page only (a pane beside has no address of its own). */
function useAddressTab(): [string | null, (id: string | null) => void] {
  const inPane = useInSplitPane()
  const params = useSearchParams()
  const named = inPane ? null : params?.get(TAB_PARAM) || null
  const write = useCallback(
    (id: string | null) => {
      if (inPane || typeof window === "undefined") return
      const url = new URL(window.location.href)
      if (id) url.searchParams.set(TAB_PARAM, id)
      else url.searchParams.delete(TAB_PARAM)
      window.history.replaceState(window.history.state, "", url)
    },
    [inPane],
  )
  return [named, write]
}

/**
 * The tabs of a channel or a group DM (chat B16), under its header: Messages
 * first, then each pinned item, then "+" for whoever may add one. Selecting a
 * tab shows it in the messages' place (TabbedBody); a link opens in a new
 * window. The open tab has a menu: open in full, rename, move, remove, as the
 * reader may; a link, which never opens here, has the same menu beside it
 * (slack-new-canvases: it had none, so no one could rename, move or remove
 * one). On a phone the strip scrolls sideways and its menus are sheets.
 * Until its answer the strip holds its room, as TabbedBody held it while this
 * code came, so the messages never move when it lands; it shows only when
 * there is a tab or the reader may add one, and otherwise gives the room back.
 */
export function TabStrip({ conversation, open, onOpen, phone }: { conversation: TabbedRef; open: string | null; onOpen: (id: string | null) => void; phone: boolean }) {
  const { tabs, failed, run } = useTabs(conversation)
  const [named, writeAddress] = useAddressTab()
  const [picking, setPicking] = useState(false)
  const listRef = useRef<HTMLDivElement>(null)
  const list = tabs?.tabs

  // The address names the tab to show (a link to it, a line's "Open"); a tab
  // that's gone, or a link, shows Messages.
  useEffect(() => {
    if (!list) return
    if (named) onOpen(list.some((t) => t.id === named && t.kind !== "link") ? named : null)
    else if (open && !list.some((t) => t.id === open)) onOpen(null)
    // Only the address and the tabs decide here; a choice writes both itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [named, list])

  const choose = useCallback(
    (id: string | null) => {
      onOpen(id)
      writeAddress(id)
    },
    [onOpen, writeAddress],
  )

  // Arrows walk the tabs, Home and End go to the ends (the WAI tabs pattern).
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return
    const items = Array.from(listRef.current?.querySelectorAll<HTMLElement>('[role="tab"]') ?? [])
    const at = items.indexOf(document.activeElement as HTMLElement)
    if (at < 0) return
    e.preventDefault()
    const next = e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : (at + (e.key === "ArrowRight" ? 1 : -1) + items.length) % items.length
    items[next]?.focus()
  }

  if (!tabs && !failed) return <div aria-hidden="true" className="h-10 shrink-0 border-b border-line bg-sheet" />
  // An answer with no list (a server older than the tabs) shows nothing, as none does.
  if (!tabs || !list || (list.length === 0 && !tabs.can_add)) return null
  const full = tabs.tabs.length >= tabs.max

  return (
    <div
      data-conversation-tabs=""
      className={cn(
        "flex h-10 shrink-0 items-center gap-1 border-b border-line bg-sheet",
        phone ? "snap-x overflow-x-auto px-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" : "overflow-x-auto px-4 [scrollbar-width:thin]",
      )}
    >
      <div ref={listRef} role="tablist" aria-label="Conversation tabs" className="flex items-center gap-1" onKeyDown={onKeyDown}>
        <button type="button" role="tab" aria-selected={open === null} tabIndex={open === null ? 0 : -1} className={TAB} onClick={() => choose(null)}>
          <MessageSquare className="size-3.5 shrink-0 text-brand" aria-hidden="true" />
          Messages
        </button>
        {tabs.tabs.map((tab) => {
          const name = tabName(tab)
          // Its menu, on the server's word for this reader (rename and remove: can_change; move: can_add).
          const managed = tab.can_change || tabs.can_add
          // The open tab's joins it as one pill; a link's (a link never opens here) stands beside it.
          const options = (joined: boolean) => (
            <TabMenu conversation={conversation} tab={tab} tabs={tabs} run={run} onRemoved={joined ? () => choose(null) : undefined}>
              <button
                type="button"
                aria-label={`${name} tab options`}
                className={cn(
                  "inline-flex h-7 items-center px-1 text-ink-3 hover:text-ink focus-visible:outline-2 focus-visible:outline-ring",
                  joined ? "rounded-r-md bg-raised shadow-e1" : "rounded-md transition-colors hover:bg-hover data-[state=open]:bg-hover data-[state=open]:text-ink",
                )}
              >
                <ChevronDown className="size-3.5" aria-hidden="true" />
              </button>
            </TabMenu>
          )
          if (tab.kind === "link") {
            const href = safeLink(tab.url)
            return (
              <span key={tab.id} className="inline-flex shrink-0 items-center">
                <a role="tab" aria-selected={false} tabIndex={-1} data-tab-id={tab.id} href={href || undefined} target="_blank" rel="noopener noreferrer" className={TAB} title={tab.url}>
                  <TabMark tab={tab} />
                  <span className="truncate">{name}</span>
                  <ExternalLink className="size-3 shrink-0 text-ink-3" aria-label="opens in a new window" />
                </a>
                {managed ? options(false) : null}
              </span>
            )
          }
          const selected = open === tab.id
          return (
            <span key={tab.id} className="inline-flex shrink-0 items-center">
              <button type="button" role="tab" aria-selected={selected} tabIndex={selected ? 0 : -1} data-tab-id={tab.id} className={cn(TAB, selected && managed && "rounded-r-none pr-1.5")} onClick={() => choose(tab.id)}>
                <TabMark tab={tab} />
                <span className={cn("truncate", tab.locked && "italic text-ink-3")}>{name}</span>
              </button>
              {selected && managed ? options(true) : null}
            </span>
          )
        })}
      </div>
      {tabs.can_add ? (
        <WithTooltip label={full ? `This conversation has ${tabs.max} tabs, the most it holds` : "Add a tab"}>
          <button
            type="button"
            aria-label="Add a tab"
            disabled={full}
            onClick={() => setPicking(true)}
            className="ml-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-md text-ink-3 transition-colors hover:bg-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50"
          >
            <Plus className="size-4" aria-hidden="true" />
          </button>
        </WithTooltip>
      ) : null}
      {picking ? <TabPicker conversation={conversation} tabs={tabs} run={run} onClose={() => setPicking(false)} onAdded={(id) => choose(id)} /> : null}
    </div>
  )
}
