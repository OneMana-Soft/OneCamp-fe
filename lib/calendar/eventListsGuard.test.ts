import { readdirSync, readFileSync } from "node:fs"
import { join, relative } from "node:path"
import { describe, expect, it } from "vitest"
import { chainOf, walk } from "../../scripts/fluidity/reach.mjs"

// The calendar keeps its events by month (hooks/useCalendarRange, gcal-10). A
// mutate over every /event/getEvents key from outside it missed the months
// kept off screen (an import's events drawn stale there), and one given
// undefined blanked them all (the event panel's save). A change made outside
// the calendar goes through lib/calendar/liveEvent's eventsChanged. Allowed:
// Google's disconnect, which writes each answer as a function of itself, so
// every month kept takes it.

const ROOT = join(__dirname, "..", "..")
const DIRS = ["app", "components", "hooks", "lib", "services", "store"]
const ALLOWED: Record<string, number> = { "components/drawers/calendarOptionsDrawer.tsx": 1 }
const MATCHER = /[mM]utate\(\s*\(\s*key\s*\)\s*=>[\s\S]{0,160}?GetEndpointUrl\.GoogleCalendarEvents/g

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [join(dir, e.name)] : [],
  )
}

describe("the calendar's event lists", () => {
  it("change from outside the calendar only through eventsChanged", () => {
    const found: Record<string, number> = {}
    for (const f of DIRS.flatMap((d) => files(join(ROOT, d)))) {
      const n = readFileSync(f, "utf8").match(MATCHER)?.length ?? 0
      if (n) found[relative(ROOT, f)] = n
    }
    expect(found).toEqual(ALLOWED)
  })

  it("is caught however it's spelt", () => {
    const bad = [
      "globalMutate((key) => typeof key === 'string' && key.startsWith(GetEndpointUrl.GoogleCalendarEvents))",
      "void mutate(\n  (key) =>\n    typeof key === \"string\" && key.startsWith(GetEndpointUrl.GoogleCalendarEvents),\n  undefined,\n)",
    ]
    for (const b of bad) expect(b.match(MATCHER)?.length, b).toBe(1)
    expect("eventsChanged()".match(MATCHER)).toBeNull()
  })
})

// MAIN size ruling (gcal-10): the event panel and the calendar options drawer imported liveEvent statically to call
// eventsChanged, and its code (with lib/calendar/instanceId and lib/swrMutate) joined their lazy groups: 58 groups
// took a copy and whole static/chunks grew 27,990 B gz. They tell the calendar by a window event instead
// (CALENDAR_CHANGED_EVENT, heard by useCalendarLive), and Home's today hears it the same way, so none of the three
// reaches liveEvent by any static chain.
const LIVE = "lib/calendar/liveEvent.ts"
const TELLERS = ["components/rightPanel/eventInfoPanel.tsx", "components/drawers/calendarOptionsDrawer.tsx", "components/home/useTodayEvents.ts"]

describe("what tells the calendar a change from outside it", () => {
  it("reaches no lib/calendar/liveEvent by static import", () => {
    const held = TELLERS.flatMap((entry) => {
      const reached = (walk([entry]) as { files: Map<string, string | null> }).files
      return reached.has(LIVE) ? [chainOf(reached, LIVE)] : []
    })
    expect(held).toEqual([])
  })
})
