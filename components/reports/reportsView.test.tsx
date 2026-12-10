import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import type { Report } from "@/lib/reports"
import { pinTestClock } from "@/lib/testing/testClock"

pinTestClock()

const report: Report = {
  weeks: ["2026-09-28", "2026-10-05"],
  done: [3, 1],
  added: [2, 4],
  hours: [1.5, 2],
  open: 6,
  overdue: 2,
  due_this_week: 1,
  done_total: 4,
  on_time_percent: 75,
  projects: [{ project_uuid: "q4", project_name: "Q4 launch", to_do: 3, in_progress: 2, in_review: 1, overdue: 2, done: 4 }],
  people: [
    { user_uuid: "maya", user_name: "Maya Chen", to_do: 1, in_progress: 1, in_review: 0, overdue: 1, done: 3 },
    { to_do: 2, in_progress: 0, in_review: 0, overdue: 0, done: 0 },
  ],
  priorities: [{ priority: "high", open: 2, overdue: 1 }],
  all_projects: [
    { project_uuid: "q4", project_name: "Q4 launch" },
    { project_uuid: "site", project_name: "Website" },
  ],
  truncated: false,
}

let answer: { data?: { data: Report }; isLoading?: boolean; isError?: unknown } = { data: { data: report } }
const asked: string[] = []
// Who the reader is (L32): asked only for My tasks' view, whose report keeps to their own work.
const SAM = { data: { data: { uid: "0x5a" } } }
let profile: { data?: typeof SAM.data; isError?: unknown } = SAM
const askedMe: string[] = []
const askMeAgain = vi.fn()
vi.mock("@/hooks/useFetch", () => ({
  useFetch: (url: string) => {
    asked.push(url)
    return { ...answer, mutate: vi.fn() }
  },
  useFetchOnlyOnce: (url: string) => {
    if (url) askedMe.push(url)
    return url ? { ...profile, mutate: askMeAgain } : { mutate: askMeAgain }
  },
}))
vi.mock("@/hooks/useUserAvatar", () => ({ useUserAvatar: () => ({ src: undefined }) }))
vi.mock("@/lib/utils/timeZone", () => ({ browserTZ: () => "Asia/Kolkata" }))
// The address a report was opened from (B9-b1): none, unless a test sets one.
let address = new URLSearchParams()
const replace = vi.fn()
vi.mock("next/navigation", () => ({ useSearchParams: () => address, useRouter: () => ({ replace }) }))
const download = vi.fn(() => true)
vi.mock("@/lib/utils/file/downloadTextFile", () => ({ downloadTextFile: (...a: unknown[]) => download(...(a as [])) }))

// Add to dashboard is drawn by its own piece: here, what Reports hands it.
const added = vi.fn()
vi.mock("@/components/dashboards/addToDashboardPiece", () => ({ AddToDashboardDialog: (p: unknown) => (added(p), null), warmAddToDashboard: () => {} }))

const { ReportsView } = await import("@/components/reports/ReportsView")
// The report's charts draw through components/charts/svgChartPart, a lazy part: its code is in before a test draws
// one, as the page has it in when it first draws (V-1320).
await (await import("@/components/charts/svgChartPart")).warmSvgChart()

beforeEach(() => {
  localStorage.clear()
  address = new URLSearchParams()
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  asked.length = 0
  askedMe.length = 0
  answer = { data: { data: report } }
  profile = SAM
})

describe("ReportsView", () => {
  it("draws its controls in the overview's band, flush under the tabs at 28 px, and the report inset under it (PTC-7)", () => {
    const { container } = render(<ReportsView />)
    const frame = container.querySelector("[data-reports]")!
    const band = frame.firstElementChild as HTMLElement
    expect(band.hasAttribute("data-work-toolbar")).toBe(true)
    expect(band.className).not.toMatch(/\bpx-6\b/)
    for (const control of [screen.getByRole("combobox", { name: "Weeks" }), screen.getByRole("button", { name: /Download CSV/ })]) {
      expect(control.className).not.toMatch(/\bh-8\b/)
    }
    expect(screen.getByRole("combobox", { name: "Weeks" }).className).toMatch(/\bh-7\b/)
    expect((band.nextElementSibling as HTMLElement).className).toMatch(/\bpx-6\b/)
  })

  it("answers the weekly review: what's open and overdue, what got done and on time, the hours", () => {
    render(<ReportsView />)
    expect(screen.getByText("2 overdue")).toBeTruthy()
    expect(screen.getByText("75% by their due date")).toBeTruthy()
    expect(screen.getByText("3.5")).toBeTruthy()
    expect(screen.getByText("Done and added each week")).toBeTruthy()
    expect(screen.getByText("Hours logged each week")).toBeTruthy()
  })

  it("breaks open work down by project, person and priority", () => {
    render(<ReportsView />)
    expect(screen.getByRole("link", { name: "Q4 launch" }).getAttribute("href")).toContain("/q4")
    expect(screen.getByText("Maya Chen")).toBeTruthy()
    expect(screen.getByText("Nobody")).toBeTruthy()
    expect(screen.getByRole("img", { name: "3 to do, 2 in progress, 1 in review" })).toBeTruthy()
    expect(screen.getByText("High")).toBeTruthy()
  })

  it("opened from a list or board view, asks for that view's project and filters, says so, and lets it go (B9-b1)", () => {
    address = new URLSearchParams({ view: "reports", projects: "p1", filters: '[{"id":"task_priority","value":["high"]}]', name: "High work" })
    render(<ReportsView />)
    expect(asked.filter(Boolean)[0]).toBe("/project/report?tz=Asia%2FKolkata&weeks=12&projects=p1&filters=%5B%7B%22id%22%3A%22task_priority%22%2C%22value%22%3A%5B%22high%22%5D%7D%5D")
    fireEvent.click(screen.getByRole("button", { name: "Show all work, not only High work" }))
    expect(replace).toHaveBeenCalledWith("/app/project?view=reports")
  })

  it("names a view never saved by its project, and puts that project in the picker (B9-b1)", () => {
    address = new URLSearchParams({ view: "reports", projects: "q4", filters: '[{"id":"task_priority","value":["high"]}]' })
    render(<ReportsView />)
    expect(screen.getByRole("button", { name: "Show all work, not only Q4 launch, filtered" })).toBeTruthy()
    expect(screen.getByRole("button", { name: /^Projects: Q4 launch/ })).toBeTruthy()
    expect(askedMe).toEqual([])
  })

  // L32: My tasks' view has no one project; its report is the reader's own work, in all their projects.
  it("opened from My tasks, waits for who the reader is, then asks for their own work with no projects (L32)", () => {
    address = new URLSearchParams({ view: "reports", mine: "1", filters: '[{"id":"task_priority","value":["high"]}]' })
    profile = {}
    const { rerender } = render(<ReportsView />)
    expect(askedMe[0]).toBe("/user/profile")
    expect(asked.filter(Boolean)).toEqual([])
    profile = SAM
    rerender(<ReportsView />)
    const q = new URL(asked.filter(Boolean).at(-1)!, "http://x").searchParams
    expect(q.get("projects")).toBeNull()
    expect(JSON.parse(q.get("filters")!)).toEqual([{ id: "task_priority", value: ["high"] }, { id: "task_assignee_name", value: ["0x5a"] }])
    expect(screen.getByRole("button", { name: "Show all work, not only My tasks, filtered" })).toBeTruthy()
    expect(screen.getByRole("button", { name: /^Projects: All projects/ })).toBeTruthy()
  })

  it("opened from My tasks, says so when who the reader is can't be read, and Try again asks again (L32)", () => {
    address = new URLSearchParams({ view: "reports", mine: "1" })
    profile = { isError: new Error("offline") }
    answer = {} // no report is asked without who the reader is
    render(<ReportsView />)
    expect(asked.filter(Boolean)).toEqual([])
    expect(screen.getByText(/couldn.t load/i)).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Try again" }))
    expect(askMeAgain).toHaveBeenCalledTimes(1)
  })

  it("asks for the weeks and zone it shows, and downloads what it shows", async () => {
    render(<ReportsView />)
    // Once, after the remembered choices are read: nothing asked before them.
    expect(asked.filter(Boolean)[0]).toBe("/project/report?tz=Asia%2FKolkata&weeks=12")
    expect(new Set(asked.filter(Boolean)).size).toBe(1)
    fireEvent.click(screen.getByRole("button", { name: /Download CSV/ }))
    // The CSV's writer is a chunk of its own (lib/reportCSV), fetched as it is asked for.
    await vi.waitFor(() => expect(download).toHaveBeenCalledWith("onecamp-report-2026-10-05.csv", expect.stringContaining("Q4 launch"), "text/csv"))
  })

  it("says what to do when there are no projects to report on", () => {
    answer = { data: { data: { ...report, all_projects: [], projects: [], people: [] } } }
    render(<ReportsView />)
    expect(screen.getByText("No report yet")).toBeTruthy()
  })

  it("says so when the chosen weeks hold nothing", () => {
    answer = { data: { data: { ...report, open: 0, done_total: 0 } } }
    render(<ReportsView />)
    expect(screen.getByText("Nothing open or done in these weeks")).toBeTruthy()
  })

  it("keeps its controls while a report loads or fails, so a choice can be changed", () => {
    answer = { data: undefined, isLoading: false, isError: new Error("no") }
    render(<ReportsView />)
    expect(screen.getByText(/couldn.t load/i)).toBeTruthy()
    expect(screen.getByRole("combobox", { name: "Weeks" })).toBeTruthy()
  })

  // B9-b4 (CR-B14 W12): Add to dashboard adds the report's question as it stands: the projects picked, or the
  // view it was opened from with that view's filters, and its weeks; one project's dashboards are offered too.
  it("adds its question to a dashboard as it stands: the projects picked, or a view's project and filters", () => {
    localStorage.setItem("oc_report_projects", JSON.stringify(["q4"]))
    localStorage.setItem("oc_report_weeks", "4")
    render(<ReportsView />)
    fireEvent.click(screen.getByRole("button", { name: "Add to dashboard" }))
    expect(added).toHaveBeenLastCalledWith(expect.objectContaining({ preset: { kind: "throughput", query: { projects: ["q4"], filters: undefined, weeks: 4 } }, project: "q4" }))
    cleanup()
    address = new URLSearchParams({ view: "reports", projects: "p1", filters: '[{"id":"task_priority","value":["high"]}]', name: "High work" })
    render(<ReportsView />)
    fireEvent.click(screen.getByRole("button", { name: "Add to dashboard" }))
    expect(added).toHaveBeenLastCalledWith(
      expect.objectContaining({ preset: { kind: "throughput", query: { projects: ["p1"], filters: [{ id: "task_priority", value: ["high"] }], weeks: 4 } }, project: "p1" }),
    )
  })

  it("forgets a remembered project that's gone instead of showing an empty report", () => {
    localStorage.setItem("oc_report_projects", JSON.stringify(["gone"]))
    render(<ReportsView />)
    expect(screen.getByRole("button", { name: /Projects: All projects/ })).toBeTruthy()
    expect(JSON.parse(localStorage.getItem("oc_report_projects") || "null")).toEqual([])
  })

  it("stands its figures on one sunken band, with the week's change in words and a sparkline (design v3, W44)", () => {
    const { container } = render(<ReportsView />)
    const strip = container.querySelector("[data-kpi-strip]")!
    expect(strip.className).toContain("bg-sunken")
    expect(strip.querySelectorAll("[data-kpi]")).toHaveLength(4)
    // Done went 3 → 1: down 2, in danger ink and in words.
    const down = strip.querySelector("[data-delta='down']")!
    expect(down.textContent).toBe("↓ 2 on last week")
    expect(down.className).toContain("text-danger-ink")
    expect(strip.querySelectorAll("[data-spark]").length).toBeGreaterThan(0)
  })

  it("draws what each project got done in that project's own hue", async () => {
    const { hueFor } = await import("@/lib/campHue")
    const { container } = render(<ReportsView />)
    const bar = container.querySelector<HTMLElement>("[data-done-bar='q4']")!
    expect(bar.getAttribute("data-hue")).toBe(hueFor("q4"))
    expect(bar.style.background).toBe(`var(--camp-${hueFor("q4")})`)
  })

  it("says so in a sentence when nothing was done or added", () => {
    answer = { data: { data: { ...report, done: [0, 0], added: [0, 0] } } }
    const { container } = render(<ReportsView />)
    expect(container.querySelector("[data-chart-empty]")!.textContent).toBe("Nothing done or added in these 12 weeks.")
  })

  it("draws how long work takes from a chunk of its own once the report is in, and its rows join the CSV (B9-a)", async () => {
    const s = (n: number, p50: number) => ({ n, p25: p50, p50, p85: p50, p95: p50 })
    const insights = {
      cycle: s(1, 30),
      lead: s(1, 60),
      triage: s(0, 0),
      age: s(2, 100),
      in_status: [{ status: "todo", ...s(1, 10) }],
      points: [{ task_uuid: "t1", task_name: "Ship the page", done_at: "2026-10-06T10:00:00Z", cycle: 30, lead: 60, project_uuid: "q4" }],
      points_capped: false,
      slices: [{ by: "project" as const, key: "q4", name: "Q4 launch", cycle: s(1, 30), lead: s(1, 60), age: s(2, 100) }],
    }
    // A server before insights: no section, and the CSV as it was.
    render(<ReportsView />)
    expect(screen.queryByRole("region", { name: "How long work takes" })).toBeNull()
    cleanup()
    answer = { data: { data: { ...report, insights } } }
    render(<ReportsView />)
    expect(await screen.findByRole("region", { name: "How long work takes" })).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: /Download CSV/ }))
    await vi.waitFor(() =>
      expect(download).toHaveBeenCalledWith(
        "onecamp-report-2026-10-05.csv",
        expect.stringMatching(/^Week starting,[\s\S]*Maya Chen[\s\S]*\nCycle time \(started to done\),1,30,[\s\S]*\nShip the page,2026-10-06T10:00:00Z,30,60,Q4 launch,/),
        "text/csv",
      ),
    )
  })
})
