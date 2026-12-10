"use client"

import { useState } from "react"
import { useComposerTarget } from "@/components/conversation/ComposerHost"
import { tabbedRef } from "@/lib/conversation/tabs"
import { isThread } from "@/lib/conversation/types"
import { lazyPart } from "@/lib/lazy/lazyPart"
import { TabStrip } from "./TabStrip"

// An open tab's view (a doc, a board, a table) comes with its opening.
const TabPanel = lazyPart(() => import("./TabPanel").then((m) => m.TabPanel)).Part

/**
 * A channel's or a group DM's body with its tabs (chat B16): the strip under
 * the header (Messages first), and the open tab in the messages' place. The
 * messages and the composer stay mounted while a tab is open, hidden, so
 * coming back to Messages keeps the place, the draft and the live list.
 *
 * The messages and the composer are what follows this part in the body
 * (TabbedBody is placed first): an open tab hides them by a rule on this
 * part's own box ("[&~*]:hidden!", every later sibling), so they are never
 * wrapped or moved, and the first load holds no state for them. The box is
 * "contents", so the strip and the panel lay out as the body's own children.
 */
export function TabsAndPanel({ phone = false }: { phone?: boolean }) {
  const target = useComposerTarget()
  const conversation = target && !isThread(target) ? tabbedRef(target) : null
  const [open, setOpen] = useState<string | null>(null)
  if (!conversation) return null
  return (
    <div data-tabs="" className={open ? "contents [&~*]:hidden!" : "contents"}>
      <TabStrip conversation={conversation} open={open} onOpen={setOpen} phone={phone} />
      {open ? <TabPanel conversation={conversation} tabId={open} onClose={() => setOpen(null)} phone={phone} /> : null}
    </div>
  )
}
