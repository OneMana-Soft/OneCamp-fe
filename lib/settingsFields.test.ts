import { describe, expect, it } from "vitest"

import { SETTINGS_PLACES } from "@/lib/adminSections"
import { SETTINGS_FIELDS, fieldHref, searchFields } from "@/lib/settingsFields"
import { settingIdOf } from "@/lib/settingsIds"
import { NOT_A_PLACE, settingRows } from "@/lib/testing/settingRows"

// Search settings lands on the field (design-14). Every worded row of a
// settings place is in the field index, and every entry is a row that exists,
// with the id its control carries: a row added without an entry, or an entry
// whose row was renamed, fails here.

// The rows, and the files no settings place shows, are lib/testing/settingRows's: settingsFieldsGuard reads the same.
const ALL = settingRows()

describe("the settings field index", () => {
  it("names only places Settings has", () => {
    const keys = new Set(SETTINGS_PLACES.map((p) => p.key))
    expect(SETTINGS_FIELDS.filter((f) => !keys.has(f.place)).map((f) => `${f.place}: ${f.label}`)).toEqual([])
  })

  it("gives every field its own id", () => {
    const ids = SETTINGS_FIELDS.map((f) => f.id)
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([])
  })

  it("holds rows that exist, by the words they show and the id their control carries", () => {
    const missing = SETTINGS_FIELDS.filter((f) => {
      const matches = ALL.filter((r) => r.label === f.label)
      return !matches.some((r) => (r.id ?? (r.kind === "SwitchRow" ? settingIdOf(r.label!) : null)) === f.id)
    })
    expect(missing.map((f) => `${f.place}: "${f.label}" #${f.id}`)).toEqual([])
  })

  it("holds every worded row of every settings place", () => {
    const indexed = new Set(SETTINGS_FIELDS.map((f) => f.label))
    const left = ALL.filter((r) => r.label && !NOT_A_PLACE[r.file] && !indexed.has(r.label))
    expect(left.map((r) => `${r.file}: "${r.label}"`), "add these to lib/settingsFields.ts (or name why a file is no place)").toEqual([])
  })

  it("never gives two worded switches the same id", () => {
    const ids = ALL.filter((r) => r.kind === "SwitchRow" && r.label && !r.id).map((r) => settingIdOf(r.label!))
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([])
  })
})

describe("a search for a field", () => {
  const open = new Set(SETTINGS_PLACES.map((p) => p.key))

  it("finds it by its words or by other words", () => {
    expect(searchFields("web search", open).map((f) => f.id)).toEqual([settingIdOf("Use web search")])
    expect(searchFields("dnd", open).map((f) => f.id)).toEqual(["quiet_hours_enabled"])
  })

  it("finds nothing on a place the person can't open", () => {
    expect(searchFields("web search", new Set(["profile"]))).toEqual([])
  })

  it("lands on the field, on the AI sub-page that holds it", () => {
    const web = SETTINGS_FIELDS.find((f) => f.label === "Use web search")!
    expect(fieldHref(web, "/app/admin?tab=ai-models")).toBe(`/app/admin?tab=ai-models&sub=advanced#${settingIdOf("Use web search")}`)
    const quiet = SETTINGS_FIELDS.find((f) => f.id === "quiet_hours_enabled")!
    expect(fieldHref(quiet, "/app/settings/notifications")).toBe("/app/settings/notifications#quiet_hours_enabled")
  })
})
