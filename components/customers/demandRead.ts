"use client"

// A project's views ask how many customers asked for their tasks (linear-25):
// a page of tasks at a time, in the counts' own chunk (components/customers/
// demandChip), fetched once the view has drawn its tasks; only a member's
// (hooks/useIsMember, read in that chunk) is ever asked for. The view keeps
// the answer in its state and hands it to its rows and cards by context
// (components/customers/demandSlot), so its first load carries only this
// loader: not the asking, and not the member rule's hook.

import { lazyPart } from "@/lib/lazy/lazyPart"
import type { DemandReadProps } from "@/components/customers/demandChip"

/** Draws nothing: asks for its tasks' counts once its chunk comes and hands the view up (null for anyone else, or with no tasks). */
export const DemandRead = lazyPart<DemandReadProps>(() => import("@/components/customers/demandChip").then((m) => m.DemandRead)).Part
