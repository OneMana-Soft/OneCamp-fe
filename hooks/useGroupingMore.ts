"use client"

import { useEffect, useState } from "react"
import { lazyChunk } from "@/lib/loadChunk"
import type { Grouping } from "@/lib/tasks/grouping"
import type * as GroupingMore from "@/lib/tasks/groupingMore"

// lib/tasks/groupingMore (grouping by any value, sub-grouping, the groups hidden in a view), fetched the
// first time a list asks for it and kept for the page's life.
const chunk = lazyChunk(() => import("@/lib/tasks/groupingMore"))
let kept: typeof GroupingMore | undefined
const quiet = () => undefined

/**
 * The module once it has come, while the list asks for it: grouped by a value
 * (labels, milestone, a custom field), sub-grouped (`then`), or keeping a
 * view's hidden groups (`key`). Undefined before, or when it doesn't ask.
 */
export function useGroupingMore(by: Grouping, then?: Grouping, key?: string): typeof GroupingMore | undefined {
  const on = !!(then || key) || /^(labels|milestone|field:)/.test(by)
  const [more, setMore] = useState(kept)
  // A list gone before it comes: React drops the update.
  useEffect(() => {
    if (on && !more) void chunk.use(quiet).then((m) => m && setMore((kept = m)))
  }, [on, more])
  return on ? more : undefined
}
