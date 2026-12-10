/**
 * Each board column's total, from the board's answer (PROJ-BUG-8). The server
 * counts every column over the same filters as its cards: a category's own
 * tasks under its key (todo, inProgress, done…), and each custom status's under
 * its id, as lib/taskStatus columnsByStatus splits them. A server without those
 * counts sends only the closed categories' totals, which stand for Done and
 * Cancelled as they always have.
 */
export function columnTotals(
  counts: Record<string, number> | undefined,
  closed: { done?: number; canceled?: number },
): Record<string, number | undefined> {
  return counts ?? { done: closed.done, canceled: closed.canceled }
}
