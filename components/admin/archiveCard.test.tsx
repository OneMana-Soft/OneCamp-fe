import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { pinTestClock } from "@/lib/testing/testClock"

type Answer = { data?: unknown; isLoading?: boolean; isError?: unknown }
let answers: Record<string, Answer> = {}
const refetch = vi.fn()
vi.mock("@/hooks/useFetch", () => ({
  useFetch: (url: string) => ({ ...(answers[url] ?? { data: undefined }), mutate: refetch }),
}))
vi.mock("@/hooks/useResilientPolling", () => ({ useResilientPolling: () => {} }))
vi.mock("@/components/mqtt/mqttContext", async (orig) => ({ ...(await orig<object>()), useMqtt: () => ({ connectionState: { isConnected: true } }) }))
vi.mock("react-redux", () => ({ useDispatch: () => vi.fn() }))
const post = vi.fn()
const put = vi.fn()
vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({ default: { post: (...a: unknown[]) => post(...a), put: (...a: unknown[]) => put(...a) } }))
vi.mock("@/context/MediaQueryContext", () => ({ useMedia: () => ({ isMobile: false, isDesktop: true }) }))
const toast = vi.fn()
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }), toast: (...a: unknown[]) => toast(...a) }))

const { default: ArchiveCard, duration } = await import("./ArchiveCard")

// The runs' dates are read against one today on any day the suite runs.
pinTestClock()

const POLICIES = "/admin/archive/policies"
const JOBS = "/admin/archive/jobs"
const STATS = "/admin/archive/stats"

const policy = { id: "p1", entity_type: "posts", retention_days: 365, auto_archive: true, archive_completed_tasks: false, archive_inactive_channels_days: 90, compress_attachments: false, created_at: "", updated_at: "" }
const job = (id: string, status: string, over: Record<string, unknown> = {}) => ({
  id,
  entity_type: "posts",
  status,
  started_at: "2026-10-05T02:00:00Z",
  items_processed: 4218,
  items_archived: 4186,
  items_failed: 0,
  created_at: "2026-10-05T02:00:00Z",
  ...over,
})
const stats = { total_archived_posts: 18432, total_archived_chats: 6210, total_archived_tasks: 1874, total_archived_recordings: 23, total_archived_attachments: 1129, total_archived_docs: 47 }

afterEach(() => {
  cleanup()
  answers = {}
  refetch.mockReset()
  post.mockReset()
  put.mockReset()
  toast.mockReset()
})

describe("the archive card", () => {
  // A failed read said "No archive policies configured." and "No archive jobs
  // have been run yet.": claims about the workspace, with nothing to do.
  it("says the rules couldn't load, with Try again, not that there are none", () => {
    answers = { [POLICIES]: { isError: new Error("Network Error") }, [JOBS]: { data: { jobs: [] } }, [STATS]: { data: { stats } } }
    render(<ArchiveCard />)
    expect(screen.getByText("Couldn't load the archive rules")).toBeTruthy()
    expect(screen.queryByText(/No archive policies/)).toBeNull()
    fireEvent.click(screen.getAllByRole("button", { name: "Try again" })[0])
    expect(refetch).toHaveBeenCalled()
  })

  it("says the history couldn't load, not that nothing has run", () => {
    answers = { [POLICIES]: { data: { policies: [policy] } }, [JOBS]: { isError: new Error("Network Error") }, [STATS]: { data: { stats } } }
    render(<ArchiveCard />)
    expect(screen.getByText("Couldn't load the archive history")).toBeTruthy()
    expect(screen.queryByText(/No archive jobs/)).toBeNull()
  })

  // Status was raw blue and grey with an icon beside every word, a spinning
  // one while running; a run still going showed "—" for its time.
  it("says where each run stands in status tokens, with no icon and no dash", () => {
    answers = {
      [POLICIES]: { data: { policies: [policy] } },
      [JOBS]: { data: { jobs: [job("j1", "running"), job("j2", "cancelled", { completed_at: "2026-10-05T02:01:48Z" })] } },
      [STATS]: { data: { stats } },
    }
    const { container } = render(<ArchiveCard />)
    const history = screen.getByRole("list", { name: "Archive history" })
    expect(history.innerHTML).not.toMatch(/(?:bg|text|border)-(?:blue|gray)-\d/)
    expect(screen.getByText("Archiving")).toBeTruthy()
    expect(screen.getByText("Cancelled")).toBeTruthy()
    expect(container.textContent).not.toMatch(/—/)
  })

  // The counts sat beside grey chips; each kind now has its own tile, the same
  // one as in its rule and its history.
  // Design v3 (A13, §1.5): a kind of thing is a category, so a neutral mark, never a hue.
  it("shows each kind's count beside its neutral mark", () => {
    answers = { [POLICIES]: { data: { policies: [policy] } }, [JOBS]: { data: { jobs: [] } }, [STATS]: { data: { stats } } }
    render(<ArchiveCard />)
    const counts = screen.getByRole("list", { name: "Archived so far" })
    expect(counts.querySelector("[data-archive-mark]")?.className).toContain("archive-mark")
    expect(counts.querySelector("[class*='hue-']")).toBeNull()
    expect(counts.textContent).toContain("18,432")
    expect(counts.textContent).toContain("Channel posts")
  })

  it("says why undoing a run was refused, in plain words", async () => {
    answers = {
      [POLICIES]: { data: { policies: [policy] } },
      [JOBS]: { data: { jobs: [job("j1", "completed", { completed_at: "2026-10-05T02:01:48Z" })] } },
      [STATS]: { data: { stats } },
    }
    post.mockRejectedValue({ response: { status: 409, data: { code: "archive_running", error: "an archive job is already running" } } })
    render(<ArchiveCard />)
    fireEvent.keyDown(screen.getByRole("button", { name: "Actions for the channel posts run" }), { key: "Enter" })
    fireEvent.click(await screen.findByRole("menuitem", { name: "Restore what this run archived" }))
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Couldn't restore what this run archived", description: "Archiving is running right now. Try again when it finishes." }),
      ),
    )
  })

  // The server has undone a documents run since 11 Oct (backend 30023f1f2:
  // only the docs it archived that are archived still), and the card never
  // offered it: documents were left off the runs it can undo since May.
  it("offers to undo a documents run, and never a recordings run", async () => {
    answers = {
      [POLICIES]: { data: { policies: [policy] } },
      [JOBS]: { data: { jobs: [job("d1", "completed", { entity_type: "docs" }), job("r1", "completed", { entity_type: "recordings" })] } },
      [STATS]: { data: { stats } },
    }
    post.mockResolvedValue({ data: { count: 3 } })
    render(<ArchiveCard />)
    expect(screen.queryByRole("button", { name: "Actions for the recordings run" })).toBeNull()
    fireEvent.keyDown(screen.getByRole("button", { name: "Actions for the documents run" }), { key: "Enter" })
    fireEvent.click(await screen.findByRole("menuitem", { name: "Restore what this run archived" }))
    await waitFor(() => expect(post).toHaveBeenCalledWith("/admin/archive/undo/d1", undefined, expect.anything()))
  })

  // An undo restores only what its run holds deleted still (backend UNDO
  // ruling, 9 Dec 2026): one deleted again since stays archived, and the
  // server says how many as "left". The toast said everything was back
  // whatever it answered (CODE-REVIEWER-898 item 4).
  it("says how many stayed archived when an undo left some, and that all are back when it left none", async () => {
    for (const [answer, description, tone] of [
      [{ count: 3, left: 2 }, "2 stayed archived: deleted again after this run.", "info"],
      [{ count: 3, left: 0 }, "They are back where they were.", "success"],
    ] as const) {
      answers = {
        [POLICIES]: { data: { policies: [policy] } },
        [JOBS]: { data: { jobs: [job("j1", "completed", { completed_at: "2026-10-05T02:01:48Z" })] } },
        [STATS]: { data: { stats } },
      }
      post.mockResolvedValue({ data: { msg: "restored", ...answer } })
      render(<ArchiveCard />)
      fireEvent.keyDown(screen.getByRole("button", { name: "Actions for the channel posts run" }), { key: "Enter" })
      fireEvent.click(await screen.findByRole("menuitem", { name: "Restore what this run archived" }))
      await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Restored 3 items", description, tone })))
      cleanup()
      toast.mockReset()
      post.mockReset()
    }
  })

  // R3 (23 Oct 2026): an undo cut part way left the run "completed" with part
  // of it deleted, and nothing said so. A run whose undo began and hasn't
  // finished says it's partly restored, and Restore finishes it.
  it("says a run is partly restored, offers to finish it, and reads the runs again when an undo fails", async () => {
    answers = {
      [POLICIES]: { data: { policies: [policy] } },
      [JOBS]: { data: { jobs: [job("j1", "partial", { completed_at: "2026-10-05T02:01:48Z", error_message: "the graph stopped answering" })] } },
      [STATS]: { data: { stats } },
    }
    post.mockRejectedValue({ response: { status: 500, data: { error: "the graph stopped answering" } } })
    render(<ArchiveCard />)
    expect(screen.getByText("Partly restored")).toBeTruthy()
    fireEvent.keyDown(screen.getByRole("button", { name: "Actions for the channel posts run" }), { key: "Enter" })
    fireEvent.click(await screen.findByRole("menuitem", { name: "Restore what this run archived" }))
    await waitFor(() => expect(post).toHaveBeenCalledWith("/admin/archive/undo/j1", undefined, expect.anything()))
    await waitFor(() => expect(refetch).toHaveBeenCalled())
  })

  // A partial run whose undo is at work (begun in another tab, or by another
  // admin) offered Undo too, and a second whole undo began while the first
  // still ran (CODE-REVIEWER-23, SF1 on R3, 24 Oct 2026).
  it("says a run being undone is restoring, and offers no second undo", () => {
    answers = {
      [POLICIES]: { data: { policies: [policy] } },
      [JOBS]: { data: { jobs: [job("j1", "partial", { undoing: true })] } },
      [STATS]: { data: { stats } },
    }
    render(<ArchiveCard />)
    const run = screen.getByRole("list", { name: "Archive history" }).querySelector("[data-archive-run]") as HTMLElement
    expect(within(run).getByText("Restoring…")).toBeTruthy()
    expect(within(run).queryByText("Partly restored")).toBeNull()
    expect(within(run).queryByRole("button", { name: "Actions for the channel posts run" })).toBeNull()
  })

  it("says an undo was refused because one is at work already", async () => {
    answers = {
      [POLICIES]: { data: { policies: [policy] } },
      [JOBS]: { data: { jobs: [job("j1", "partial")] } },
      [STATS]: { data: { stats } },
    }
    post.mockRejectedValue({ response: { status: 409, data: { code: "undo_running", msg: "this run is being restored already" } } })
    render(<ArchiveCard />)
    fireEvent.keyDown(screen.getByRole("button", { name: "Actions for the channel posts run" }), { key: "Enter" })
    fireEvent.click(await screen.findByRole("menuitem", { name: "Restore what this run archived" }))
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Couldn't restore what this run archived", description: "This run is being restored already. It finishes on its own." }),
      ),
    )
    await waitFor(() => expect(refetch).toHaveBeenCalled())
  })
})

// One frame for every admin tab: Archive was a bordered Card with a p-4
// header, its title 17px right and down of every other tab's, and its three
// parts sat in it as boxes.
describe("the archive section's frame", () => {
  const loaded = () => ({
    [POLICIES]: { data: { policies: [policy] } },
    [JOBS]: { data: { jobs: [job("j1", "completed", { completed_at: "2026-10-05T02:01:48Z", items_failed: 4 })] } },
    [STATS]: { data: { stats } },
  })

  it("draws no title of its own, keeps Restore items at its top, and its parts as sections", () => {
    answers = loaded()
    const { container } = render(<ArchiveCard />)
    const region = screen.getByRole("region", { name: "Archive" })
    expect(region.querySelector("h1")).toBeNull()
    expect(container.querySelector(".rounded-xl")).toBeNull()
    const action = region.querySelector("[data-archive-actions]") as HTMLElement
    expect(within(action).getByRole("button", { name: "Restore items" })).toBeTruthy()
    for (const name of ["Archived so far", "Rules", "History"]) {
      expect(screen.getByRole("heading", { level: 2, name })).toBeTruthy()
    }
  })

  // Linear's sentence-form setting: the rule's one number is an inline select that saves at once.
  it("reads each rule as a sentence whose number saves the moment it changes", async () => {
    answers = loaded()
    put.mockResolvedValue({})
    render(<ArchiveCard />)
    const rule = document.querySelector("[data-archive-rule='posts']") as HTMLElement
    expect(rule.textContent).toMatch(/Archive channel posts older than.*every hour\./)
    const select = within(rule).getByRole("combobox") as HTMLSelectElement
    expect(select.value).toBe("365")
    fireEvent.change(select, { target: { value: "90" } })
    await waitFor(() => expect(put).toHaveBeenCalledWith("/admin/archive/policies/posts", { retention_days: 90, auto_archive: true }, expect.anything()))
    expect((await within(rule).findAllByText("Saved")).length).toBeGreaterThan(0)
  })

  it("puts the select back, with the reason, when the server refuses", async () => {
    answers = loaded()
    put.mockRejectedValue({ response: { status: 400, data: { msg: "Too short for this kind." } } })
    render(<ArchiveCard />)
    const rule = document.querySelector("[data-archive-rule='posts']") as HTMLElement
    const select = within(rule).getByRole("combobox") as HTMLSelectElement
    fireEvent.change(select, { target: { value: "30" } })
    expect(await within(rule).findByRole("alert")).toBeTruthy()
    expect(select.value).toBe("365")
  })

  // The bar's status: a dot and a word, where a run was a tinted pill.
  it("says where a run stands as a dot and a word, and its facts on one dotted line", () => {
    answers = loaded()
    render(<ArchiveCard />)
    const history = screen.getByRole("list", { name: "Archive history" })
    const done = within(history).getByText("Done")
    expect(done.getAttribute("data-status-word")).toBe("success")
    expect(done.className).not.toMatch(/border|bg-success\/10/)
    const meta = history.querySelector("li p") as HTMLElement
    expect(meta.textContent).toMatch(/4,186 archived · 4 failed · took 1m 48s/)
    expect(within(history).getByText("4 failed").className).toContain("text-danger-ink")
  })

  it("draws each rule and run as a card row with its 28px mark", () => {
    answers = loaded()
    render(<ArchiveCard />)
    for (const name of ["Archive rules", "Archive history"]) {
      const row = screen.getByRole("list", { name }).querySelector("li") as HTMLElement
      expect(row.className).toContain("set-row")
      expect(row.querySelector(".archive-mark")).toBeTruthy()
    }
  })

  it("says nothing has been archived yet inside its card, not a boxed line", () => {
    answers = { [POLICIES]: { data: { policies: [] } }, [JOBS]: { data: { jobs: [] } }, [STATS]: { data: { stats } } }
    render(<ArchiveCard />)
    expect(screen.getByText("No archive rules on this server").closest("[data-settings-card]")).toBeTruthy()
    expect(screen.getByText("Nothing archived yet").closest("[data-settings-card]")).toBeTruthy()
    expect(document.querySelector("p.rounded-lg")).toBeNull()
  })

  it("says the server's reason for a failed read", () => {
    answers = {
      [POLICIES]: { isError: { response: { status: 403, data: { msg: "Only admins can see the archive rules." } } } },
      [JOBS]: { data: { jobs: [] } },
      [STATS]: { data: { stats } },
    }
    render(<ArchiveCard />)
    expect(screen.getByText("Only admins can see the archive rules.")).toBeTruthy()
  })

  it("says how long a run took as a person says it", () => {
    const at = (s: number) => new Date(Date.UTC(2026, 9, 5, 2, 0, s)).toISOString()
    expect(duration({ started_at: at(0), completed_at: new Date(Date.UTC(2026, 9, 5, 2, 0, 0, 108)).toISOString() })).toBe("108ms")
    expect(duration({ started_at: at(0), completed_at: at(41) })).toBe("41s")
    expect(duration({ started_at: at(0), completed_at: at(108) })).toBe("1m 48s")
    expect(duration({ started_at: at(0), completed_at: at(373) })).toBe("6m 13s")
    expect(duration({ started_at: at(0), completed_at: at(360) })).toBe("6m")
    expect(duration({ started_at: at(0) })).toBe("")
  })
})
