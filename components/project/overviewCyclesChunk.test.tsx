import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import type { MockInstance } from "vitest"
import type { ReactNode } from "react"
import { SWRConfig } from "swr"

import type { ProjectOverview } from "@/lib/projectsOverview"
import { resetGrowForTests } from "@/hooks/useGrow"
import axiosInstance from "@/lib/axiosInstance"
import { isWorkloadKey } from "@/lib/workloadKey"

// The projects overview's loading rows (V-16). The Cycles view is a chunk of
// its own: while it is on its way, the view's own loading rows hold its place
// and the overview stays round it. A bare next/dynamic suspended up to the
// route's skeleton instead, and the Cycles view had no loading state.

const state = vi.hoisted(() => {
  let go = () => {}
  const chunk = new Promise<void>((resolve) => (go = resolve))
  let land = () => {}
  const timeline = new Promise<void>((resolve) => (land = resolve))
  return { chunk, go: () => go(), timeline, land: () => land(), loading: false, projects: undefined as ProjectOverview[] | undefined }
})

vi.mock("next/link", () => ({ default: ({ children, href, ...rest }: { children: ReactNode; href: string }) => <a href={href} {...rest}>{children}</a> }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), useSearchParams: () => new URLSearchParams() }))
vi.mock("react-redux", () => ({ useDispatch: () => vi.fn() }))
const media = vi.hoisted(() => ({ desktop: true }))
vi.mock("@/context/MediaQueryContext", () => ({ useMedia: () => ({ isDesktop: media.desktop, isMobile: !media.desktop }) }))
vi.mock("@/hooks/useProjectsOverview", () => ({ useProjectsOverview: () => ({ projects: state.projects, isLoading: state.loading, isError: false, mutate: vi.fn() }) }))
// Every project's milestones, which the overview reads after its list (linear-16): none here.
vi.mock("@/hooks/useMyMilestones", () => ({ useMyMilestones: () => new Map() }))
// Each project's forecast (linear-20) is its own tests': none here.
vi.mock("@/hooks/useProjectForecasts", () => ({ useProjectForecasts: () => undefined }))
// The app's "couldn't load" word for a read that fails: counted here, so a read the overview owns is seen to say nothing.
const told = vi.hoisted(() => vi.fn())
vi.mock("@/lib/http/loadFailure", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/http/loadFailure")>()), tellReadFailure: told }))
vi.mock("@/components/goals/GoalsView", () => ({ GoalsView: () => null }))
vi.mock("@/components/reports/ReportsView", () => ({ ReportsView: () => null }))
// The Timeline view's chunk too (head 2c): it arrives only when the test lets it.
vi.mock("@/components/project/ProjectsTimeline", async () => {
  await state.timeline
  return { ProjectsTimeline: ({ projects }: { projects: unknown[] }) => <div data-projects-timeline="">{projects.length} on the timeline</div> }
})
vi.mock("@/components/project/ProjectsWorkload", () => ({ ProjectsWorkload: () => null }))
// The Cycles view's chunk arrives only when the test lets it.
vi.mock("@/components/work/RunningCycles", async () => {
  await state.chunk
  return { RunningCycles: ({ compact }: { compact?: boolean }) => <div data-running-cycles="">{compact ? "cycles on a phone" : "cycles at a desk"}</div> }
})

import { ProjectsOverview } from "@/components/project/ProjectsOverview"

// Every read the overview makes is answered here and counted: the workload's
// (V-1704) is the one these rows ask about.
let get: MockInstance
// useFetch asks through axios's request(config), the URL in the config.
const workloadReads = () => get.mock.calls.filter(([config]) => isWorkloadKey(String((config as { url?: string }).url))).length
beforeEach(() => {
  window.localStorage.clear()
  resetGrowForTests()
  get = vi.spyOn(axiosInstance, "request").mockResolvedValue({
    data: { data: { people: [], tasks: [], undated: [], default_capacity: 5, default_hours: 40, truncated: false } },
  })
})
afterEach(() => {
  get.mockRestore()
  cleanup()
  media.desktop = true
  state.loading = false
  state.projects = undefined
})

describe("the projects overview's loading rows", () => {
  it("holds the Cycles view's place with its own loading rows while its chunk is on its way, then draws the view", async () => {
    state.projects = []
    render(<ProjectsOverview />)
    fireEvent.click(screen.getByRole("tab", { name: /Cycles/ }))
    const rows = screen.getByRole("status", { name: "Loading cycles" })
    expect(rows.children).toHaveLength(6)
    expect(rows.children[2].className).toContain("h-[56px]")
    // The overview stays round it: its views' tabs, Cycles chosen.
    expect(screen.getByRole("tab", { name: /Cycles/ }).getAttribute("aria-selected")).toBe("true")
    state.go()
    expect(await screen.findByText("cycles at a desk")).toBeTruthy()
    expect(screen.queryByRole("status", { name: "Loading cycles" })).toBeNull()
  })

  it("holds the Timeline view's place with the list's loading rows while its chunk is on its way, then draws the view", async () => {
    state.projects = [{ project_uuid: "p1", project_name: "Billing revamp", is_admin: 1, open: 2, done: 1, overdue: 0, due_soon: 0 }]
    render(<ProjectsOverview />)
    fireEvent.click(screen.getByRole("tab", { name: /Timeline/ }))
    const rows = screen.getByRole("status", { name: "Loading projects" })
    expect(rows.children).toHaveLength(6)
    expect(screen.getByRole("tab", { name: /Timeline/ }).getAttribute("aria-selected")).toBe("true")
    state.land()
    expect(await screen.findByText("1 on the timeline")).toBeTruthy()
    expect(screen.queryByRole("status", { name: "Loading projects" })).toBeNull()
  })

  it("holds the projects table's place with its header and five rows a project's row high", () => {
    state.loading = true
    const { unmount } = render(<ProjectsOverview />)
    const desk = screen.getByRole("status", { name: "Loading projects" })
    expect(desk.children).toHaveLength(6)
    expect(desk.children[0].className).toContain("h-8")
    expect(desk.children[1].className).toContain("h-[52px]")
    unmount()
    media.desktop = false
    render(<ProjectsOverview />)
    const phone = screen.getByRole("status", { name: "Loading projects" })
    expect(phone.children).toHaveLength(5)
    expect(phone.children[0].className).toContain("h-[72px]")
  })
})

// Lineup's away bands (V-1704) come from the read the Workload view makes. The
// overview makes it for Lineup, and only while Lineup is shown: the projects
// list and the other views ask for nothing new. Each row has a cache of its
// own, so what one row read is never another's.
describe("the projects overview's workload read", () => {
  const BILLING: ProjectOverview = { project_uuid: "p1", project_name: "Billing revamp", is_admin: 1, open: 2, done: 1, overdue: 0, due_soon: 0 }
  const show = () =>
    render(
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, shouldRetryOnError: false }}>
        <ProjectsOverview />
      </SWRConfig>,
    )
  // Long enough for a read a view started to have gone out.
  const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 30)))

  it("makes no workload read for the projects list, at a desk or on a phone", async () => {
    state.projects = [BILLING]
    const { unmount } = show()
    expect(await screen.findByText("Billing revamp")).toBeTruthy()
    await settle()
    expect(workloadReads()).toBe(0)
    unmount()
    media.desktop = false
    show()
    expect(await screen.findByText("Billing revamp")).toBeTruthy()
    await settle()
    expect(workloadReads()).toBe(0)
  })

  it("makes none for the Cycles, Goals and Reports views either", async () => {
    state.projects = [BILLING]
    state.go()
    show()
    for (const name of [/Cycles/, /Goals/, /Reports/]) {
      fireEvent.click(screen.getByRole("tab", { name }))
      await settle()
    }
    expect(workloadReads()).toBe(0)
  })

  it("makes exactly one while the Timeline view is shown", async () => {
    state.projects = [BILLING]
    state.land()
    show()
    fireEvent.click(screen.getByRole("tab", { name: /Timeline/ }))
    expect(await screen.findByText("1 on the timeline")).toBeTruthy()
    await waitFor(() => expect(workloadReads()).toBe(1))
    await settle()
    expect(workloadReads()).toBe(1)
  })

  // The overview owns this read's errors (useWorkload's quiet, OWN_ERRORS): the away bands are extra on Lineup, so a
  // failed or offline read draws the bars without them and the app's "couldn't load" word stays unsaid.
  it("a failed workload read on Lineup says nothing and the bars still draw", async () => {
    told.mockClear()
    const answered = get.getMockImplementation()!
    get.mockImplementation((config: { url?: string }) =>
      isWorkloadKey(String(config.url)) ? Promise.reject(new Error("Network Error")) : answered(config),
    )
    state.projects = [BILLING]
    state.land()
    show()
    fireEvent.click(screen.getByRole("tab", { name: /Timeline/ }))
    expect(await screen.findByText("1 on the timeline")).toBeTruthy()
    await waitFor(() => expect(workloadReads()).toBe(1))
    await settle()
    expect(told).not.toHaveBeenCalled()
    expect(screen.getByText("1 on the timeline")).toBeTruthy()
  })
})
