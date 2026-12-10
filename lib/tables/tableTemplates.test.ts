import { describe, expect, it } from "vitest"

import { Calendar, Table, Users } from "@/lib/icons"
import { makesLine, tableTemplateGlyph, tableTemplatePayload } from "./tableTemplates"

// A table template's payload as the API stores it (business/Marketplace
// tableTemplates.go): OneCamp's own carry a look and the tables they make; a
// team's, or one stored badly, carry neither and still list.

describe("a table template's payload", () => {
  it("reads OneCamp's own: its look and the tables it makes, in order", () => {
    const p = tableTemplatePayload({
      payload: JSON.stringify({ builtin: true, hue: "grove", glyph: "handshake", category: "Sales", tables: [{ name: "Deals", description: "Every deal." }, { name: "Companies" }] }),
    })
    expect(p).toEqual({ builtin: true, hue: "grove", glyph: "handshake", category: "Sales", tables: [{ name: "Deals", description: "Every deal." }, { name: "Companies", description: "" }] })
  })

  it("reads a team's, one stored badly, and lines without a name as making nothing it names", () => {
    const none = { builtin: false, hue: undefined, glyph: undefined, category: undefined, tables: [] }
    expect(tableTemplatePayload({ payload: "" })).toEqual(none)
    expect(tableTemplatePayload({ payload: "{not json" })).toEqual(none)
    expect(tableTemplatePayload({ payload: "null" })).toEqual(none)
    expect(tableTemplatePayload({ payload: JSON.stringify({ builtin: "yes", hue: 3, tables: [null, { name: "" }, { name: 7 }, "Deals"] }) })).toEqual(none)
  })

  it("draws a known glyph with its icon, and any other as a table", () => {
    expect(tableTemplateGlyph("handshake")).toBe(Users)
    expect(tableTemplateGlyph("calendar")).toBe(Calendar)
    expect(tableTemplateGlyph("rocket-ship")).toBe(Table)
    expect(tableTemplateGlyph(undefined)).toBe(Table)
  })

  it("says what it makes in a line, or nothing when it names none", () => {
    expect(makesLine([{ name: "Deals", description: "" }, { name: "Companies", description: "" }, { name: "Contacts", description: "" }])).toBe("Makes Deals, Companies, Contacts")
    expect(makesLine([])).toBe("")
  })
})
