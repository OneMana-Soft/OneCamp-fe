import { describe, expect, it } from "vitest"
import { plural } from "./plural"

// A count names its noun as a person counts: "1 themes", "Added 1 ideas" and "Made 0 of 1 tasks" read wrong.
describe("plural", () => {
  it("says one thing, and three things", () => {
    expect(plural(1, "theme")).toBe("1 theme")
    expect(plural(3, "theme")).toBe("3 themes")
    expect(plural(1, "idea")).toBe("1 idea")
    expect(plural(3, "idea")).toBe("3 ideas")
  })

  it("takes a noun's own plural when it isn't an s", () => {
    expect(plural(1, "match", "matches")).toBe("1 match")
    expect(plural(3, "match", "matches")).toBe("3 matches")
  })
})
