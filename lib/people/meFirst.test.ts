import { describe, expect, it } from "vitest"
import { meFirst } from "./meFirst"

describe("meFirst: the reader first, then by name (UX-PROJECTS-H2)", () => {
  const zed = { user_uuid: "u-zed", user_name: "Zed" }
  const maya = { user_uuid: "u-maya", user_name: "Maya" }
  const ann = { user_uuid: "u-ann", user_name: "ann" }

  it("puts the reader first, then the rest by name whatever its case, and leaves the list given as it was", () => {
    const given = [zed, maya, ann]
    expect(meFirst(given, "u-maya").map((p) => p.user_name)).toEqual(["Maya", "ann", "Zed"])
    expect(given).toEqual([zed, maya, ann])
  })

  it("is by name alone when the reader isn't among them, or isn't known yet", () => {
    expect(meFirst([zed, ann], "u-maya").map((p) => p.user_name)).toEqual(["ann", "Zed"])
    expect(meFirst([zed, maya, ann], undefined).map((p) => p.user_name)).toEqual(["ann", "Maya", "Zed"])
    expect(meFirst([], "u-maya")).toEqual([])
  })
})
