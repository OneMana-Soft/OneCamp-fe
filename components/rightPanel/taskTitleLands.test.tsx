import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { Provider } from "react-redux"
import { SWRConfig } from "swr"
import type { ReactNode } from "react"
import { pinTestClock } from "@/lib/testing/testClock"

// A rename that lands is the panel's own name too (CODE-REVIEWER-900's O1, R1 on
// uxa8). It patched the lists only, never the task the panel had read, so the
// title's saved name stayed the one the panel opened with until the next read:
//   - a re-read between an Escape and the save going (the 1 or 5 min refresh,
//     a message catch-up) moved the title to what it read, and the name as last
//     saved, sent after the going save, never came back to it: the title and
//     the server stayed apart;
//   - after every successful rename the field thought it had something to undo,
//     and took the next Escape (with nothing to undo) from the panel;
//   - a title emptied and left sent the name the panel opened with, taking back
//     every rename since.
// Every task is cached before the panel mounts, as taskLabelNoWipe's are.

const h = vi.hoisted(() => ({
  posts: [] as Array<{ apiEndpoint: string; payload: Record<string, unknown>; failureTitle?: string }>,
  /** The next rename's answer, held until the test lets it go. */
  hold: null as null | { promise: Promise<unknown>; ok: () => void },
}))

// One object for life, as usePost's own is (V-791): a new one each render remade every callback keyed on `post`, so a
// callback that kept a stale value (the rename's name it keeps) could never show here (HOUSE-2's mutant H6).
vi.mock("@/hooks/usePost", () => {
  const post = {
    makeRequest: (req: { apiEndpoint: string; payload: Record<string, unknown>; failureTitle?: string }) => {
      h.posts.push(req)
      // Only a rename carries a task_name here.
      const held = "task_name" in req.payload ? h.hold : null
      if (held) {
        h.hold = null
        return held.promise
      }
      return Promise.resolve({})
    },
    isSubmitting: false,
  }
  return { usePost: () => post }
})
vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({
  default: { get: () => new Promise(() => {}), post: () => new Promise(() => {}), interceptors: { request: { use: () => 0 }, response: { use: () => 0 } } },
  OWN_ERRORS: { suppressErrorToast: true },
}))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/app/project/p",
  useParams: () => ({}),
}))
vi.mock("@/context/MediaQueryContext", () => ({ useMedia: () => ({ isDesktop: true, isMobile: false, isTablet: false }) }))
vi.mock("@/components/mqtt/mqttContext", async (orig) => ({ ...(await orig<object>()), useMqtt: () => ({ connectionState: { isConnected: true } }) }))
// The description's editor toolbar, as in components/textInput/noWriteOnOpen.test.tsx.
vi.mock("@/components/minimal-tiptap/components/section/two", () => ({ SectionTwo: () => null }))
vi.mock("@/components/minimal-tiptap/components/section/four", () => ({ SectionFour: () => null }))
vi.mock("@/components/minimal-tiptap/components/section/five", () => ({ SectionFive: () => null }))
vi.mock("@/components/minimal-tiptap/components/bubble-menu/link-bubble-menu", () => ({ LinkBubbleMenu: () => null }))
vi.mock("@/components/minimal-tiptap/components/emoji-reaction/reaction-picker", () => ({ EmojiReactionPicker: () => null }))

const { default: store } = await import("@/store/store")
const { default: TaskInfoPanel } = await import("@/components/rightPanel/taskInfoPanel")
const { PostEndpointUrl, GetEndpointUrl } = await import("@/services/endPoints")
const { TooltipProvider } = await import("@/components/ui/tooltip")
const { SWRMutateBridge } = await import("@/components/providers/SWRMutateBridge")
const { appMutate } = await import("@/lib/swrMutate")

const PROJECT = "7a6b5c4d-0000-4000-8000-000000000001"
const NAME = "Refactor the invoice export"
const A = {
  task_uuid: "7a6b5c4d-0000-4000-8000-000000000011",
  task_name: NAME,
  task_label: "",
  task_status: "todo",
  task_priority: "medium",
  task_description: "<p>The export.</p>",
  task_due_date: "0001-01-01T00:00:00Z",
  task_start_date: "0001-01-01T00:00:00Z",
  task_deleted_at: "0001-01-01T00:00:00Z",
  task_created_at: "2026-10-01T09:00:00Z",
  task_sub_tasks: [],
  task_attachments: [],
  task_comments: [],
  task_project: { project_uuid: PROJECT, project_name: "Billing", project_is_admin: true, project_members: [] },
}
const KEY = `${GetEndpointUrl.GetTaskInfo}/${A.task_uuid}`

function wrap(cache: Map<string, unknown>) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <Provider store={store}>
        <SWRConfig value={{ provider: () => cache as never, dedupingInterval: 0, revalidateOnFocus: false }}>
          <SWRMutateBridge />
          <TooltipProvider>{children}</TooltipProvider>
        </SWRConfig>
      </Provider>
    )
  }
}

/** The panel on task A, its details cached (`more` adds to them); the title's field. */
async function openA(more: Record<string, unknown> = {}) {
  const cache = new Map<string, unknown>([[KEY, { data: { msg: "ok", data: { ...A, ...more } }, isLoading: false, isValidating: false }]])
  render(<TaskInfoPanel taskUUID={A.task_uuid} />, { wrapper: wrap(cache) })
  await settle()
  return screen.getByRole("textbox", { name: "Task name" }) as HTMLTextAreaElement
}

/** A rename typed and left: sent at once (the field's blur flushes it). */
function rename(title: HTMLTextAreaElement, name: string) {
  act(() => title.focus())
  fireEvent.change(title, { target: { value: name } })
  fireEvent.blur(title)
}

const namePosts = () => h.posts.filter((p) => p.apiEndpoint === PostEndpointUrl.UpdateTaskName).map((p) => p.payload.task_name)
// The whole panel mounts in each test: seconds on a loaded machine.
const SLOW = 30_000
// Past the half-second save delay, with room to spare.
const settle = () => act(() => new Promise((r) => setTimeout(r, 900)))

// The task's dates are read against one today (lib/testing/testClock).
pinTestClock()

afterEach(() => {
  cleanup()
  h.posts.length = 0
  h.hold = null
})

describe("a task's rename that lands", () => {
  it("is the panel's own name: a re-read while Escape's saved name waits can't leave the title apart from the server", async () => {
    const title = await openA()
    let ok = () => {}
    h.hold = { promise: new Promise<void>((res) => (ok = res)), ok: () => ok() }
    rename(title, `${NAME} v2`)
    expect(namePosts()).toEqual([`${NAME} v2`])
    // Escape while that save goes: the name as last saved comes back, sent after it.
    act(() => title.focus())
    fireEvent.change(title, { target: { value: `${NAME} v2 and more` } })
    fireEvent.keyDown(title, { key: "Escape" })
    expect(title.value).toBe(NAME)
    // The panel reads the task again before the save answers: the server has v2.
    await act(async () => void (await appMutate(KEY, { msg: "ok", data: { ...A, task_name: `${NAME} v2` } }, { revalidate: false })))
    await act(async () => ok())
    await settle()
    expect(namePosts(), "the saved name follows the save going").toEqual([`${NAME} v2`, NAME])
    expect(title.value, "the title says what the server holds").toBe(NAME)
  }, SLOW)

  it("leaves the title nothing to undo: the next Escape is the panel's, not the field's", async () => {
    const title = await openA()
    rename(title, `${NAME} v2`)
    await settle()
    expect(namePosts()).toEqual([`${NAME} v2`])
    act(() => title.focus())
    expect(title.hasAttribute("data-escape-own"), "nothing to undo").toBe(false)
    const notTaken = fireEvent.keyDown(title, { key: "Escape" })
    expect(notTaken, "the field doesn't take the press").toBe(true)
    expect(title.value).toBe(`${NAME} v2`)
  }, SLOW)

  it("is what an emptied title, left, comes back to: nothing is sent, least of all the name the panel opened with", async () => {
    const title = await openA()
    rename(title, `${NAME} v2`)
    await settle()
    rename(title, "")
    await settle()
    expect(namePosts(), "the rename stands").toEqual([`${NAME} v2`])
    expect((screen.getByRole("textbox", { name: "Task name" }) as HTMLTextAreaElement).value).toBe(`${NAME} v2`)
  }, SLOW)
})

// DESIGN-REVIEWER-10 (HOUSE-2, 9 Dec): a rename refused once its panel has closed is said only by the client's toast,
// which read "Something went wrong" / "The server hit a problem": nothing named the task or the rename. Each rename
// says what didn't happen in usePost's failureTitle, carried to that toast: the name the task keeps, the last landed
// rename's after one. A subtask's rename, which its row never says in place, names the subtask, not its parent.
describe("a task's rename, refused where nothing on screen says it", () => {
  const titles = () => h.posts.filter((p) => p.apiEndpoint === PostEndpointUrl.UpdateTaskName).map((p) => p.failureTitle)

  it("names the task by the name it keeps", async () => {
    const title = await openA()
    rename(title, `${NAME} v2`)
    await settle()
    rename(title, `${NAME} v3`)
    await settle()
    expect(namePosts()).toEqual([`${NAME} v2`, `${NAME} v3`])
    expect(titles()).toEqual([`Couldn't rename “${NAME}”`, `Couldn't rename “${NAME} v2”`])
  }, SLOW)

  it("names a subtask by its own name", async () => {
    const step = { ...A, task_uuid: "7a6b5c4d-0000-4000-8000-000000000012", task_name: "Check the totals", task_sub_tasks: undefined }
    await openA({ task_sub_tasks: [step] })
    const row = screen.getByDisplayValue("Check the totals") as HTMLTextAreaElement
    act(() => row.focus())
    fireEvent.change(row, { target: { value: "Check the totals twice" } })
    fireEvent.keyDown(row, { key: "Enter" })
    await settle()
    expect(namePosts()).toEqual(["Check the totals twice"])
    expect(titles()).toEqual(["Couldn't rename “Check the totals”"])
  }, SLOW)
})
