import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { followHistory, noteRouteChange, resetHistoryForTest } from "@/lib/navigation/back"
import { rememberTaskProject } from "@/lib/task/startingProject"
import { TaskCreateTask } from "./taskCreateTask"

const router = { back: vi.fn(), replace: vi.fn(), push: vi.fn() }
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/app/create/task",
  useSearchParams: () => new URLSearchParams("project=web"),
}))
vi.mock("@/hooks/useTaskAddress", () => ({ useTaskAddress: () => ({ ready: true, address: undefined }) }))
// The form notes the project it made the task in, then says it's done (taskCreateForm's afterMade).
vi.mock("@/components/task/taskCreateForm", () => ({
  default: ({ onSuccess }: { onSuccess?: () => void }) => <button onClick={() => onSuccess?.()}>Create task</button>,
}))

const made = (project: string) => {
  rememberTaskProject(project)
  fireEvent.click(screen.getByRole("button", { name: "Create task" }))
}

afterEach(cleanup)

beforeEach(() => {
  resetHistoryForTest()
  localStorage.clear()
  vi.clearAllMocks()
})

describe("the create-task page, once its task is made", () => {
  it("opened from a link, goes up to the project the task was made in, and never back out of the app", () => {
    render(<TaskCreateTask />)
    made("5a1e7c2d")
    expect(router.replace).toHaveBeenCalledWith("/app/project/5a1e7c2d")
    expect(router.back).not.toHaveBeenCalled()
  })

  it("opened from a link, a task in no project goes up to the tasks", () => {
    render(<TaskCreateTask />)
    made("")
    expect(router.replace).toHaveBeenCalledWith("/app/myTask")
  })

  it("opened from a screen of the app, goes back to it", () => {
    const win = { history: { length: 1 }, addEventListener: () => undefined }
    followHistory(win as unknown as Window)
    noteRouteChange(win as unknown as Window)
    win.history.length = 2
    noteRouteChange(win as unknown as Window)
    render(<TaskCreateTask />)
    made("5a1e7c2d")
    expect(router.back).toHaveBeenCalledTimes(1)
    expect(router.replace).not.toHaveBeenCalled()
  })
})
