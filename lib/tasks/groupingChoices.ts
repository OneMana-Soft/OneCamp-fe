/**
 * The groupings by a value a list offers besides lib/tasks/grouping's
 * GROUPINGS (linear-30): Display lists them, lib/tasks/groupingMore groups by
 * them. Both are lazy, so a list's first load carries none of this.
 */
import type { Grouping } from "@/lib/tasks/grouping"
import type { TaskField } from "@/lib/tasks/fields"

export const VALUE_GROUPINGS: { value: Grouping; label: string }[] = [
  { value: "labels", label: "Labels" },
  { value: "milestone", label: "Milestone" },
]

/** The custom fields a list may group by: those with discrete values. */
export const GROUPABLE_FIELDS: readonly TaskField["type"][] = ["select", "multi_select", "person", "checkbox"]
