import type { ElementType } from "react"

import { templateGlyph } from "@/lib/docTemplates"
import { Table } from "@/lib/icons"
import { templateLook, type TemplateLook } from "@/lib/templates/templateLook"
import type { MarketplaceTemplate } from "@/services/marketplaceService"

/**
 * A table template as the Templates gallery shows it (gsheets-structure-05;
 * New table's "From a template…" opens the gallery on them, ?kind=table).
 * OneCamp's five (the API's business/Marketplace tableTemplates.go, fixed ids
 * b5d0c000-…0101 to …0105) list the tables they make, linked, with their views
 * and example rows; a team's own ("Save as template") makes the one table it
 * was saved from. The server makes them as the member who uses one, exactly
 * as New table would: no gate of its own.
 */
export interface TableTemplateLine {
  name: string
  description: string
}

export interface TableTemplatePayload extends TemplateLook {
  /** The tables it makes, the first of which opens: OneCamp's own only. */
  tables: TableTemplateLine[]
}

/** A table template's payload, read safely (one stored badly reads as a team's, making no tables it names). Pure. */
export function tableTemplatePayload(t: Pick<MarketplaceTemplate, "payload">): TableTemplatePayload {
  let p: Record<string, unknown> = {}
  try {
    p = JSON.parse(t.payload || "{}") || {}
  } catch {
    // Stored badly: read as a team's, with no look and no tables.
  }
  const tables = (Array.isArray(p.tables) ? p.tables : []).flatMap((x: Partial<TableTemplateLine> | null) =>
    typeof x?.name === "string" && x.name ? [{ name: x.name, description: typeof x.description === "string" ? x.description : "" }] : [],
  )
  return { ...templateLook(p), tables }
}

// The API's glyph names, as the doc templates' glyph set (lib/docTemplates) names its own:
// one set of template glyphs, and no icon new to the gallery (an icon new to a page moves
// every chunk that icon shares: tplw234 WHY.md). A budget, or a name this app doesn't know, is a table.
const AS_DOC_GLYPH: Record<string, string> = {
  handshake: "users",
  "user-plus": "check-square",
  calendar: "calendar",
  package: "list-todo",
}

/** A table template's glyph by its name. */
export function tableTemplateGlyph(name: string | undefined): ElementType {
  const doc = name && AS_DOC_GLYPH[name]
  return doc ? templateGlyph(doc) : Table
}

/** What a template makes, in a line: "Makes Deals, Companies, Contacts"; none named, nothing. Pure. */
export function makesLine(tables: TableTemplateLine[]): string {
  return tables.length ? `Makes ${tables.map((t) => t.name).join(", ")}` : ""
}
