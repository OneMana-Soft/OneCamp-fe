import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { Provider } from "react-redux"

// UX-PROJECTS-H2 (PROJECTS-20, PROJECTS-15's composer half). New task lists
// the projects its reader may add tasks to (GET /project/forNewTask): a
// member's as well as an admin's. It read the projects the reader admins, so
// C on My tasks listed none of a member's projects, and a member's project,
// when there was one, had nobody to give the task to. Its people come with
// the reader first, then the rest by name; I gives the task to the reader.

const ME = "u-maya"
const launch = {
  project_uuid: "p1",
  project_name: "Launch",
  project_team: { team_name: "Product" },
  project_members: [{ user_uuid: "u-zed", user_name: "Zed" }, { user_uuid: ME, user_name: "Maya" }, { user_uuid: "u-ann", user_name: "ann" }],
}
const asked: string[] = []
const askedOnce: string[] = []
const ready = { data: { data: [launch] }, isLoading: false, mutate: () => {} }
let lists: unknown = ready
vi.mock("@/hooks/useFetch", () => {
  const nothing = { data: undefined, isLoading: false, mutate: () => {} }
  return {
    useFetch: (key: string) => {
      if (key) asked.push(key)
      return key === "/project/forNewTask" ? lists : nothing
    },
    useFetchOnlyOnce: (key: string) => {
      if (key) askedOnce.push(key)
      return key === "/user/profile" ? { data: { data: { user_uuid: ME } } } : { data: undefined }
    },
  }
})
vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({ default: { get: async () => ({ data: undefined }) } }))
const send = vi.fn(async () => ({ task_uuid: "t1" }))
vi.mock("@/hooks/usePost", () => ({ usePost: () => ({ makeRequest: send, isSubmitting: false }) }))
vi.mock("@/hooks/useUploadFile", () => ({ useUploadFile: () => ({ makeRequestToUploadToCreateTask: () => {} }) }))
vi.mock("@/hooks/useTaskUpdate", () => ({ useTaskUpdate: () => ({ optimisticCreateTask: () => {}, optimisticDeleteTask: () => {}, revalidateTaskKeys: () => {} }) }))
vi.mock("@/components/textInput/textInput", () => ({ default: () => null }))
vi.mock("@/context/MediaQueryContext", () => ({ useMedia: () => ({ isMobile: false, isDesktop: true }) }))

const { default: store } = await import("@/store/store")
const { default: TaskCreateForm } = await import("./taskCreateForm")

afterEach(() => {
  cleanup()
  asked.length = 0
  askedOnce.length = 0
  lists = ready
  send.mockClear()
  localStorage.clear()
})

const form = () =>
  render(
    <Provider store={store}>
      <TaskCreateForm assignToMe />
    </Provider>,
  )

describe("New task's projects", () => {
  it("are the ones the reader may add tasks to: pressing C on My tasks starts in a member's project", () => {
    form()
    expect(asked).toContain("/project/forNewTask")
    expect(asked).not.toContain("/project/projectListByAdminUID")
    expect(screen.getByRole("button", { name: /Launch/ })).toBeTruthy()
  })

  it("say why there are none, or that the read failed, and never offer a Create that can't go anywhere", () => {
    lists = { data: { data: [] }, isLoading: false, mutate: () => {} }
    form()
    expect(screen.getByText("No project you can add tasks to yet. Ask a project's admin to add you.")).toBeTruthy()
    expect((screen.getByRole("button", { name: "Create task" }) as HTMLButtonElement).disabled).toBe(true)
    cleanup()
    lists = { data: undefined, isError: new Error("503"), isLoading: false, mutate: () => {} }
    form()
    expect(screen.getByRole("button", { name: /Couldn't load your projects\. Try again/ })).toBeTruthy()
    expect(screen.queryByText("Loading your projects…")).toBeNull()
  })
})

describe("New task's people", () => {
  it("come with the reader first, as Me, then the rest by name", async () => {
    form()
    // From My tasks the task is the reader's at first; open the picker from the chip.
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: /^Assignee: / })))
    // What each row says, past its avatar (decorative, aria-hidden: the name beside it says who).
    const said = (o: Element) => [...o.childNodes].filter((n) => !(n instanceof Element && n.getAttribute("aria-hidden") === "true")).map((n) => n.textContent).join("").trim()
    const rows = within(screen.getByRole("listbox")).getAllByRole("option").map(said)
    expect(rows).toEqual(["MeI", "ann", "Zed"])
  })

  it("gives the task to the reader with I, away from the title", async () => {
    render(
      <Provider store={store}>
        <TaskCreateForm />
      </Provider>,
    )
    expect(screen.getByRole("button", { name: "Pick someone" })).toBeTruthy()
    // Typed in the title, I is a letter.
    await act(async () => void fireEvent.keyDown(screen.getByLabelText("Task title"), { key: "i" }))
    expect(screen.getByRole("button", { name: "Pick someone" })).toBeTruthy()
    await act(async () => void fireEvent.keyDown(screen.getByRole("button", { name: /^Status/ }), { key: "i" }))
    expect(screen.getByRole("button", { name: "Assignee: Maya" })).toBeTruthy()
    // Who "Me" is comes from the shell's own read (the same SWR key), so it asks nothing new.
    expect(new Set(askedOnce)).toEqual(new Set(["/user/profile"]))
  })
})
