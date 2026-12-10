// A people cell's ids, in a module of its own: editLocks (lazyParts LocksPart)
// and applyRules (lazyParts RulesPart) are each a chunk of their own, so
// neither imports the other for this.

/** The people a cell names, by id in lower case, as the server reads them (RowQuery idsOf, a row rule's assignees). */
export const peopleIds = (v: unknown): string[] => {
  if (Array.isArray(v)) return v.flatMap(peopleIds)
  const id = v && typeof v === "object" ? (v as { id?: unknown }).id : v
  return typeof id === "string" && id ? [id.toLowerCase()] : []
}
