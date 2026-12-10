import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"

// UX-PROJECTS-H2: "Extract tasks" (from a conversation or a meeting) makes its
// tasks in a project the reader may add tasks to (GET /project/forNewTask), a
// member's as well as an admin's. It read the projects the reader admins, so a
// member had nowhere to put them, and a failed read looked like none.

const asked: string[] = []
let answer: unknown
vi.mock("@/hooks/useFetch", () => ({ useFetch: (key: string) => (key && asked.push(key), answer) }))
// One toast for every render, as the real hook's: a new one each time would run the extract again.
const toaster = { toast: vi.fn() }
vi.mock("@/hooks/use-toast", () => ({ useToast: () => toaster }))
vi.mock("@/components/common/withFeature", () => ({ withAI: <P,>(C: P) => C }))
vi.mock("@/services/taskExtractService", () => ({
  extractTasks: async () => ({ enabled: true, scanned_count: 4, tasks: [{ title: "Send the deck" }] }),
  createTasksFromExtraction: vi.fn(),
}))

const { default: ExtractTasksDialog } = await import("./ExtractTasksDialog")

afterEach(() => {
  cleanup()
  asked.length = 0
})

const dialog = () => render(<ExtractTasksDialog open onOpenChange={() => {}} sourceType="channel" sourceId="c1" />)

describe("Extract tasks' projects", () => {
  it("are the ones the reader may add tasks to, a member's too, and it says why when there are none or the read failed", async () => {
    answer = { data: { data: [{ project_uuid: "p1", project_name: "Launch" }] }, isLoading: false, mutate: () => {} }
    dialog()
    expect(await screen.findByText("Send the deck")).toBeTruthy()
    expect(asked).toContain("/project/forNewTask")
    expect(asked).not.toContain("/project/projectListByAdminUID")
    cleanup()
    answer = { data: { data: [] }, isLoading: false, mutate: () => {} }
    dialog()
    expect(await screen.findByText("No project you can add tasks to yet. Ask a project's admin to add you.")).toBeTruthy()
    cleanup()
    answer = { data: undefined, isError: new Error("503"), isLoading: false, mutate: () => {} }
    dialog()
    expect(await screen.findByRole("button", { name: /Couldn't load your projects\. Try again/ })).toBeTruthy()
  })
})
