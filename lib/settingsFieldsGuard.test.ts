import { describe, expect, it } from "vitest"

import { SETTINGS_FIELDS } from "@/lib/settingsFields"
import { settingIdOf } from "@/lib/settingsIds"
import { NOT_A_PLACE, settingRows, type SettingRowInSource } from "@/lib/testing/settingRows"

// Search settings lands on the field (design-14): a hit opens the place at
// `#<id>`. Every row a settings place draws with an id of its own is in the
// field index (lib/settingsFields.ts) by that id, or Search settings can't
// find it. UXA3's "Push on this device" (controlId push_device) shipped
// without an entry, and the row before it, "Push to my phone while I'm in
// OneCamp" (push_delay), had none either: settingsFields.test.ts reads the
// disk, so a lane's `vitest related` on the component never ran it. A guard
// runs in every gate. Keyed by the id, it also holds a row whose words are a
// const (label={LABEL}).

/** The id a row's control carries: its own, or a worded switch's from its words (SwitchRow). */
const idOf = (r: SettingRowInSource) => r.id ?? (r.kind === "SwitchRow" && r.label ? settingIdOf(r.label) : null)

describe("every settings row with an id", () => {
  const rows = settingRows().filter((r) => !NOT_A_PLACE[r.file])

  it("is read from the source (a guard that reads no rows passes empty)", () => {
    expect(rows.filter((r) => r.kind === "SettingRow" && r.id).length).toBeGreaterThan(20)
    expect(rows.filter((r) => r.kind === "SwitchRow" && idOf(r)).length).toBeGreaterThan(10)
  })

  it("has an entry in lib/settingsFields.ts by that id, so Search settings finds it", () => {
    const indexed = new Set(SETTINGS_FIELDS.map((f) => f.id))
    const left = rows.filter((r) => {
      const id = idOf(r)
      return id && !indexed.has(id)
    })
    expect(
      left.map((r) => `${r.file}: <${r.kind} ${r.kind === "SwitchRow" ? "id" : "controlId"}="${idOf(r)}"> "${r.label ?? "(not words)"}"`),
      "add these to lib/settingsFields.ts (or name in lib/testing/settingRows' NOT_A_PLACE why a file is no place)",
    ).toEqual([])
  })
})
