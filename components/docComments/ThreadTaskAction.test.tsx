import * as React from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
import type { ThreadView } from "@/components/threads/types"
import { ThreadTaskAction } from "./ThreadTaskAction"

// "Make a task" shows where the task can link back to its thread (threadLink,
// built here, off the first load): a doc's thread, or a table row's when its
// table is known (gsheets-collab-02). ThreadCard gates on the thread's kind
// alone and leaves the last word to this.
const thread = (over: Partial<ThreadView> = {}) =>
  ({ id: "th1", resource_kind: "table_row", resource_uuid: "r1", comments: [], status: "open", can_resolve: true, ...over }) as unknown as ThreadView
const make = (start: () => void) => (
  <button type="button" onClick={start}>
    Make a task
  </button>
)

afterEach(() => cleanup())

describe("a thread's task", () => {
  it("is offered on a doc's thread, and on a table row's with its table", () => {
    render(<ThreadTaskAction thread={thread({ resource_kind: "doc", resource_uuid: "d1" })} onLinked={vi.fn()}>{make}</ThreadTaskAction>)
    render(<ThreadTaskAction thread={thread()} tableId="t1" onLinked={vi.fn()}>{make}</ThreadTaskAction>)
    expect(screen.getAllByRole("button", { name: "Make a task" })).toHaveLength(2)
  })

  it("is not offered on a row's thread whose table isn't known, nor on a kind nothing here opens", () => {
    render(<ThreadTaskAction thread={thread()} onLinked={vi.fn()}>{make}</ThreadTaskAction>)
    render(<ThreadTaskAction thread={thread({ resource_kind: "message" as ThreadView["resource_kind"] })} tableId="t1" onLinked={vi.fn()}>{make}</ThreadTaskAction>)
    expect(screen.queryByRole("button", { name: "Make a task" })).toBeNull()
  })
})
