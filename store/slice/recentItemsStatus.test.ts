import { describe, expect, it } from "vitest"
import { configureStore } from "@reduxjs/toolkit"
import { addRecentItem, recentItemsSlice } from "./recentItemsSlice"
import { updateTaskStatusInTaskList } from "./taskInfoSlice"
import { updateMyTaskListTaskStatus, updateProjectTaskListTaskStatus } from "./taskFilterSlice"

// A recent task keeps the status it had when the reader was there, and
// follows the changes they make after, from the panel or a list's tick
// (UX review 7 Dec, A17: every recent task drew the to-do ring).
const store = () => configureStore({ reducer: { recentItems: recentItemsSlice.reducer } })
const statusOf = (s: ReturnType<typeof store>, id: string) => s.getState().recentItems.items.find((i) => i.id === id)?.status

describe("a recent task's status", () => {
  it("is kept from the visit and follows the reader's own changes", () => {
    const s = store()
    s.dispatch(addRecentItem({ id: "t1", type: "task", title: "Ship", path: "/app/task/t1", status: "inProgress" }))
    s.dispatch(addRecentItem({ id: "c1", type: "channel", title: "launch", path: "/app/channel/c1" }))
    expect(statusOf(s, "t1")).toBe("inProgress")
    s.dispatch(updateTaskStatusInTaskList({ taskId: "t1", value: "done" }))
    expect(statusOf(s, "t1")).toBe("done")
    s.dispatch(updateProjectTaskListTaskStatus({ projectId: "p1", taskUUID: "t1", status: "todo" }))
    expect(statusOf(s, "t1")).toBe("todo")
    s.dispatch(updateMyTaskListTaskStatus({ taskUUID: "t1", status: "canceled" }))
    expect(statusOf(s, "t1")).toBe("canceled")
    expect(statusOf(s, "c1")).toBeUndefined()
    // Opened again from the palette, which doesn't know it: the status stays.
    s.dispatch(addRecentItem({ id: "t1", type: "task", title: "Ship", path: "/app/task/t1" }))
    expect(statusOf(s, "t1")).toBe("canceled")
  })
})
