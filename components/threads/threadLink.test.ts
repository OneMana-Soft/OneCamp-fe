import { describe, expect, it } from "vitest"
import { threadLink } from "./threadLink"

// Where a thread opens, for the task made from it and for anything else that
// links to one: the one builder ThreadCard and ThreadTaskAction both use
// (gsheets-collab-02). A doc's thread opens in its doc; a row's in its table,
// on the row, at the thread.
describe("threadLink", () => {
  const origin = "https://acme.onecamp.test"
  it("opens a doc's thread in its doc", () => {
    expect(threadLink(origin, { id: "th 1", resource_kind: "doc", resource_uuid: "d1" })).toBe(`${origin}/app/doc/d1?thread=th%201`)
  })
  it("opens a row's thread on its row in its table", () => {
    expect(threadLink(origin, { id: "th1", resource_kind: "table_row", resource_uuid: "r1" }, { tableId: "t1" })).toBe(
      `${origin}/app/tables/t1?row=r1&thread=th1`,
    )
  })
  it("has no link for a row whose table isn't known, nor for a kind it can't open", () => {
    expect(threadLink(origin, { id: "th1", resource_kind: "table_row", resource_uuid: "r1" })).toBe("")
    expect(threadLink(origin, { id: "th1", resource_kind: "whiteboard", resource_uuid: "w1" })).toBe("")
  })
})
