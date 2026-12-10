import { SelectionProbe, expectJBurstDrawsNoRow } from "@/lib/testing/keysBurst"
import type { SelectionStore } from "@/lib/listSelection"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { Provider } from "react-redux"
import { SWRConfig, type Cache } from "swr"
import { configureStore } from "@reduxjs/toolkit"
import splitSlice from "@/store/slice/splitSlice"
import desktopRightPanelSlice, { openRightPanel } from "@/store/slice/desktopRightPanelSlice"
import { BUILT_IN_STATUSES } from "@/lib/taskStatus"
import { armGo, disarmGo } from "@/lib/goKeys"
import type { TaskInfoInterface } from "@/types/task"
import { offeredSurfaces, type PaletteEntry } from "@/lib/ui/paletteEntries"
import { projectTagsKey } from "@/hooks/useProjectTags"
import { ProjectsGet } from "@/services/endpoints/projects"
import { milestonesPath } from "@/lib/work/milestones"
import { setSplitOn } from "@/store/slice/splitActions"
import { PALETTE_OPEN_EVENT } from "@/lib/ui/palette"
// Status names are translated, as in the app (ClientProviders loads this once).
import "@/lib/utils/i18n"

const bulk = vi.fn(async (tasks: TaskInfoInterface[]) => ({ changed: tasks.length, failed: 0, unchanged: 0, done: tasks }))
// A selection's relations (components/task/bulkRelate): each relate refreshes through the refresh it's handed, as
// useTaskDependencies' does; the project's lists' refresh (useTaskUpdate) is counted.
// A relation with a task in fails is refused: the relate says so in its own toast and answers false, as
// useTaskDependencies' does, and still refreshes.
const relating = vi.hoisted(() => ({ relates: [] as string[][], refreshes: [] as unknown[], fails: new Set<string>() }))
vi.mock("@/components/task/bulkRelate", async (original) => ({
  ...(await original<object>()),
  relateTasks: async (project: string, refresh: (p?: string) => void, task: string, blocker: string) => {
    relating.relates.push([task, blocker])
    const failed = relating.fails.has(task) || relating.fails.has(blocker)
    if (failed) toasts.push({ title: "The dependency wasn't saved" })
    refresh(project)
    return !failed
  },
}))
vi.mock("@/hooks/useTaskUpdate", async (original) => {
  const real = await original<typeof import("@/hooks/useTaskUpdate")>()
  return {
    ...real,
    useTaskUpdate: (o?: { live?: boolean }) => ({ ...real.useTaskUpdate(o), revalidateTaskKeys: (p?: string) => void relating.refreshes.push(p) }),
  }
})
const toasts: Array<{ title?: string; action?: unknown }> = []
vi.mock("@/hooks/use-toast", () => ({ toast: (t: { title?: string }) => (toasts.push(t), { id: "t", dismiss: () => {}, update: () => {} }), useToast: () => ({ toasts: [] }) }))
vi.mock("@/hooks/useBulkTaskUpdate", () => ({ useBulkTaskUpdate: () => bulk }))
vi.mock("@/hooks/useProjectStatuses", () => ({ useProjectStatuses: () => ({ options: BUILT_IN_STATUSES }) }))
vi.mock("@/hooks/useProjectTags", async (original) => ({ ...(await original<object>()), useProjectTags: () => ({ tags: [], refresh: () => {} }) }))
// What the palette's pages read as they open (the selection's people, tags and
// milestones), by key: the answers the bar's own pickers would get.
const answers: Record<string, unknown> = {}
const readInto = vi.fn(async (_cache: unknown, key: string) => {
  if (key in answers) return answers[key]
  throw new Error(`nothing read at ${key}`)
})
vi.mock("@/lib/http/readInto", () => ({ readInto }))
// The project's people, tags and milestones, as the server answers each key.
answers[`${ProjectsGet.GetProjectMemberInfo}/p1`] = { data: { project_members: [{ user_uuid: "u-ada", user_name: "Ada" }] } }
answers[projectTagsKey("p1")] = { data: [{ name: "launch", count: 3 }] }
answers[milestonesPath("p1")] = { data: { milestones: [{ id: "m-beta", name: "Beta", target_date: null }] } }
vi.mock("@/context/MediaQueryContext", () => ({ useMedia: () => ({ isMobile: false }) }))
// The list loads the task under the pointer or the keys ahead of its opening.
const prefetched: string[] = []
vi.mock("@/hooks/useFetch", () => ({ useFetch: (url: string) => (url && prefetched.push(url), { data: undefined }) }))

const { KeyboardList, TaskTableRow, HOVER_INTENT_MS, KEY_REST_MS } = await import("./KeyboardList")

// The selection bar is a chunk of its own (next/dynamic in KeyboardList), and
// its pickers are a large module graph. Loaded first here, its transform has
// a hook's 10 s rather than findBy's 1 s: in a full parallel run on a busy
// machine it once took longer than that, and the bar's first test failed.
// The tests still wait for the bar to arrive through the dynamic import.
beforeAll(async () => {
  await import("@/components/task/BulkTaskBar")
  // The Work Commands' keys and words load apart (lib/work/workCode): here first, so a key's press is answered at once.
  const { loadListCommands, loadWorkWords } = await import("@/lib/work/workCode")
  await Promise.all([loadListCommands(), loadWorkWords()])
})

/** A card as a board draws one, reduced to what the keys need: the keys paint its highlight (hooks/useListKeyboard). */
function Card({ t }: { t: TaskInfoInterface }) {
  return (
    <div data-task-id={t.task_uuid} tabIndex={0}>
      {t.task_name}
    </div>
  )
}

// The reader may change and delete them, as the server says (task_access): Delete follows lib/work/canDelete.
const MAY_ALL = { edit: true, delete: true, comment: true, log_time: true }
const task = (id: string, name: string) => ({ task_uuid: id, task_name: name, task_status: "todo", task_priority: "low", task_label: "", task_access: MAY_ALL }) as TaskInfoInterface
const TASKS = [task("t1", "Write the copy"), task("t2", "Pick the hero"), task("t3", "Book the retro")]

function renderList(canEdit: (t: TaskInfoInterface) => boolean = () => true, cache?: Map<string, unknown>, tasks: TaskInfoInterface[] = TASKS) {
  const store = configureStore({ reducer: { split: splitSlice.reducer, rightPanel: desktopRightPanelSlice.reducer } })
  render(
    <SWRConfig value={cache ? { provider: () => cache as Cache } : {}}>
    <Provider store={store}>
      <div data-split-view="-1">
        <KeyboardList tasks={tasks} canEdit={canEdit} listProjectId="p1" statusOptions={BUILT_IN_STATUSES}>
          <table>
            <tbody>
              {tasks.map((t) => (
                <TaskTableRow key={t.task_uuid} id={t.task_uuid}>
                  <td>{t.task_name}</td>
                </TaskTableRow>
              ))}
            </tbody>
          </table>
          <input aria-label="Search" />
        </KeyboardList>
      </div>
    </Provider>
    </SWRConfig>,
  )
  return store
}

const press = (key: string, extra: Record<string, unknown> = {}) => act(() => void fireEvent.keyDown(document.activeElement ?? document.body, { key, ...extra }))
const row = (name: string) => screen.getByText(name).closest("tr") as HTMLElement

beforeEach(() => {
  bulk.mockClear()
  readInto.mockClear()
  toasts.length = 0
})
afterEach(() => {
  cleanup()
  disarmGo()
  // A test that fails under fake timers leaves none to the next.
  vi.useRealTimers()
})

describe("a task list from the keyboard", () => {
  it("moves with J and K, selects with X and Shift, and changes the status of the selection", async () => {
    const store = renderList()
    press("j")
    expect(row("Write the copy")).toHaveAttribute("data-highlighted")
    press("j")
    expect(row("Pick the hero")).toHaveAttribute("data-highlighted")
    expect(row("Write the copy")).not.toHaveAttribute("data-highlighted")
    press("x")
    expect(row("Pick the hero")).toHaveAttribute("data-state", "selected")
    // The bar is a chunk of its own (KeyboardList): it arrives a moment after the list.
    expect(await screen.findByRole("toolbar", { name: "1 task selected" })).toBeInTheDocument()
    press("K", { shiftKey: true })
    expect(row("Write the copy")).toHaveAttribute("data-state", "selected")
    expect(screen.getByRole("toolbar", { name: "2 tasks selected" })).toBeInTheDocument()

    press("s")
    const search = await screen.findByPlaceholderText("Move to…")
    expect(search).toBeInTheDocument()
    fireEvent.click(screen.getByText("Done"))
    await act(async () => {})
    expect(bulk).toHaveBeenCalledOnce()
    const [tasks, change] = bulk.mock.calls[0] as unknown as [TaskInfoInterface[], { field: string; value: string }]
    expect(tasks.map((t) => t.task_uuid).sort()).toEqual(["t1", "t2"])
    expect(change).toMatchObject({ field: "status", value: "done" })

    press("Escape")
    expect(screen.queryByRole("toolbar")).toBeNull()
    expect(store.getState().rightPanel.rightPanelState.isOpen).toBe(false)
  })

  it("sets the selection's due date with D (PTC-20)", async () => {
    renderList()
    press("j")
    press("x")
    press("j")
    press("x")
    expect(await screen.findByRole("toolbar", { name: "2 tasks selected" })).toBeInTheDocument()
    press("d")
    fireEvent.click(await screen.findByRole("button", { name: "Tomorrow" }))
    await act(async () => {})
    expect(bulk).toHaveBeenCalledOnce()
    const [tasks, change] = bulk.mock.calls[0] as unknown as [TaskInfoInterface[], { field: string; value: string }]
    expect(tasks.map((t) => t.task_uuid).sort()).toEqual(["t1", "t2"])
    const tomorrow = new Date()
    tomorrow.setHours(0, 0, 0, 0)
    tomorrow.setDate(tomorrow.getDate() + 1)
    expect(change).toEqual({ field: "due", value: tomorrow.toISOString() })
  })

  it("deletes the selection with Undo, and clears it (PTC-20)", async () => {
    renderList()
    press("j")
    press("x")
    fireEvent.click(await screen.findByRole("button", { name: "Delete" }))
    await act(async () => {})
    const [tasks, change] = bulk.mock.calls[0] as unknown as [TaskInfoInterface[], { field: string }]
    expect(tasks.map((t) => t.task_uuid)).toEqual(["t1"])
    expect(change).toEqual({ field: "delete" })
    expect(toasts.find((t) => t.title === "Deleted “Write the copy”")?.action).toBeTruthy()
    expect(screen.queryByRole("toolbar")).toBeNull()
  })

  // A selection's Delete is one task's rule, task by task (lib/work/canDelete), never the edit rule (MAIN, 8 Dec).
  it("offers Delete for, and deletes, only the selected tasks the reader may delete", async () => {
    const project = { project_uuid: "p1", project_name: "Website", project_access: { role: "member", view: true, comment: true, create_tasks: true, edit_tasks: "all", delete_tasks: "own", log_time: true, post_updates: true, add_files: true, manage: false, manage_people: false, archive: false } }
    const mine = (t: TaskInfoInterface, by: string) => ({ ...t, task_access: undefined, task_created_by: { user_uuid: by } }) as TaskInfoInterface
    const tasks = [mine(TASKS[0], "me"), mine(TASKS[1], "maya"), mine(TASKS[2], "maya")]
    const cache = new Map<string, unknown>([
      ["/project/info/p1", { data: { data: project } }],
      ["/user/profile", { data: { data: { user_uuid: "me" } } }],
    ])
    renderList(() => true, cache, tasks)
    press("j")
    press("x")
    press("j")
    press("x")
    const del = await screen.findByRole("button", { name: "Delete the 1 task you may delete" })
    fireEvent.click(del)
    await act(async () => {})
    const [deleted] = bulk.mock.calls[0] as unknown as [TaskInfoInterface[]]
    expect(deleted.map((t) => t.task_uuid)).toEqual(["t1"])
  })

  it("offers no Delete when the reader may delete none, and says so on its key", async () => {
    const viewer = TASKS.map((t) => ({ ...t, task_access: { ...MAY_ALL, delete: false } }))
    renderList(() => true, undefined, viewer)
    press("j")
    press("x")
    await screen.findByRole("toolbar", { name: "1 task selected" })
    expect(screen.queryByRole("button", { name: /^Delete/ })).toBeNull()
    press("Backspace", { ctrlKey: true })
    await act(async () => {})
    expect(bulk).not.toHaveBeenCalled()
    expect(toasts.map((t) => t.title)).toContain("You can't delete this task")
  })

  it("opens the highlighted task with Enter", () => {
    const store = renderList()
    press("j")
    press("j")
    press("Enter")
    expect(store.getState().rightPanel.rightPanelState).toMatchObject({ isOpen: true, data: { taskUUID: "t2" } })
  })

  // V-1054: the keys mark the list (lib/ui/listNav keysDrive) so a resting pointer's hover holds still while J
  // scrolls; Enter, which moves no cursor, leaves it; the pointer's real move takes it off.
  it("marks its list data-kbd-nav when J moves the cursor, and the pointer's real move takes the mark off", () => {
    renderList()
    const move = (x: number) =>
      document.body.dispatchEvent(new ((window.PointerEvent ?? MouseEvent) as typeof MouseEvent)("pointermove", { bubbles: true, clientX: x, clientY: 40 }))
    move(40)
    press("Enter")
    expect(document.querySelector("[data-kbd-nav]")).toBeNull()
    press("j")
    expect(row("Write the copy").closest("[data-kbd-nav]")).not.toBeNull()
    move(40)
    expect(document.querySelector("[data-kbd-nav]"), "a move to where the pointer was keeps it").not.toBeNull()
    move(48)
    expect(document.querySelector("[data-kbd-nav]")).toBeNull()
  })

  // V-1054 R1 (CR-340 #2): a list that goes while marked (J, then Enter or a g-shortcut away: no pointer event at all)
  // is let go, so the keys' hold keeps no list that is gone.
  it("lets go of its list when it unmounts while marked", () => {
    renderList()
    document.body.dispatchEvent(new ((window.PointerEvent ?? MouseEvent) as typeof MouseEvent)("pointermove", { bubbles: true, clientX: 40, clientY: 40 }))
    press("j")
    const marked = row("Write the copy").closest("[data-kbd-nav]")
    expect(marked).not.toBeNull()
    cleanup()
    expect(marked!.isConnected).toBe(false)
    expect(marked!.hasAttribute("data-kbd-nav"), "released at unmount").toBe(false)
  })

  // STEP4 #8: the panel's previous and next open a task of the list with no
  // key reaching the list. The highlight goes with them, so J and K go on
  // from there, not from the row first opened, and one row reads as open.
  it("follows a task the panel opens, so K goes on from it", () => {
    const store = renderList()
    press("j")
    press("Enter")
    act(() => void store.dispatch(openRightPanel({ taskUUID: "t3" })))
    expect(row("Book the retro")).toHaveAttribute("data-highlighted")
    expect(row("Write the copy")).not.toHaveAttribute("data-highlighted")
    press("k")
    expect(store.getState().rightPanel.rightPanelState.data.taskUUID).toBe("t2")
  })

  it("edits the highlighted task when nothing is selected", async () => {
    renderList()
    press("j")
    press("p")
    expect(await screen.findByPlaceholderText("Set priority…")).toBeInTheDocument()
    expect(screen.getByRole("toolbar", { name: "1 task selected" })).toBeInTheDocument()
  })

  // F1 of 3ef857030: No priority read as a disabled row here. The bar's list
  // draws the shared priority word, so it takes its rows' ink; its empty bars mark it none.
  it("lists No priority in the other priorities' ink", async () => {
    renderList()
    press("j")
    press("p")
    await screen.findByPlaceholderText("Set priority…")
    const word = (name: string) => screen.getByRole("option", { name: new RegExp(`^${name}$`) }).querySelector("[data-priority-level] > span")!
    for (const p of ["Urgent", "High", "Medium", "Low"]) expect(word("No priority").className).toBe(word(p).className)
  })

  // B63 T1 U23 of 3ef857030: a list's rows don't carry their project's rule; the bar names it from the page's own read.
  it("names the list project's rule for the tasks the reader can't change", async () => {
    const project = { project_uuid: "p1", project_name: "Website", project_access: { role: "member", view: true, comment: true, create_tasks: true, edit_tasks: "assigned", delete_tasks: "own", log_time: true, post_updates: true, add_files: true, manage: false, manage_people: false, archive: false } }
    renderList((t) => t.task_uuid !== "t1", new Map([["/project/info/p1", { data: { data: project } }]]))
    press("j")
    press("x")
    const bar = await screen.findByRole("toolbar", { name: "1 task selected" })
    expect(bar.textContent).toContain("You can't change these tasks")
    expect(bar.textContent).toContain("In Website you change only tasks assigned to you.")
  })

  it("stands aside while typing, and while G waits for its letter", () => {
    renderList()
    const search = screen.getByLabelText("Search")
    search.focus()
    press("j")
    expect(document.querySelector("[data-highlighted]")).toBeNull()
    search.blur()
    armGo(Date.now())
    press("t")
    expect(screen.queryByRole("toolbar")).toBeNull()
  })

  // Space is the key that ticks a checkbox (and works a button): on a row's own controls it stays theirs, and only
  // a Space on the row itself peeks (CODE-REVIEWER-849 item 1).
  it("leaves Space on a row's Select box to the box, and peeks only on the row itself (linear-27)", () => {
    const store = renderList()
    const box = screen.getAllByRole("checkbox", { name: "Select task" })[1]
    box.focus()
    let kept = true
    act(() => void (kept = fireEvent.keyDown(box, { key: " " })))
    expect(kept, "the box's Space isn't prevented").toBe(true)
    expect(store.getState().split.panes.some((p) => p.kind === "task"), "no peek").toBe(false)
    expect(store.getState().rightPanel.rightPanelState.isOpen, "nor the panel").toBe(false)
    row("Pick the hero").focus()
    act(() => void (kept = fireEvent.keyDown(row("Pick the hero"), { key: " " })))
    expect(kept).toBe(false)
    expect(store.getState().split.panes, "the row's task beside the list").toContainEqual(expect.objectContaining({ kind: "task", id: "t2" }))
  })

  it("picks with Ctrl/⌘-click instead of opening", () => {
    const store = renderList()
    fireEvent.click(screen.getByText("Book the retro"), { metaKey: true })
    expect(row("Book the retro")).toHaveAttribute("data-state", "selected")
    expect(store.getState().rightPanel.rightPanelState.isOpen).toBe(false)
  })
})

describe("a board from the keyboard", () => {
  it("keeps J and K in the column, and crosses with the arrows", () => {
    const store = configureStore({ reducer: { split: splitSlice.reducer, rightPanel: desktopRightPanelSlice.reducer } })
    const [a, b, c] = TASKS
    render(
      <Provider store={store}>
        <div data-split-view="-1">
          <KeyboardList tasks={TASKS} canEdit={() => true} placement="overlay">
            <div data-column="todo">
              <Card t={a} />
              <Card t={b} />
            </div>
            <div data-column="done">
              <Card t={c} />
            </div>
          </KeyboardList>
        </div>
      </Provider>,
    )
    const card = (name: string) => screen.getByText(name)
    press("j")
    press("j")
    press("j")
    expect(card("Pick the hero")).toHaveAttribute("data-highlighted")
    press("ArrowRight")
    expect(card("Book the retro")).toHaveAttribute("data-highlighted")
    // Back at the same height: the first card, as "Book the retro" is the first in its column.
    press("ArrowLeft")
    expect(card("Write the copy")).toHaveAttribute("data-highlighted")
  })
})

describe("the bar's pickers", () => {
  it("says why when a key asks for people across projects", async () => {
    const store = configureStore({ reducer: { split: splitSlice.reducer, rightPanel: desktopRightPanelSlice.reducer } })
    const inProject = (t: TaskInfoInterface, p: string) => ({ ...t, task_project: { project_uuid: p } }) as TaskInfoInterface
    const tasks = [inProject(TASKS[0], "p1"), inProject(TASKS[1], "p2")]
    render(
      <Provider store={store}>
        <div data-split-view="-1">
          <KeyboardList tasks={tasks} canEdit={() => true}>
            <table>
              <tbody>
                {tasks.map((t) => (
                  <TaskTableRow key={t.task_uuid} id={t.task_uuid}>
                    <td>{t.task_name}</td>
                  </TaskTableRow>
                ))}
              </tbody>
            </table>
          </KeyboardList>
        </div>
      </Provider>,
    )
    press("j")
    press("x")
    press("j")
    press("x")
    press("a")
    await act(async () => {})
    expect(screen.queryByPlaceholderText("Assign to…")).toBeNull()
    // The picker is not left waiting to spring open later.
    press("s")
    expect(await screen.findByPlaceholderText("Move to…")).toBeInTheDocument()
  })
})

describe("loading a task before it's opened", () => {
  // A pass of the keys fetched each task it passed (38 requests in 20 J, FLUIDITY-24), and their answers drew the list
  // again: the keys' place loads as the pointer's does, once it rests; Enter opens it and loads it at once.
  it("fetches the task the keys rest on, not each one a burst passes; Enter right after a burst fetches its task at once", async () => {
    vi.useFakeTimers()
    prefetched.length = 0
    const store = renderList()
    const tasksFetched = () => [...new Set(prefetched.filter((u) => /\/t[0-9]+$/.test(u)))]
    for (let i = 0; i < 3; i++) {
      act(() => void fireEvent.keyDown(document.body, { key: "j" }))
      act(() => vi.advanceTimersByTime(50))
    }
    expect(tasksFetched(), "a burst fetches nothing").toEqual([])
    act(() => vi.advanceTimersByTime(KEY_REST_MS))
    expect(tasksFetched().map((u) => u.split("/").pop()), "the task the keys rest on").toEqual(["t3"])
    prefetched.length = 0
    act(() => void fireEvent.keyDown(document.body, { key: "k" }))
    act(() => void fireEvent.keyDown(document.body, { key: "k" }))
    act(() => void fireEvent.keyDown(document.body, { key: "Enter" }))
    expect(store.getState().rightPanel.rightPanelState.data.taskUUID).toBe("t1")
    expect(tasksFetched().map((u) => u.split("/").pop()), "the opened task, with no wait").toEqual(["t1"])
    const other = document.querySelector('[data-task-id="t2"]')!
    act(() => void fireEvent.pointerOver(other))
    act(() => vi.advanceTimersByTime(HOVER_INTENT_MS))
    expect(prefetched.some((u) => u.endsWith("/t2"))).toBe(true)
    vi.useRealTimers()
  })
  // The fluidity harness waits 80 ms after each J lands, and a J takes up to ~40 ms to land: under the pointer's
  // 90 ms the keys rested after 19 of 20 presses (38 requests, FLUIDITY-24 names run). The keys rest when they
  // stop, not between two presses of a quick hand.
  it("a burst of 20 J at 80 ms apart fetches at most 2 tasks; the pointer still rests at its own HOVER_INTENT_MS", () => {
    const landed = 40
    vi.useFakeTimers()
    prefetched.length = 0
    const many = Array.from({ length: 24 }, (_, i) => task(`t${i + 1}`, `Task number ${i + 1}`))
    renderList(() => true, undefined, many)
    const tasksFetched = () => [...new Set(prefetched.filter((u) => /\/t[0-9]+$/.test(u)))]
    for (let i = 0; i < 20; i++) {
      act(() => void fireEvent.keyDown(document.body, { key: "j" }))
      act(() => vi.advanceTimersByTime(landed + 80))
    }
    act(() => vi.advanceTimersByTime(KEY_REST_MS))
    expect(tasksFetched().length, `tasks fetched: ${tasksFetched().join(" ")}`).toBeLessThanOrEqual(2)
    expect(tasksFetched().at(-1), "the task the keys stopped on").toMatch(/\/t20$/)
    expect(HOVER_INTENT_MS, "the pointer's rest is shorter than the keys'").toBeLessThan(KEY_REST_MS)
    vi.useRealTimers()
  })
})

// linear-28 H1b: while tasks are selected, the palette (⌘K) acts on them. The
// bar offers its own fields, with its keys, and a pick there is the bar's own
// change: the same request, the same rule about who may change what, the same
// toast. The reads a page needs (people, tags, milestones) are made as it
// opens, under the keys the bar's own pickers read.
describe("the selection in the palette (linear-28)", () => {
  const selectionSurface = () => offeredSurfaces().find((s) => s.id === "tasks")
  const lastChange = () => (bulk.mock.calls.at(-1) as unknown as [TaskInfoInterface[], unknown])[1]
  async function selectionEntries() {
    const s = selectionSurface()!
    return s.entries(await s.load!())
  }
  const FIELD_IDS = ["status", "assignee", "tags", "priority", "due", "cycle", "milestone"]
  const fieldsOf = (entries: PaletteEntry[]) => entries.filter((e) => FIELD_IDS.includes(e.id))
  const pick = async (entries: PaletteEntry[], id: string, value: string) => {
    await act(async () => void entries.find((e) => e.id === id)!.apply!(value))
  }
  const selectTwo = async () => {
    press("j")
    press("x")
    press("j")
    press("x")
    expect(await screen.findByRole("toolbar", { name: "2 tasks selected" })).toBeInTheDocument()
  }

  // CODE-REVIEWER-849 N7: M then B on a selection refreshed the project's lists once for each selected task.
  it("relates each selected task, and refreshes the project's lists once (linear-27)", async () => {
    relating.relates.length = 0
    relating.refreshes.length = 0
    renderList()
    press("j")
    press("x")
    press("j")
    press("x")
    expect(await screen.findByRole("toolbar", { name: "2 tasks selected" })).toBeInTheDocument()
    const blockedBy = (await selectionEntries()).find((e) => e.id === "blocked-by")!
    await act(async () => void blockedBy.apply!("t3"))
    await waitFor(() => expect(relating.relates).toEqual([["t1", "t3"], ["t2", "t3"]]))
    await waitFor(() => expect(relating.refreshes).toEqual(["p1"]))
    // Nothing more trails in after.
    await new Promise((r) => setTimeout(r, 50))
    expect(relating.refreshes).toEqual(["p1"])
    expect(toasts.map((t) => t.title)).toContain("2 tasks now blocked by “Book the retro”")
  })

  it("counts only the relations that saved, and says nothing saved when none did (linear-27)", async () => {
    relating.relates.length = 0
    relating.refreshes.length = 0
    relating.fails = new Set(["t2"])
    try {
      renderList()
      press("j")
      press("x")
      press("j")
      press("x")
      expect(await screen.findByRole("toolbar", { name: "2 tasks selected" })).toBeInTheDocument()
      const blockedBy = (await selectionEntries()).find((e) => e.id === "blocked-by")!
      await act(async () => void blockedBy.apply!("t3"))
      await waitFor(() => expect(relating.refreshes).toEqual(["p1"]))
      expect(toasts.map((t) => t.title)).toEqual(["The dependency wasn't saved", "1 task now blocked by “Book the retro”"])
      // The other way round, the same count.
      toasts.length = 0
      relating.fails = new Set(["t1"])
      const blocking = (await selectionEntries()).find((e) => e.id === "blocking")!
      await act(async () => void blocking.apply!("t3"))
      await waitFor(() => expect(relating.refreshes).toEqual(["p1", "p1"]))
      expect(toasts.map((t) => t.title)).toEqual(["The dependency wasn't saved", "1 task now blocking “Book the retro”"])
      // Neither saves: the two failures speak, and no toast says a task is blocked.
      toasts.length = 0
      relating.fails = new Set(["t1", "t2"])
      await act(async () => void blockedBy.apply!("t3"))
      await waitFor(() => expect(relating.refreshes).toEqual(["p1", "p1", "p1"]))
      expect(toasts.map((t) => t.title)).toEqual(["The dependency wasn't saved", "The dependency wasn't saved"])
    } finally {
      relating.fails = new Set()
    }
  })

  it("offers the bar's fields while tasks are selected, first, under how many; with none, the task the keys are on (linear-27)", async () => {
    renderList()
    // Nothing selected and no task under the keys: nothing offered.
    expect(await selectionEntries()).toEqual([])
    await selectTwo()
    const s = selectionSurface()!
    expect([s.group, s.lead]).toEqual(["2 tasks selected", true])
    // One project's list: its milestones (Shift+M), and no cycles off its backlog; then the selection's other Work
    // Commands, each with its key (lib/work/workKeys).
    expect((await selectionEntries()).map((e) => [e.id, e.keys])).toEqual([
      ["status", "S"],
      ["assignee", "A"],
      ["tags", "T"],
      ["priority", "P"],
      ["due", "D"],
      ["milestone", "⇧ M"],
      ["take", "I"],
      ["blocked-by", "M B"],
      ["blocking", "M X"],
      ["remind", "H"],
      ["copy-link", "Ctrl ⇧ ,"],
      ["copy-branch", "Ctrl ⇧ ."],
      ["delete", "Ctrl ⌫"],
    ])
    // The selection cleared, the palette acts on the task the keys are on: the second.
    press("Escape")
    expect(screen.queryByRole("toolbar")).toBeNull()
    expect(selectionSurface()!.group).toBe("This task")
    const relatable = (await selectionEntries()).find((e) => e.id === "blocked-by")!
    expect((await relatable.choices!()).map((c) => c.value)).not.toContain("t2")
    await pick(await selectionEntries(), "priority", "high")
    expect((bulk.mock.calls.at(-1) as unknown as [TaskInfoInterface[]])[0].map((t) => t.task_uuid)).toEqual(["t2"])
    // Esc again lets go of it: nothing to act on.
    press("Escape")
    expect(await selectionEntries()).toEqual([])
  })

  // Assigning asks for the tasks of one project, as the bar's A does ("Pick
  // tasks from one project to assign them"). A list with no project of its own,
  // holding a selection from two, offers the bar's other fields and no Assign:
  // the palette never changes what the bar refuses (CR-135, H1b FIX-1).
  it("offers no Assign for a selection across two projects on a list with no project of its own", async () => {
    const store = configureStore({ reducer: { split: splitSlice.reducer, rightPanel: desktopRightPanelSlice.reducer } })
    const inProject = (t: TaskInfoInterface, p: string) => ({ ...t, task_project: { project_uuid: p } }) as TaskInfoInterface
    const tasks = [inProject(TASKS[0], "p1"), inProject(TASKS[1], "p2")]
    render(
      <Provider store={store}>
        <div data-split-view="-1">
          <KeyboardList tasks={tasks} canEdit={() => true}>
            <table>
              <tbody>
                {tasks.map((t) => (
                  <TaskTableRow key={t.task_uuid} id={t.task_uuid}>
                    <td>{t.task_name}</td>
                  </TaskTableRow>
                ))}
              </tbody>
            </table>
          </KeyboardList>
        </div>
      </Provider>,
    )
    await selectTwo()
    expect(fieldsOf(await selectionEntries()).map((e) => [e.id, e.keys])).toEqual([
      ["status", "S"],
      ["tags", "T"],
      ["priority", "P"],
      ["due", "D"],
    ])
    // A relation and I join one project's tasks: neither is offered either.
    expect((await selectionEntries()).filter((e) => ["take", "blocked-by", "blocking"].includes(e.id))).toEqual([])
  })

  it("changes the selection as the bar does: its request, its toast", async () => {
    renderList()
    await selectTwo()
    await pick(await selectionEntries(), "status", "done")
    expect(bulk).toHaveBeenCalledOnce()
    const [tasks, change] = bulk.mock.calls[0] as unknown as [TaskInfoInterface[], { field: string; value: string }]
    expect(tasks.map((t) => t.task_uuid).sort()).toEqual(["t1", "t2"])
    expect(change).toMatchObject({ field: "status", value: "done" })
    expect(toasts.map((t) => t.title)).toContain("Moved 2 tasks to Done")
  })

  // The palette's Delete is the bar's: only the selected tasks the reader may
  // delete, by one task's rule (lib/work/canDelete), never the whole selection
  // (CODE-REVIEWER-889, mutant W7).
  it("deletes only the selected tasks the reader may delete", async () => {
    const project = { project_uuid: "p1", project_name: "Website", project_access: { role: "member", view: true, comment: true, create_tasks: true, edit_tasks: "all", delete_tasks: "own", log_time: true, post_updates: true, add_files: true, manage: false, manage_people: false, archive: false } }
    const madeBy = (t: TaskInfoInterface, by: string) => ({ ...t, task_access: undefined, task_created_by: { user_uuid: by } }) as TaskInfoInterface
    const cache = new Map<string, unknown>([
      ["/project/info/p1", { data: { data: project } }],
      ["/user/profile", { data: { data: { user_uuid: "me" } } }],
    ])
    renderList(() => true, cache, [madeBy(TASKS[0], "me"), madeBy(TASKS[1], "maya"), madeBy(TASKS[2], "maya")])
    await selectTwo()
    const del = (await selectionEntries()).find((e) => e.id === "delete")
    expect(del, "Delete is offered: one of the two is the reader's").toBeTruthy()
    await act(async () => void del!.run!())
    expect(bulk).toHaveBeenCalledOnce()
    const [deleted, change] = bulk.mock.calls[0] as unknown as [TaskInfoInterface[], { field: string }]
    expect(change).toEqual({ field: "delete" })
    expect(deleted.map((t) => t.task_uuid)).toEqual(["t1"])
  })

  it("changes only the tasks this person may change, and offers only a reminder and the copies when they may change none", async () => {
    renderList((t) => t.task_uuid !== "t2")
    await selectTwo()
    const entries = await selectionEntries()
    // The date picker's own quick days: Tomorrow is the next local midnight.
    const due = entries.find((e) => e.id === "due")!
    const days = await due.choices!()
    expect(days.map((d) => d.label)).toEqual(["Today", "Tomorrow", "Next week", "No due date"])
    await pick(entries, "due", days[1].value)
    const [tasks, change] = bulk.mock.calls[0] as unknown as [TaskInfoInterface[], { field: string; value: string }]
    expect(tasks.map((t) => t.task_uuid)).toEqual(["t1"])
    const tomorrow = new Date()
    tomorrow.setHours(0, 0, 0, 0)
    tomorrow.setDate(tomorrow.getDate() + 1)
    expect(change).toEqual({ field: "due", value: tomorrow.toISOString() })
    cleanup()

    // A viewer: they may neither change nor delete them.
    renderList(() => false, undefined, TASKS.map((t) => ({ ...t, task_access: { ...MAY_ALL, edit: false, delete: false } })))
    press("j")
    press("x")
    expect(await screen.findByRole("toolbar", { name: "1 task selected" })).toBeInTheDocument()
    expect((await selectionEntries()).map((e) => e.id)).toEqual(["remind", "copy-link", "copy-branch"])
  })

  it("reads the project's people, tags and milestones as their pages open, and assigns, tags and moves them", async () => {
    renderList()
    await selectTwo()
    const entries = await selectionEntries()
    expect(readInto).not.toHaveBeenCalled()

    const people = await entries.find((e) => e.id === "assignee")!.choices!()
    expect(people.map((c) => c.label)).toEqual(["No one", "Ada"])
    await pick(entries, "assignee", "u-ada")
    expect(lastChange()).toMatchObject({ field: "assignee", user: { user_uuid: "u-ada" } })
    expect(toasts.at(-1)?.title).toBe("Assigned 2 tasks to Ada")

    const tags = await entries.find((e) => e.id === "tags")!.choices!()
    expect(tags.map((c) => [c.label, !!c.current])).toEqual([["launch", false]])
    await pick(entries, "tags", "launch")
    expect(lastChange()).toEqual({ field: "tags", tag: "launch", add: true })

    const milestones = await entries.find((e) => e.id === "milestone")!.choices!()
    expect(milestones.map((c) => c.label)).toEqual(["No milestone", "Beta"])
    await pick(entries, "milestone", "m-beta")
    expect(lastChange()).toEqual({ field: "milestone", value: "m-beta" })
    expect(toasts.at(-1)?.title).toBe("Put 2 tasks in Beta")

    // Each read under the key the bar's own picker reads, so the two agree.
    expect(readInto.mock.calls.map((c) => c[1]).sort()).toEqual([`${ProjectsGet.GetProjectMemberInfo}/p1`, milestonesPath("p1"), projectTagsKey("p1")].sort())
  })
})

describe("the J key path on the table", () => {
  it("a burst of J draws no row and lights one, the store's", () => {
    const into = { store: null as SelectionStore | null }
    const store = configureStore({ reducer: { split: splitSlice.reducer, rightPanel: desktopRightPanelSlice.reducer } })
    const { container } = render(
      <Provider store={store}>
        <div data-split-view="-1">
          <KeyboardList tasks={TASKS} canEdit={() => true} listProjectId="p1" statusOptions={BUILT_IN_STATUSES}>
            <SelectionProbe into={into} />
            <table>
              <tbody>
                {TASKS.map((t) => (
                  <TaskTableRow key={t.task_uuid} id={t.task_uuid}>
                    <td>{t.task_name}</td>
                  </TaskTableRow>
                ))}
              </tbody>
            </table>
          </KeyboardList>
        </div>
      </Provider>,
    )
    act(() => row("Write the copy").focus())
    expectJBurstDrawsNoRow({ container, store: () => into.store, rows: ["TaskTableRow"], presses: 2 })
  })
})

// linear-27: Space peeks at the task beside the list, in a side view (split view), J and K move the peek along, and
// Space or Esc closes it; M then B or X opens the relation's page in the palette, for the selection (or the task
// under the keys); a sequence's second key is never a list key of its own (X after M marks, it doesn't select).
describe("the peek and the relation keys (linear-27)", () => {
  const panes = (store: ReturnType<typeof renderList>) => (store.getState() as { split: { panes: { kind: string; id: string }[] } }).split.panes

  it("Space opens the task beside the list, J moves the peek, Space closes it; Esc closes it too", () => {
    const store = renderList()
    store.dispatch(setSplitOn(true))
    press("j")
    press(" ")
    expect(panes(store)).toEqual([{ kind: "task", id: "t1" }])
    press("j")
    expect(panes(store)).toEqual([{ kind: "task", id: "t2" }])
    press(" ")
    expect(panes(store)).toEqual([])
    press(" ")
    expect(panes(store)).toEqual([{ kind: "task", id: "t2" }])
    press("Escape")
    expect(panes(store)).toEqual([])
  })

  it("M then B or X opens the relation's page in the palette, for the task under the keys, and X after M selects nothing", () => {
    renderList()
    const asked: string[] = []
    const listen = (e: Event) => asked.push(String((e as CustomEvent<{ entry?: string }>).detail.entry))
    window.addEventListener(PALETTE_OPEN_EVENT, listen)
    press("j")
    press("m")
    press("b")
    press("m")
    press("x")
    window.removeEventListener(PALETTE_OPEN_EVENT, listen)
    return waitFor(() => expect(asked).toEqual(["tasks:blocked-by", "tasks:blocking"])).then(() => {
      // The key's task was selected for it (as S selects it), once; X after M didn't toggle it off.
      expect(screen.getByRole("toolbar", { name: "1 task selected" })).toBeInTheDocument()
    })
  })
})

