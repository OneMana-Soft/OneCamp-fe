// The "On this page" rail of a long admin section: its cards from the settings
// map, once each, plus sections only the rail names. lib/adminSections.ts is
// on every first screen (the shell imports it), so those live here, loaded by
// the admin page alone.

export type Jump = { id: string; label: string }

/** Sections only the rail names, each after the jump its key names. */
const RAIL_ONLY: Record<string, { title: string; id: string }> = {
  "general-channels": { title: "Quiet channels", id: "general-quiet-channels" },
  "general-read-receipts": { title: "Joins and leaves", id: "general-join-lines" },
  "general-join-lines": { title: "Link previews", id: "general-link-previews" },
}

/** The rail's jumps: the cards, once each, with the rail-only sections in place. */
export function railJumps(cards: { title: string; id: string }[]) {
  const out = new Map<string, Jump>()
  for (const c of cards)
    for (let j = c; j && !out.has(j.id); j = RAIL_ONLY[j.id]) out.set(j.id, { id: j.id, label: j.title })
  return [...out.values()]
}
