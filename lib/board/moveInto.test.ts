import { describe, expect, it } from "vitest"
import { NO_ACCESS } from "@/lib/work/access"
import { keepsPlace, mayDrop, mayLift, mayMoveInto, placeByRank } from "@/lib/board/moveInto"
import type { WorkAccess } from "@/lib/work/types"
import { pinTestClock } from "@/lib/testing/testClock"

pinTestClock()

const member: WorkAccess = { ...NO_ACCESS, role: "member", view: true, comment: true, create_tasks: true, edit_tasks: "all" }
describe("whether the project's rules let someone move tasks into a status", () => {
  // The board's read says it per ruled status (project_access.move_into): a
  // custom status's own rule first, then its category's, as the server's gate.
  const ruled: WorkAccess = { ...member, move_into: { done: false, "c-shipped": true, inReview: false } }
  const status = (value: string, category: string) => ({ value, category })

  it("is the status's own rule, then its category's", () => {
    expect(mayMoveInto(ruled, status("done", "done"))).toBe(false)
    expect(mayMoveInto(ruled, status("c-shipped", "done"))).toBe(true)
    expect(mayMoveInto(ruled, status("c-polish", "inReview"))).toBe(false)
  })

  it("is yes where no rule says who, and where the read said nothing", () => {
    expect(mayMoveInto(ruled, status("todo", "todo"))).toBe(true)
    expect(mayMoveInto(ruled, status("c-later", "backlog"))).toBe(true)
    expect(mayMoveInto(member, status("done", "done"))).toBe(true)
  })
})

// A drop asks for what it changes (task_access): QA (comment and status) carries a card between columns and changes
// nothing else; a member whose project's field rule keeps statuses reorders a column but moves no card out of it.
describe("whether someone may move a card on a board of statuses", () => {
  const cell = (column: string, lane = "") => ({ lane, column })
  const base = { edit: false, delete: false, comment: true, log_time: false }
  const qa = { task_access: { ...base, set_status: true, set_dates: false, set_assignee: false, set_fields: false, set_plan: false, set_content: false } }
  const kept = { task_access: { ...base, edit: true, set_status: false, set_assignee: true, set_plan: true } }
  const viewer = { task_access: { ...base, comment: false, set_status: false } }
  const commenter = { task_access: { ...base, set_status: false } }

  it("picks a card up for whoever may change it or its status, never for one who may only comment", () => {
    expect([qa, kept, viewer, commenter].map((t) => mayLift(t))).toEqual([true, true, false, false])
  })

  it("takes QA's card into another column, never to another place in its own or into another lane", () => {
    expect(mayDrop(qa, cell("todo"), cell("inReview"), "none")).toBe(true)
    expect(mayDrop(qa, cell("todo"), cell("todo"), "none")).toBe(false)
    expect(mayDrop(qa, cell("todo", "u-ann"), cell("inReview", "u-ann"), "assignee")).toBe(true)
    expect(mayDrop(qa, cell("todo", "u-ann"), cell("inReview", "u-ben"), "assignee")).toBe(false)
    expect(mayDrop(qa, cell("todo", "high"), cell("inReview", "low"), "priority")).toBe(false)
  })

  // A place is a change of the task: QA's drop sets the status and the server keeps the card's rank
  // (controllers/Task MoveTask), so the board shows it where its rank puts it, not where it was let go.
  it("keeps the place of a card dropped by one who may set its status but not change it", () => {
    expect([qa, kept].map((t) => keepsPlace(t))).toEqual([true, false])
  })

  it("puts a card that keeps its place where the server's order does: by rank, else newest first, then by id", () => {
    const card = (task_uuid: string, task_created_at: string, task_rank?: number) => ({ task_uuid, task_created_at, task_rank })
    const column = [card("a", "2026-12-01T00:00:00Z", 1024), card("b", "2026-12-01T00:00:00Z", 2048), card("c", "2026-12-01T00:00:00Z", 4096)]
    expect(placeByRank(column, card("x", "2026-12-07T00:00:00Z", 3000))).toBe(2)
    expect(placeByRank(column, card("x", "2026-12-07T00:00:00Z", 9000))).toBe(3)
    expect(placeByRank(column, card("x", "2026-12-07T00:00:00Z", 2048))).toBe(1)
    // Never moved: minus its creation in ms, so ahead of every ranked card and of older unranked ones.
    const fresh = [card("n", "2026-12-05T00:00:00Z"), card("o", "2026-12-02T00:00:00Z"), ...column]
    expect(placeByRank(fresh, card("x", "2026-12-03T00:00:00Z"))).toBe(1)
    expect(placeByRank(fresh, card("m", "2026-12-05T00:00:00Z"))).toBe(0)
    expect(placeByRank([], card("x", "2026-12-03T00:00:00Z", 5))).toBe(0)
  })

  it("lets a member whose statuses are kept reorder a column and change a lane, but not a column", () => {
    expect(mayDrop(kept, cell("todo"), cell("todo"), "none")).toBe(true)
    expect(mayDrop(kept, cell("todo"), cell("done"), "none")).toBe(false)
    expect(mayDrop(kept, cell("todo", "u-ann"), cell("todo", "u-ben"), "assignee")).toBe(true)
    expect(mayDrop(kept, cell("todo", "high"), cell("todo", "low"), "priority")).toBe(true)
    expect(mayDrop({ task_access: { ...kept.task_access, set_plan: false } }, cell("todo", "high"), cell("todo", "low"), "priority")).toBe(false)
  })
})
