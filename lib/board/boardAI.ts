// The board AI's words, one copy for every place that asks it: Ask AI's panel and a mind map's Expand with AI.

/** What a person reads when the AI answered with nothing usable. */
export const AI_NO_RESULT = "The AI could not produce a result. Try rephrasing."

/** A theme Cluster found, by the ids of the texts it groups. */
export type BoardTheme = { theme: string; item_ids: readonly string[] }

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim()

/**
 * What Draft tasks sends: each theme's notes under it ("## <theme>", then "- <note>" lines, as the server's board
 * prompt reads them), a note no theme took under Other notes, each note once; only the words given (the board's as
 * they may leave the tab), so a theme whose notes are gone is left out. Empty when none of them is there.
 */
export function themeText(themes: readonly BoardTheme[], items: readonly { id: string; text: string }[]): string {
  const words = new Map(items.map((i) => [i.id, oneLine(i.text)]))
  const used = new Set<string>()
  const block = (title: string, ids: readonly string[]) => {
    const lines: string[] = []
    for (const id of ids) {
      const said = words.get(id)
      if (!said || used.has(id)) continue
      used.add(id)
      lines.push(`- ${said}`)
    }
    return lines.length ? [`## ${oneLine(title)}`, ...lines] : []
  }
  const out = themes.flatMap((t) => block(t.theme, t.item_ids))
  out.push(...block("Other notes", items.map((i) => i.id)))
  return out.join("\n")
}
