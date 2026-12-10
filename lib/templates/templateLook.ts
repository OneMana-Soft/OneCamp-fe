/**
 * How a listed template looks, whatever it starts: OneCamp's own say so in
 * their payload (the API's business/Marketplace: builtin, hue, glyph,
 * category), a team's say none of it. Read the same way for a doc template
 * (services/docHomeService docTemplatePayload) and a table template
 * (lib/tables/tableTemplates), each with its own glyphs. It imports nothing:
 * services/docHomeService is on many routes, so this adds no module to them
 * (the tile's hue stays lib/docTemplates templateHue).
 */
export interface TemplateLook {
  builtin: boolean
  hue: string | undefined
  glyph: string | undefined
  category: string | undefined
}

const text = (v: unknown) => (typeof v === "string" ? v : undefined)

/** A parsed payload's look, read safely: a field of the wrong type reads as missing. Pure. */
export function templateLook(p: Record<string, unknown>): TemplateLook {
  return { builtin: p.builtin === true, hue: text(p.hue), glyph: text(p.glyph), category: text(p.category) }
}
