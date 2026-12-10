/**
 * Where a project stands, in one line: what is open, what is late, what is
 * due soon, what is done. Basecamp's answer to "where are we" is a chart
 * people have to learn; counts in words need no learning.
 */

export interface ProjectGlance {
  open: number
  overdue: number
  dueSoon: number
  done: number
}

/** The line itself, or null for a project with no tasks yet. */
export function projectGlanceParts(g: ProjectGlance): { text: string; tone: "default" | "late" }[] | null {
  if (g.open === 0 && g.done === 0) return null
  if (g.open === 0) return [{ text: `All ${g.done} ${g.done === 1 ? "task" : "tasks"} done`, tone: "default" }]
  const parts: { text: string; tone: "default" | "late" }[] = [{ text: `${g.open} open`, tone: "default" }]
  if (g.overdue > 0) parts.push({ text: `${g.overdue} overdue`, tone: "late" })
  if (g.dueSoon > 0) parts.push({ text: `${g.dueSoon} due this week`, tone: "default" })
  if (g.done > 0) parts.push({ text: `${g.done} done`, tone: "default" })
  return parts
}
