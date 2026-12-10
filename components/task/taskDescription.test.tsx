import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render } from "@testing-library/react"
import { Profiler, type ReactNode } from "react"
import { readFileSync } from "node:fs"
import { join } from "node:path"

const makeRequest = vi.fn((_: unknown) => Promise.resolve({}))
vi.mock("@/hooks/usePost", () => ({ usePost: () => ({ makeRequest, isSubmitting: false }) }))
// The editor, as a box whose onChange the test drives: what matters is what
// the component does with each change.
let type: (html: string) => void = () => {}
vi.mock("@/components/textInput/textInput", () => ({
  default: ({ onChange }: { onChange: (c: string) => void }) => {
    type = onChange
    return <div data-editor="" />
  },
}))

const { TaskDescription, DESCRIPTION_SAVE_DELAY } = await import("@/components/task/taskDescription")

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  makeRequest.mockClear()
})

const saved = () => makeRequest.mock.calls.map((c) => (c[0] as { payload: { task_description: string; task_uuid: string } }).payload)

describe("the task description", () => {
  it("saves once, half a second after the typing stops", () => {
    render(<TaskDescription taskUUID="t1" projectUUID="p" html="<p>Old</p>" canEdit />)
    act(() => {
      type("<p>N</p>")
      type("<p>Ne</p>")
      type("<p>New</p>")
    })
    expect(makeRequest).not.toHaveBeenCalled()
    act(() => vi.advanceTimersByTime(DESCRIPTION_SAVE_DELAY))
    expect(saved()).toEqual([{ task_description: "<p>New</p>", task_uuid: "t1", task_project_uuid: "p" }])
  })

  it("saves what was typed when the panel moves to another task, under the first task", () => {
    const { rerender } = render(<TaskDescription taskUUID="t1" projectUUID="p" html="" canEdit />)
    act(() => type("<p>Half a thought</p>"))
    rerender(<TaskDescription taskUUID="t2" projectUUID="p" html="<p>Other</p>" canEdit />)
    expect(saved()).toEqual([{ task_description: "<p>Half a thought</p>", task_uuid: "t1", task_project_uuid: "p" }])
  })

  it("saves when the panel closes, and not at all when nothing changed", () => {
    const { unmount } = render(<TaskDescription taskUUID="t1" projectUUID="p" html="<p>Same</p>" canEdit />)
    act(() => type("<p>Same</p>"))
    unmount()
    expect(makeRequest).not.toHaveBeenCalled()
    const second = render(<TaskDescription taskUUID="t1" projectUUID="p" html="" canEdit />)
    act(() => type("<p>Closing now</p>"))
    second.unmount()
    expect(saved()).toHaveLength(1)
  })

  it("renders nothing while someone types: no state changes per keystroke", () => {
    let commits = 0
    const Wrap = ({ children }: { children: ReactNode }) => (
      <Profiler id="description" onRender={() => commits++}>
        {children}
      </Profiler>
    )
    render(<TaskDescription taskUUID="t1" projectUUID="p" html="" canEdit />, { wrapper: Wrap })
    const before = commits
    act(() => {
      for (let i = 1; i <= 40; i++) type(`<p>${"x".repeat(i)}</p>`)
    })
    expect(commits - before).toBe(0)
  })
})

describe("a description save", () => {
  const tick = (c: HTMLElement) => c.querySelector("[data-saved-tick]")
  const notSaved = (c: HTMLElement) => c.querySelector("[data-not-saved]")

  it("that fails is sent again on blur, and says Saved only once the server has it", async () => {
    makeRequest.mockImplementationOnce(() => Promise.reject(new Error("refused")))
    const { container } = render(<TaskDescription taskUUID="t1" projectUUID="p" html="" canEdit />)
    act(() => type("<p>Plan the launch</p>"))
    await act(async () => void vi.advanceTimersByTime(DESCRIPTION_SAVE_DELAY))
    expect(saved()).toHaveLength(1)
    expect(tick(container)).toBeNull()
    expect(notSaved(container)?.textContent).toMatch(/Not saved/)

    fireEvent.focusOut(container.querySelector("[data-task-description]")!)
    await act(async () => {})
    expect(saved().map((p) => p.task_description)).toEqual(["<p>Plan the launch</p>", "<p>Plan the launch</p>"])
    expect(tick(container)).not.toBeNull()
    expect(notSaved(container)).toBeNull()
  })

  it("that fails is sent again by its Retry, and when the panel closes", async () => {
    makeRequest.mockImplementationOnce(() => Promise.reject(new Error("refused"))).mockImplementationOnce(() => Promise.reject(new Error("refused")))
    const { container, unmount } = render(<TaskDescription taskUUID="t1" projectUUID="p" html="" canEdit />)
    act(() => type("<p>Plan</p>"))
    await act(async () => void vi.advanceTimersByTime(DESCRIPTION_SAVE_DELAY))
    fireEvent.click(notSaved(container)!.querySelector("button")!)
    await act(async () => {})
    expect(saved()).toHaveLength(2)
    expect(notSaved(container)).not.toBeNull()
    unmount()
    expect(saved()).toHaveLength(3)
  })

  it("says nothing while it goes until the server answers", async () => {
    let answer = () => {}
    makeRequest.mockImplementationOnce(() => new Promise((ok) => (answer = () => ok({}))))
    const { container } = render(<TaskDescription taskUUID="t1" projectUUID="p" html="" canEdit />)
    act(() => type("<p>Slow line</p>"))
    await act(async () => void vi.advanceTimersByTime(DESCRIPTION_SAVE_DELAY))
    expect(container.querySelector("[data-saving]")).not.toBeNull()
    expect(tick(container)).toBeNull()
    await act(async () => answer())
    expect(tick(container)).not.toBeNull()
  })
})

describe("the task panel", () => {
  const panel = readFileSync(join(__dirname, "../rightPanel/taskInfoPanel.tsx"), "utf8")

  it("holds neither the description being typed nor the comment being written", () => {
    // Either one in the panel's state rendered the whole panel on every change.
    expect(panel).not.toMatch(/setTaskDescription|useDebounce\(taskDescription/)
    expect(panel).not.toMatch(/taskCommentInputState/)
    expect(panel).toMatch(/<TaskDescription\b/)
    expect(panel).toMatch(/<TaskCommentBox\b/)
  })

  it("paints its head first and the rest once that frame has painted, counted from the task's answer", () => {
    // lib/ui/afterPaint (a frame, then a task, then a transition); the commits
    // themselves are taskPanelHeadFirst.test.tsx's.
    expect(panel).toMatch(/const settled = useAfterPaint\(!!taskInfo\.data\)/)
    expect(panel).toMatch(/<\/OverlaySheetTitle>\s*(\{\/\*[\s\S]*?\*\/\}\s*)?\{settled && \(<>/)
    // Nothing stands in for what's held (step 3): a spacer is a block that moves.
    expect(panel).not.toMatch(/aria-hidden className="h-\[/)
  })

  it("saves its title as it is typed, says so, and ends the edit on Enter or blur", () => {
    // hooks/useAutosave: Saved once the server has it, never the first keystroke.
    expect(panel).toMatch(/const title = useAutosave\(\{\s*save: \(name: string\) => updateTaskName\(name, taskUUID\),/)
    expect(panel).toMatch(/<ResizeableTextInput\s+key=\{titleKey\}[^>]*onCommit=\{onTitleDone\}/)
    expect(panel).toMatch(/<AutosaveTick status=\{title\.status\} onRetry=\{flushTitle\} \/>/)
  })

  // UXA2-2, MAIN's ruling (8 Dec): Escape undoes an edit to a task's name, the title's and a subtask's alike
  // (ResizeableTextInput): the name as last saved comes back, and what waits to be saved is dropped.
  it("puts back the title as last saved on Escape, and a subtask's name, dropping what waits", () => {
    expect(panel).toMatch(/<ResizeableTextInput\s+key=\{titleKey\}[^>]*onCommit=\{onTitleDone\}\s+restore=\{title\.restore\}/)
    expect(panel).toMatch(/onDropRename=\{\(id\) => saveName\.cancel\(\(name\) => name\.taskUUID === id\)\}/)
  })

  // DESIGN-REVIEWER-1 (9 Dec, uxa2 #1): a refused rename said "Not saved · Retry" under the title, and a toast
  // said it again ("Something went wrong / Couldn't rename the task"), over the panel's fields on a phone. The
  // request went quiet while the title was on screen (OWN_ERRORS: showErrorToast false), so the tick was the one
  // report; but a rename on its way as the panel closed, refused after, was then said nowhere. HOUSE-1 (9 Dec):
  // the toast was the Offline Store's, said at once before the field's claim (lib/offline/http); it now waits for
  // the claim, so the request is plain again: useAutosave claims a refusal while the title is there to say it,
  // and one refused once the panel has moved on or closed is the toast's (e2e/taskAutosave.spec, a production build).
  it("says a refused rename once, in the title's tick, and in a toast only once the panel has moved on", () => {
    expect(panel).toMatch(/const updateTaskName = useCallback\(\s*\(name: string, id: string\) =>/)
    expect(panel).not.toMatch(/titleOnScreen/)
    const rename = panel.slice(panel.indexOf("apiEndpoint: PostEndpointUrl.UpdateTaskName,"), panel.indexOf("payload:", panel.indexOf("apiEndpoint: PostEndpointUrl.UpdateTaskName,")))
    expect(rename).not.toMatch(/^\s*(showErrorToast|showToast|quiet):/m)
  })

  it("loads in its own shape, not behind a spinner", () => {
    expect(panel).not.toMatch(/LoadingStateCircle/)
    expect(panel).toMatch(/isLoading\) return <TaskPanelSkeleton/)
  })
})
