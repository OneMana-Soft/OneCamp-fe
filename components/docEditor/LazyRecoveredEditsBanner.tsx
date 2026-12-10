"use client"

import { useEffect, type ComponentProps } from "react"

import type { RecoveredEditsBanner } from "@/components/docEditor/RecoveredEditsBanner"
import type { RecoveredEdits } from "@/hooks/useCollaborationProvider"
import { lazyPart } from "@/lib/lazy/lazyPart"
import { whenIdle } from "@/lib/whenIdle"

type Props = ComponentProps<typeof RecoveredEditsBanner>

const banner = lazyPart<Props>(() => import("@/components/docEditor/RecoveredEditsBanner").then((m) => m.RecoveredEditsBanner))

/**
 * Recovered edits' banner, as a chunk of its own: it shows only when the doc
 * changed while the tab was away, so opening a doc doesn't carry it. Its code
 * comes once the page is idle, to be in before it is needed, since nothing
 * else keeps the edits it offers; a code that couldn't come tries again when
 * the browser is back online (lib/lazy/lazyPart).
 */
export function LazyRecoveredEditsBanner({ recovered, ...rest }: Omit<Props, "recovered"> & { recovered: RecoveredEdits | null }) {
  useEffect(() => whenIdle(() => void banner.warm()), [])
  return recovered ? <banner.Part recovered={recovered} {...rest} /> : null
}
