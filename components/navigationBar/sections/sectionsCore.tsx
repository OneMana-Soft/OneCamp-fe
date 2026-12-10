"use client"

import { useEffect, useState } from "react"
import { lazyChunk } from "@/lib/loadChunk"

/**
 * All of the sidebar sections (slack-02 B1) that the first load carries: the
 * hook that asks for their code. Everything else is ./SectionMenus, one lazy
 * chunk: the layout and the rule sections, the "..." buttons and their menus,
 * the drag and drop, the fold, the sheets and the kit (the sections live in
 * the sidebar's own answer, ./sectionKit). The sidebar asks for it when it
 * mounts, with its own read; a person with sections sees the sidebar's
 * loading rows until both are in, so the first sidebar they see is the laid
 * out one, and a person with none never waits for it. The phone's channel and
 * DM lists ask for it when they mount: its HeldRows holds their rows (each
 * marked with its conversation, data-conv) for the "Move to section" sheet,
 * so the first load carries no held row (main's size ruling, 6 Dec 2026:
 * every /app route carries the sidebar, so it carries only this).
 */

const sections = () => import("./SectionMenus")
const chunk = lazyChunk(sections)
// The chunk once in: undefined while it comes, null if it couldn't (the sidebar then stands without sections).
let code: Awaited<ReturnType<typeof sections>> | null | undefined
const load = () => chunk.use(() => undefined).then((m) => (code = m))

/** The sections' code, asked for when the sidebar or a list mounts (never waiting for idle), and drawn with once in: undefined until then. */
export function useSectionsCode() {
  const [, landed] = useState(false)
  useEffect(() => void load().then(() => landed(true)), [])
  return code
}
