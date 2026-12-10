import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
import { Provider } from "react-redux"

// The phone's task menu offers Delete only to who may delete the task, by the
// desktop panel's rule (lib/work/canDelete): it offered it to everyone, and to
// no one in particular while the task was still loading (UX review 7 Dec, A21).

const answers = vi.hoisted(() => ({ task: undefined as unknown, me: "u-me" }))
vi.mock("@/hooks/useFetch", () => ({
  useFetchOnlyOnce: (url: string) =>
    url === "/user/profile"
      ? { data: { data: { user_uuid: answers.me } } }
      : { data: answers.task ? { data: answers.task } : undefined },
}))
vi.mock("@/hooks/useDeleteTasks", () => ({ useDeleteTasks: () => async () => ({ ok: true }) }))

const { default: store } = await import("@/store/store")
const { TaskDrawer } = await import("./taskDrawer")

const member = { role: "member", view: true, comment: true, create_tasks: true, edit_tasks: "all", delete_tasks: "own", manage: false }
const task = (createdBy: string) => ({
  task_uuid: "t1",
  task_name: "Write the copy",
  task_deleted_at: "",
  task_created_by: { user_uuid: createdBy },
  task_project: { project_uuid: "p1", project_access: member },
})

const open = () =>
  render(
    <Provider store={store}>
      <TaskDrawer drawerOpenState setOpenState={() => {}} taskId="t1" />
    </Provider>,
  )
const deleteItem = () => screen.queryByRole("button", { name: /Delete task/ }) ?? screen.queryByText("Delete task")

afterEach(() => {
  cleanup()
  answers.task = undefined
})

describe("the phone's task menu", () => {
  it("offers Delete to who may delete the task: a member their own task", () => {
    answers.task = task("u-me")
    open()
    expect(deleteItem()).not.toBeNull()
  })

  it("doesn't offer Delete for a task the reader may not delete", () => {
    answers.task = task("u-someone-else")
    open()
    expect(screen.getByText("Copy task link")).toBeTruthy()
    expect(deleteItem()).toBeNull()
  })

  it("doesn't offer Delete while the task loads", () => {
    open()
    expect(screen.getByText("Copy task link")).toBeTruthy()
    expect(deleteItem()).toBeNull()
  })
})
