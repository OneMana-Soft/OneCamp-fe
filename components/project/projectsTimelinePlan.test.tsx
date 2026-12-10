import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import type { ReactNode } from "react"

import type { ProjectOverview } from "@/lib/projectsOverview"
import type { ProjectPlan } from "@/lib/work/projectPlan"
import type { WorkloadData, WorkloadPerson, WorkloadTask } from "@/lib/workload"
import { DAY_WIDTH } from "@/lib/timeline"
import { resetGrowForTests } from "@/hooks/useGrow"
import { pinTestClock } from "@/lib/testing/testClock"

// linear-15 (DB-93's verdict, 2 Nov): the projects timeline shows each project's lead by their face at its bar's
// end, and its lead, priority and labels in the bar's tip under a pointer. On a touch screen, where nothing hovers,
// a tap opens them in a peek that leads on to the project's timeline; a mouse's click still follows the bar's link.

const touch = vi.hoisted(() => ({ on: false }))
vi.mock("next/link", () => ({ default: ({ children, href, ...rest }: { children: ReactNode; href: string }) => <a href={href} {...rest}>{children}</a> }))
// The milestones' diamonds come in a chunk of their own: none here.
vi.mock("next/dynamic", () => ({ default: () => () => null }))
vi.mock("@/lib/ui/touchScreen", async (actual) => ({ ...(await actual<typeof import("@/lib/ui/touchScreen")>()), isTouchScreen: () => touch.on }))
// The workload the overview reads and hands Lineup (V-1704): none unless a test sets it, as when its read fails.
const workload = { data: undefined as WorkloadData | undefined }

import { ProjectsTimeline } from "@/components/project/ProjectsTimeline"

const plan = (o: Partial<ProjectPlan> = {}): ProjectPlan => ({
  lead: null,
  start: { date: "2026-10-01", resolution: "month" },
  target: { date: "2026-11-30", resolution: "month" },
  priority: "",
  status: { category: "in_progress", name: "In progress", color: "" },
  labels: null,
  ...o,
})
const project = (id: string, name: string, p: ProjectPlan): ProjectOverview => ({ project_uuid: id, project_name: name, is_admin: 1, open: 3, done: 1, overdue: 0, due_soon: 0, plan: p })
const BILLING = project(
  "p-billing",
  "Billing revamp",
  plan({
    lead: { user_uuid: "u1", name: "Ana Diaz" },
    priority: "urgent",
    labels: [
      { id: "l1", name: "Revenue", color: "emerald" },
      { id: "l2", name: "Q4 bet", color: "slate" },
    ],
  }),
)
const AUDIT = project("p-audit", "Audit prep", plan())
const bar = (id: string) => document.querySelector<HTMLElement>(`[data-project-bar="${id}"]`)!
const faceOf = (id: string) => bar(id).parentElement!.querySelector<HTMLElement>("[data-plan-lead]")
/** Clicks el and says whether the click goes on to follow its link (nothing prevented it); jsdom never navigates. */
function follows(el: HTMLElement): boolean {
  let followed = false
  const see = (e: Event) => {
    followed = !e.defaultPrevented
    e.preventDefault()
  }
  document.addEventListener("click", see, { once: true })
  fireEvent.click(el)
  return followed
}

pinTestClock()
beforeEach(() => {
  window.localStorage.clear()
  resetGrowForTests()
})
afterEach(() => {
  cleanup()
  touch.on = false
  workload.data = undefined
})

describe("the projects timeline names each project's lead, priority and labels (linear-15)", () => {
  it("draws the lead's face at the bar's end, and says the lead, priority and labels in the bar's name and its tip", () => {
    render(<ProjectsTimeline projects={[BILLING, AUDIT]} workload={workload.data} />)
    const label = bar("p-billing").getAttribute("aria-label")!
    expect(label).toMatch(/^Billing revamp, .+, led by Ana Diaz, Urgent priority, labels Revenue, Q4 bet, 25% done$/)
    expect(bar("p-billing").getAttribute("data-tip")).toBe(label)
    // The face every screen draws Ana with, after the bar's end, beside its share done.
    expect(faceOf("p-billing")?.textContent).toBe("A")
    expect(faceOf("p-billing")?.parentElement?.textContent).toBe("A25%")
    // A plan with no lead, priority or labels says none of them, and draws no face.
    expect(bar("p-audit").getAttribute("aria-label")).toMatch(/^Audit prep, [^,]+, 25% done$/)
    expect(faceOf("p-audit")).toBeNull()
  })

  it("on a touch screen, a tap on a bar opens its plan in a peek that leads on to its timeline, and goes nowhere itself", () => {
    touch.on = true
    render(<ProjectsTimeline projects={[BILLING, AUDIT]} workload={workload.data} />)
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(follows(bar("p-billing")), "the tap doesn't follow the link").toBe(false)
    // The peek is named by its project, as a screen reader announces it.
    const peek = screen.getByRole("dialog", { name: "Billing revamp" })
    expect(peek).toHaveAttribute("data-plan-peek")
    expect(within(peek).getByText("Billing revamp")).toBeTruthy()
    expect(within(peek).getByText("Ana Diaz")).toBeTruthy()
    expect(within(peek).getByText("Urgent")).toBeTruthy()
    expect(within(peek).getAllByText(/^(Revenue|Q4 bet)$/).map((n) => n.textContent)).toEqual(["Revenue", "Q4 bet"])
    expect(within(peek).getByRole("link", { name: "Open timeline" })).toHaveAttribute("href", expect.stringContaining("p-billing?tab=timeline"))
    fireEvent.keyDown(peek, { key: "Escape" })
    expect(screen.queryByRole("dialog")).toBeNull()

    // A plan without them says so, in quiet words.
    follows(bar("p-audit"))
    const none = screen.getByRole("dialog")
    for (const words of ["No lead", "No priority", "No labels"]) expect(within(none).getByText(words)).toBeTruthy()
  })

  it("under a mouse, a click follows the bar's link and opens no peek", () => {
    render(<ProjectsTimeline projects={[BILLING]} />)
    expect(follows(bar("p-billing")), "the click follows the link").toBe(true)
    expect(screen.queryByRole("dialog")).toBeNull()
  })
})

// V-1704 (basecamp-37 C5): Lineup marks who is away on each project's row, from the time off the workload read
// returns: a project's people are its lead and the people its tasks are given to. A band sits across the days
// they're away and names them; people whose time off overlaps on one project share one band.
const someone = (user_uuid: string, user_name: string): WorkloadPerson => ({
  user_uuid,
  user_name,
  capacity: 5,
  capacity_set: false,
  hours: 40,
  hours_set: false,
  can_edit_capacity: false,
  project_uuids: [],
})
const givenTo = (project_uuid: string, assignee_uuid: string) =>
  ({ task_uuid: `t-${project_uuid}-${assignee_uuid}`, task_name: "A task", project_uuid, project_name: "", assignee_uuid }) as WorkloadTask
// Time off as the server sends it: midnight of the first day to midnight after the last.
const awayFor = (user_uuid: string, first: Date, last: Date) => ({
  user_uuid,
  start: first.toISOString(),
  end: new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1).toISOString(),
})
const withWorkload = (o: Partial<WorkloadData>) => {
  workload.data = { people: [], tasks: [], undated: [], default_capacity: 5, default_hours: 40, truncated: false, ...o }
}
const bandsOf = (id: string) => [...bar(id).parentElement!.querySelectorAll<HTMLElement>("[data-away-band]")]
const left = (el: HTMLElement) => parseFloat(el.style.left)
const JONAS = someone("u-jonas", "Jonas Berg")
const MAYA = someone("u-maya", "Maya Chen")

describe("Lineup marks who is away on each project's row (V-1704)", () => {
  it("draws a band across the days a project's assignee is away, named for them", () => {
    withWorkload({ people: [JONAS], tasks: [givenTo("p-audit", "u-jonas")], away: [awayFor("u-jonas", new Date(2026, 9, 20), new Date(2026, 9, 22))] })
    render(<ProjectsTimeline projects={[BILLING, AUDIT]} workload={workload.data} />)
    const [band, ...more] = bandsOf("p-audit")
    expect(more).toHaveLength(0)
    expect(band.textContent).toMatch(/^Jonas\b/)
    expect(band.getAttribute("aria-label")).toBe("Jonas Berg away 20 Oct to 22 Oct")
    // Audit prep's bar starts on 1 Oct: the band 19 days on, three days wide, a week's day being 16 px.
    expect(left(band) - left(bar("p-audit"))).toBe(19 * DAY_WIDTH.week)
    expect(parseFloat(band.style.width)).toBe(3 * DAY_WIDTH.week)
    // Jonas has nothing on Billing revamp and doesn't lead it.
    expect(bandsOf("p-billing")).toHaveLength(0)
  })

  // At a desk the label reads the first names, then "away" and the dates, in a box as wide as the band (56 px at
  // least). One truncating span held both, so a 3-day band at Weeks zoom read "Jon…" (CR-768). The names are an
  // element of their own that never truncates and the date words a truncating one beside them, in the label's flex
  // row: a band too narrow for its dates gives the dates up, never the name. jsdom lays nothing out, so this row
  // reads the structure that keeps the name whole; the e2e row reads that the name isn't clipped.
  it("a band too narrow for its dates names the person whole", () => {
    withWorkload({ people: [JONAS], tasks: [givenTo("p-audit", "u-jonas")], away: [awayFor("u-jonas", new Date(2026, 9, 20), new Date(2026, 9, 22))] })
    render(<ProjectsTimeline projects={[BILLING, AUDIT]} workload={workload.data} />)
    const [band] = bandsOf("p-audit")
    expect(parseFloat(band.style.width)).toBe(3 * DAY_WIDTH.week)
    const names = band.querySelector<HTMLElement>("[data-away-names]")
    const dates = band.querySelector<HTMLElement>("[data-away-dates]")
    expect(names?.textContent).toBe("Jonas")
    expect(names?.parentElement?.classList.contains("flex")).toBe(true)
    expect(names?.classList.contains("flex-none")).toBe(true)
    expect(names?.closest(".truncate")).toBeNull()
    expect(names?.nextElementSibling).toBe(dates)
    expect(dates?.textContent?.trim()).toBe("away 20 Oct to 22 Oct")
    expect(dates?.classList.contains("truncate")).toBe(true)
    expect(dates?.classList.contains("min-w-0")).toBe(true)
    // A band wide enough for its dates still reads them: at Days zoom the same three days are 3 × 36 px.
    fireEvent.click(screen.getByRole("radio", { name: "Days" }))
    const [wide] = bandsOf("p-audit")
    expect(parseFloat(wide.style.width)).toBe(3 * DAY_WIDTH.day)
    expect(wide.querySelector("[data-away-names]")?.textContent).toBe("Jonas")
    expect(wide.querySelector("[data-away-dates]")?.textContent?.trim()).toBe("away 20 Oct to 22 Oct")
  })

  // The band is placed by its own absolute box. work-tip, the tip's marker, sets position: relative, and Tailwind
  // writes .work-tip after .absolute, so on the band itself relative won: an inline span with no width, named but
  // drawn nowhere (the e2e row found it and it was not visible). Its tip sits on the fill inside it instead.
  it("places the band by its own box and keeps its tip on the fill inside it", () => {
    withWorkload({ people: [JONAS], tasks: [givenTo("p-audit", "u-jonas")], away: [awayFor("u-jonas", new Date(2026, 9, 20), new Date(2026, 9, 22))] })
    render(<ProjectsTimeline projects={[BILLING, AUDIT]} workload={workload.data} />)
    const [band] = bandsOf("p-audit")
    expect(band.classList.contains("absolute")).toBe(true)
    expect(band.classList.contains("work-tip")).toBe(false)
    const fill = band.querySelector<HTMLElement>(".work-tip")
    expect(fill?.getAttribute("data-tip")).toBe("Jonas Berg away 20 Oct to 22 Oct")
    expect(fill?.classList.contains("size-full")).toBe(true)
  })

  it("counts a project's lead as one of its people, by the name its plan gives", () => {
    withWorkload({ away: [awayFor("u1", new Date(2026, 9, 27), new Date(2026, 9, 28))] })
    render(<ProjectsTimeline projects={[BILLING, AUDIT]} workload={workload.data} />)
    const [band, ...more] = bandsOf("p-billing")
    expect(more).toHaveLength(0)
    expect(band.textContent).toMatch(/^Ana\b/)
    expect(band.getAttribute("aria-label")).toBe("Ana Diaz away 27 Oct to 28 Oct")
    expect(bandsOf("p-audit")).toHaveLength(0)
  })

  it("draws nothing for time off outside the days the timeline shows", () => {
    withWorkload({ people: [JONAS], tasks: [givenTo("p-audit", "u-jonas")], away: [awayFor("u-jonas", new Date(2027, 5, 7), new Date(2027, 5, 9))] })
    render(<ProjectsTimeline projects={[BILLING, AUDIT]} workload={workload.data} />)
    expect(bandsOf("p-audit")).toHaveLength(0)
    expect(bandsOf("p-billing")).toHaveLength(0)
  })

  it("draws nothing for someone the read leaves out of its time off, nor for time off off the project", () => {
    // Jonas keeps his time off private, so the read sends none of it; Leo is away but on neither project.
    withWorkload({
      people: [JONAS, MAYA, someone("u-leo", "Leo Park")],
      tasks: [givenTo("p-audit", "u-jonas"), givenTo("p-audit", "u-maya")],
      away: [awayFor("u-maya", new Date(2026, 9, 20), new Date(2026, 9, 22)), awayFor("u-leo", new Date(2026, 9, 20), new Date(2026, 9, 21))],
    })
    render(<ProjectsTimeline projects={[BILLING, AUDIT]} workload={workload.data} />)
    const bands = bandsOf("p-audit")
    expect(bands.map((b) => b.getAttribute("aria-label"))).toEqual(["Maya Chen away 20 Oct to 22 Oct"])
    expect(bands[0].textContent).not.toMatch(/Jonas|Leo/)
    expect(bandsOf("p-billing")).toHaveLength(0)
  })

  it("puts people whose time off overlaps on one project in one band that names them all", () => {
    withWorkload({
      people: [JONAS, MAYA],
      tasks: [givenTo("p-audit", "u-jonas"), givenTo("p-audit", "u-maya")],
      away: [awayFor("u-jonas", new Date(2026, 9, 20), new Date(2026, 9, 22)), awayFor("u-maya", new Date(2026, 9, 22), new Date(2026, 9, 26))],
    })
    render(<ProjectsTimeline projects={[BILLING, AUDIT]} workload={workload.data} />)
    const [band, ...more] = bandsOf("p-audit")
    expect(more).toHaveLength(0)
    expect(band.textContent).toMatch(/^Jonas, Maya\b/)
    expect(band.getAttribute("aria-label")).toBe("Jonas Berg and Maya Chen away 20 Oct to 26 Oct")
    expect(parseFloat(band.style.width)).toBe(7 * DAY_WIDTH.week)
  })
})
