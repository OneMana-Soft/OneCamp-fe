import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

// An event's maker comes from the API as a person (event_created_by is a
// UserProfileDataInterface), and the card knows an event is yours by its
// user_uuid. An e2e stub that gave the maker as a bare uuid made every such
// event someone else's: the card said "Organised by someone", hid the
// owner's edits, and never asked for the owner's sync conflicts, so the
// card's notice never showed in the production e2e (gcal-8 H3w, 19 Nov).
// This holds that no e2e stub names an event's maker by a string. The
// baseline is none.

const E2E = join(__dirname, "..", "..", "e2e")
// A quoted string, a template, or someone's uuid where the person goes.
const BY_STRING = /event_created_by:\s*(["'`]|[A-Za-z_$][\w$]*\.user_uuid\b)/

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : [],
  )
}

describe("an e2e event's maker", () => {
  it("is a person, never a bare uuid", () => {
    const found = files(E2E).flatMap((f) =>
      readFileSync(f, "utf8")
        .split("\n")
        .flatMap((line, i) => (BY_STRING.test(line) ? [`${f.slice(E2E.length + 1)}:${i + 1}`] : [])),
    )
    expect(found).toEqual([])
  })

  it("is caught however it's spelt", () => {
    for (const bad of [`event_created_by: SAM.user_uuid`, `event_created_by: "2f6b"`, "event_created_by: `${id}`"]) expect(BY_STRING.test(bad), bad).toBe(true)
    for (const good of [`event_created_by: SAM`, `event_created_by: { ...SAM }`, `event_created_by: undefined`]) expect(BY_STRING.test(good), good).toBe(false)
  })
})
