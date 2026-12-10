import { describe, expect, it } from "vitest"
import { peopleIds } from "@/lib/tables/peopleIds"

describe("peopleIds", () => {
  it("reads a people cell's ids in lower case, as the server reads them", () => {
    expect(peopleIds([{ id: "A1", type: "user" }, "b2", { type: "more" }])).toEqual(["a1", "b2"])
    expect(peopleIds(null)).toEqual([])
  })
})
