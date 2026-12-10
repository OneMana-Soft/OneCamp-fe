import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { chainOf, dynamicImportRe, importRe, resolve, routeReach, sourceOf, walk } from "../scripts/fluidity/reach.mjs"

// The Inbox's snooze (linear-45): only its trigger and its eager helpers are in the Inbox's first
// screen (H and the row's Snooze… tool, useInboxSnooze). The picker and its save are fetched on the
// first snooze, and never reach the shared core: the Inbox hands them Later's calls, the Undo toast
// and the refetch, as the Triage tab is handed its calls (app/triageLazy.test). A core module
// imported there would join the chunk's group and re-cut the app shell's chunks.
const CORE = [
  "lib/axiosInstance.ts",
  "hooks/useFetch.ts",
  "hooks/useClientConfig.ts",
  "hooks/use-toast.ts",
  "components/ui/error-state.tsx",
  "components/ui/empty-state.tsx",
  "components/ui/graphics/index.ts",
  "store/store.ts",
  "lib/swrMutate.ts",
  "services/workAccessService.ts",
]
// The Inbox's own modules (P2F poolD): imported by the snooze's view, they rode into 9 of the lazy
// entry's 10 chunk groups (notification and notice 1 copy -> 10). They stay with the Inbox's eager
// caller, which hands the view what it reads from them.
const INBOX_ONLY = [
  "lib/activity/notification.ts",
  "lib/activity/notice.ts",
  "lib/activity/activityHref.ts",
  "lib/activity/keyPages.ts",
  "lib/personName.ts",
  "lib/utils/removeHtmlTags.ts",
]
const VIEW = "components/later/reminderPicker.tsx"
const HELPERS = "components/activity/inboxSnooze.ts"
const TRIGGER = "components/activity/useInboxSnooze.tsx"
const INBOX = "app/app/inbox/page.tsx"
const REMIND_ME = "components/later/useRemindMe.tsx"
const OLD_ENTRY = "components/later/laterPickers.ts"
const OLD_PICKER = "components/activity/inboxSnoozePicker.tsx"

const reach = (entries: string[], targets: string[]) => {
  const { files } = walk(entries) as { files: Map<string, string | null> }
  return targets.filter((p) => files.has(p)).map((p) => `${p}: ${chainOf(files, p)}`)
}
const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
    d.isDirectory() ? (d.name === "node_modules" ? [] : sources(join(dir, d.name))) : /\.tsx?$/.test(d.name) ? [join(dir, d.name)] : [],
  )
// The app's own modules (tests aside), each with its source (comments out, as the walker reads it).
const appSources = () =>
  new Map(["app", "components", "lib", "hooks", "services", "store"].flatMap(sources).filter((f) => !/\.test\.tsx?$/.test(f)).map((f) => [f, sourceOf(f) as string]))
// Every import of reminderPicker that would put it in a first load: a static one (a type-only
// import is erased), or an import() outside next/dynamic (each asks for the one lazy chunk when drawn).
const pickerImports = (files: Map<string, string>) =>
  [...files].flatMap(([f, src]) => {
    const statics = [...src.matchAll(importRe)].filter((m) => m[1].includes("reminderPicker") && resolve(m[1], f) === VIEW).map(() => `${f}: a static import of reminderPicker`)
    const loads = [...src.matchAll(dynamicImportRe)].filter((m) => m[1].includes("reminderPicker") && resolve(m[1], f) === VIEW).length
    const viaDynamic = (src.match(/\bdynamic\(\(\) => import\(["'][^"']*\/reminderPicker["']\)/g) ?? []).length
    return [...statics, ...(loads > viaDynamic ? [`${f}: an import() of reminderPicker outside next/dynamic`] : [])]
  })
// Remind me's one line (MAIN 02:0x 3 Dec): LIVE's next/dynamic of reminderPicker (useRemindMe.tsx:8 at web LIVE
// wZ40i3 d87ca182f), word for word, with `export` before it and nothing else changed, so the build keeps LIVE's one
// lazy entry for the picker (its chunk, its id). The snooze draws that same component: no loader of its own.
const REMIND_LINE = /^export const ReminderPicker = dynamic\(\(\) => import\("@\/components\/later\/reminderPicker"\), \{ ssr: false \}\)$/m
// The snooze's one way to the picker: Remind me's exported component, handed the snooze's props.
const SNOOZE_IMPORT = /^import \{ ReminderPicker \} from "@\/components\/later\/useRemindMe"$/m
const SNOOZE_DRAW = /<ReminderPicker snooze=\{/
const picksIt = (spec: string, from: string) => spec.includes("reminderPicker") && resolve(spec, from) === VIEW
// Every import() of reminderPicker in the sources given, one row per import() (a next/dynamic's included), by file.
const pickerLoads = (files: Map<string, string>) =>
  [...files].flatMap(([f, src]) => [...src.matchAll(dynamicImportRe)].filter((m) => picksIt(m[1], f)).map(() => f))

describe("the Inbox's snooze picker", () => {
  it("is fetched on the first snooze: the Inbox's first screen holds only its trigger and helpers", () => {
    expect([VIEW, HELPERS, TRIGGER].every((f) => existsSync(f))).toBe(true)
    const first = routeReach(INBOX) as Map<string, string | null>
    expect(first.has(TRIGGER)).toBe(true)
    expect(first.has(HELPERS)).toBe(true)
    expect(first.has(VIEW) ? chainOf(first, VIEW) : null).toBeNull()
    // MAIN 02:0x 3 Dec: the snooze draws Remind me's one next/dynamic component, so it imports useRemindMe for it.
    expect(readFileSync(TRIGGER, "utf8")).toMatch(SNOOZE_IMPORT)
  })

  it("reaches none of the shared core, and no service", () => {
    expect(reach([VIEW], CORE)).toEqual([])
    const { files } = walk([VIEW]) as { files: Map<string, string | null> }
    expect([...files.keys()].filter((p) => p.startsWith("services/"))).toEqual([])
  })

  // MAIN 16:3x 2 Dec: a lazy part takes its data from its eager caller as props.
  it("reaches none of the Inbox's own modules: its eager caller hands it what they say", () => {
    // Every lazy entry Remind me or the snooze loads, and the view itself: none statically reaches one.
    const lazy = [REMIND_ME, TRIGGER].flatMap((f) => [...readFileSync(f, "utf8").matchAll(/import\("(@\/[^"]+)"\)/g)].map((m) => resolve(m[1], f) as string))
    expect(lazy.length).toBeGreaterThan(0)
    expect(reach([...new Set([...lazy, VIEW])], INBOX_ONLY)).toEqual([])
  })

  // One lazy chunk (CHAT187, MAIN 30 Nov; MAIN 17:2x 2 Dec): "the one lazy entry" is ONE lazy chunk
  // for reminderPicker, not one call site. Remind me (useRemindMe) declares it, LIVE's next/dynamic (MAIN 02:0x 3 Dec),
  // and the snooze (useInboxSnooze) draws that same exported component (reminderPicker's one lazy entry, below);
  // a static import anywhere would put it, and its date code, in that route's first load.
  it("is one lazy chunk, reminderPicker: nothing imports it statically, and every import of it is a dynamic() import", () => {
    expect(pickerImports(appSources()), "reminderPicker is one lazy chunk (MAIN 17:2x): no first load may import it statically").toEqual([])
    const remindMe = readFileSync(REMIND_ME, "utf8")
    expect(remindMe, "Remind me draws Remind me's picker: the snooze's view is the snooze's").not.toContain("InboxSnoozePicker")
    // P2F's (B') had Remind me load on the click through a click-load in the loader (MAIN 23:0x 2 Dec); MAIN 00:2x 3 Dec
    // ruled it OUT (the loader's static toast imports re-cut the layout's toast chunks). P2S (i) then put LIVE's
    // next/dynamic around a loader's call: a new async group for the picker (#309966 for LIVE's #132064) that re-keyed
    // the layout's buckets (POOLI-P2S2: KNOWN RE-SPLIT YES). MAIN 02:0x 3 Dec: no loader; Remind me keeps LIVE's line,
    // exported, so its behaviour (its known C37 offline limit too) is LIVE's, and the snooze's with it. Still no
    // React.lazy or Suspense of its own, and nothing from lib/lazy in Remind me itself ((A)'s edge re-split the layout).
    expect(remindMe, "Remind me's one line: LIVE's next/dynamic of reminderPicker, exported (MAIN 02:0x 3 Dec)").toMatch(REMIND_LINE)
    expect(remindMe, "no React.lazy or Suspense of its own").not.toMatch(/\blazy\(|<Suspense/)
    expect(remindMe, "no lib/lazy edge from Remind me").not.toMatch(/from "@\/lib\/lazy\//)
    const trigger = readFileSync(TRIGGER, "utf8")
    expect(trigger).toMatch(SNOOZE_DRAW)
    expect([...trigger.matchAll(dynamicImportRe)], "the snooze has no import() of its own: its picker is Remind me's").toEqual([])
    expect(readFileSync(VIEW, "utf8")).toMatch(/function InboxSnoozePicker\(/)
    expect(existsSync(HELPERS) ? readFileSync(HELPERS, "utf8") : "").not.toMatch(/import\(/)
  })

  // The mutant (MAIN 17:2x): the snooze's picker made a static import is named.
  it("names the snooze's picker made a static import", () => {
    const src = readFileSync(TRIGGER, "utf8")
    const mutant = src.replace(SNOOZE_IMPORT, 'import ReminderPicker from "@/components/later/reminderPicker"')
    expect(mutant).not.toBe(src)
    expect(mutant).not.toMatch(SNOOZE_IMPORT)
    expect(pickerImports(new Map([[TRIGGER, mutant]]))).toEqual([`${TRIGGER}: a static import of reminderPicker`])
  })

  it("has no second entry: laterPickers and the old snooze view are gone, and nothing imports them", () => {
    expect(existsSync(OLD_ENTRY)).toBe(false)
    expect(existsSync(OLD_PICKER)).toBe(false)
    const importers = ["app", "components", "lib", "hooks"]
      .flatMap(sources)
      .filter((f) => !f.endsWith("inboxSnoozeLazy.test.ts") && /later\/laterPickers"|activity\/inboxSnoozePicker"/.test(readFileSync(f, "utf8")))
    expect(importers).toEqual([])
  })

  // F2 (CR-722, MAIN 20:1x): a chunk that couldn't come (the first H offline) went to the page's
  // error boundary, and "Something broke on this page" took the Inbox's place. The snooze's own
  // boundary keeps the failure in the picker's room, in words. Remind me's own offline words were to come back with the
  // shell's lazyDialog on the one loader (MAIN 22:2x 2 Dec), then with (B')'s click-load; both are OUT, and in P2S
  // Remind me keeps LIVE's next/dynamic (its C37 offline limit) until step 2; its warm-on-hover stays V-1746's named gap.
  // The snooze asked through a loader on lib/lazy/once, which forgets a failed fetch (inboxBadge.spec :441, MAIN 20:4x
  // 2 Dec); MAIN 02:0x 3 Dec ruled that loader out: the snooze draws Remind me's next/dynamic, whose one React.lazy keeps
  // the offline failure for the page's life, so its offline limit is LIVE's (C37's layout-safe fix covers both later).
  it("keeps a snooze picker whose code can't come in its own room, in words (its offline limit: LIVE's next/dynamic)", () => {
    const trigger = readFileSync(TRIGGER, "utf8")
    expect(trigger, "no loader of the snooze's own: its picker is Remind me's next/dynamic").not.toContain("loadReminderPicker")
    expect(trigger, "no next/dynamic of the snooze's own: Remind me declares the one").not.toMatch(/from "next\/dynamic"/)
    expect(trigger, "no fetch of its own held for use()").not.toMatch(/\buse\(/)
    expect(trigger).not.toContain("lazyPiece")
    expect(trigger).toMatch(/getDerivedStateFromError/)
    expect(trigger).toMatch(/<OverlayUnavailable title="Snooze needs a connection the first time"/)
  })

  // The eager half holds only what reads the Inbox's own modules (CHAT-LEAD-132 16:5x): the open
  // entry's match is pure on Later's items, so it rides in the lazy chunk, off the Inbox's first load.
  // The feed's refetch is the Inbox's own and eager (its due listener, usePriorityMarks): here, off the layout (MAIN 19:0x 2 Dec).
  it("keeps on the Inbox's first load only the helper that reads the Inbox's own modules", () => {
    expect(readFileSync(HELPERS, "utf8").match(/export function \w+/g)).toEqual(["export function refetchInboxFeed", "export function snoozeInputOf"])
    expect(readFileSync(VIEW, "utf8")).toMatch(/export function savedSnoozeOf\(/)
  })

  it("is handed Later's calls, the Undo toast and the refetch", () => {
    expect(readFileSync(TRIGGER, "utf8")).toMatch(/const calls: SnoozeCalls = \{ save, remind, remove, offer, refetch, put \}/)
  })
})

// One lazy entry (linear-45 P2F, MAIN 21:5x 2 Dec, ruling (A)): Remind me's next/dynamic and the snooze's once() were two
// import() expressions of reminderPicker, and the build made an async group for each: two chunks, the picker's
// modules in both (P2FX-SIZE: REGROUP 21, ONECHUNK rc=1). P2F and P2S (i) then made one loader module both called
// (loadReminderPicker, on lib/lazy/once): P2F's .tsx imported the toast and re-cut the layout's toast chunks (47 ids);
// P2S's plain .ts, with Remind me's next/dynamic around its call, gave the picker's lazy group a new identity
// (#132064, LIVE's next/dynamic entry, gone; #309966, the loader's import(), new) and every layout module the
// picker reaches changed its key: the layout re-cut 4 -> 5 chunks, +1,676 gz on 70 routes (POOLI-P2S2).
// MAIN 02:0x 3 Dec: NO loader module. The snooze draws the component LIVE's Remind me declares (useRemindMe.tsx:8),
// exported and otherwise LIVE's line, so the build keeps LIVE's one lazy entry: one chunk, LIVE's id.
const LOADER_STEM = "loadReminderPicker"
// Every module a source imports or re-exports from by a static statement, type-only ones included (comments out).
const staticSpecs = (src: string) =>
  [...src.matchAll(/^\s*(?:import|export)\s+(?:type\s+)?(?:[^'";]*?\s+from\s+)?['"]([^'"]+)['"]/gm)].map((m) => m[1])

describe("reminderPicker's one lazy entry", () => {
  it("has no loader module: nothing in components/later is named loadReminderPicker, and no source names one", () => {
    expect(readdirSync("components/later").filter((n) => n.startsWith(LOADER_STEM)), "MAIN 02:0x 3 Dec: no loader module").toEqual([])
    expect([...appSources()].filter(([, src]) => src.includes(LOADER_STEM)).map(([f]) => f)).toEqual([])
  })

  it("is the target of ONE import() in the app: Remind me's next/dynamic, LIVE's line exported, and no static import of it", () => {
    const files = appSources()
    expect(pickerLoads(files), "reminderPicker's one dynamic()/import(): useRemindMe.tsx, LIVE's line").toEqual([REMIND_ME])
    expect(pickerImports(files), "no first load imports it statically").toEqual([])
    const remindMe = sourceOf(REMIND_ME) as string
    expect(remindMe, "LIVE's next/dynamic of reminderPicker, `export` before it and nothing else changed").toMatch(REMIND_LINE)
    expect(remindMe.match(/\bdynamic\(/g), "one next/dynamic in Remind me").toHaveLength(1)
  })

  it("is reached by the snooze only through Remind me's exported component", () => {
    const trigger = sourceOf(TRIGGER) as string
    expect(trigger, "the snooze imports Remind me's component").toMatch(SNOOZE_IMPORT)
    expect(trigger, "and draws it, handed the snooze").toMatch(SNOOZE_DRAW)
    expect(pickerLoads(new Map([[TRIGGER, trigger]])), "no import() of its own").toEqual([])
    expect(pickerImports(new Map([[TRIGGER, trigger]])), "no static import of the picker's code (a type-only one is erased)").toEqual([])
    expect(trigger, "no next/dynamic, React.lazy or use() of its own").not.toMatch(/from "next\/dynamic"|\blazy\(|\buse\(/)
    expect(staticSpecs(trigger).filter((s) => s.startsWith("@/components/later/")).sort(), "its ways into Later's code").toEqual([
      "@/components/later/LaterDueHost",
      "@/components/later/reminderPicker",
      "@/components/later/useRemindMe",
    ])
  })

  // The mutant: a second next/dynamic of reminderPicker (the snooze's own, or Remind me's line re-declared beside
  // LIVE's) is named, and Remind me's line without its `export`, or around a loader's call, is not LIVE's line exported.
  it("names a second next/dynamic of reminderPicker, and Remind me's line changed", () => {
    const live = sourceOf(REMIND_ME) as string
    const trigger = sourceOf(TRIGGER) as string
    const second = `import dynamic from "next/dynamic"\n${trigger}\nconst Picker = dynamic(() => import("@/components/later/reminderPicker"), { ssr: false })\n`
    expect(pickerLoads(new Map([[REMIND_ME, live], [TRIGGER, second]]))).toEqual([REMIND_ME, TRIGGER])
    expect(live.replace(/^export const ReminderPicker/m, "const ReminderPicker")).not.toMatch(REMIND_LINE)
    expect(live.replace(/import\("@\/components\/later\/reminderPicker"\)/, "loadReminderPicker()")).not.toMatch(REMIND_LINE)
  })
})

// Later's service (MAIN 18:1x 2 Dec): services/laterService's code has one importer, hooks/useLater, and
// Turbopack folds it into that module in the shared layout group. The snooze's own import of
// setLaterReminder (P2F poolG) was a second: laterService got a module id of its own there (138669),
// +342..+346 gz on each of the 70 layout routes. A type-only import is erased; any other caller takes
// Later's calls from useLaterActions (the snooze's quiet update is its remind(id, at, { quiet: true })).
const LATER_SERVICE = "services/laterService.ts"
const serviceImporters = (files: Map<string, string>) =>
  [...files].filter(([f, src]) => [...src.matchAll(importRe)].some((m) => m[1].includes("laterService") && resolve(m[1], f) === LATER_SERVICE)).map(([f]) => f)

describe("Later's service", () => {
  it("has one importer of its code, useLater, so it gets no module id of its own in the layout group", () => {
    expect(serviceImporters(appSources()), "laterService's code is imported by hooks/useLater only (MAIN 18:1x): take Later's calls from useLaterActions").toEqual([
      "hooks/useLater.ts",
    ])
  })

  // The mutant: the snooze importing the service's code again is named; a type-only import is not.
  it("names a second importer of its code", () => {
    const bare = (sourceOf(TRIGGER) as string).replace(/^import[^\n]*services\/laterService"\n/gm, "")
    const later = sourceOf("hooks/useLater.ts") as string
    const mutant = `import { setLaterReminder } from "@/services/laterService"\n${bare}`
    expect(serviceImporters(new Map([["hooks/useLater.ts", later], [TRIGGER, mutant]]))).toEqual(["hooks/useLater.ts", TRIGGER])
    expect(serviceImporters(new Map([[TRIGGER, `import type { LaterItem } from "@/services/laterService"\n${bare}`]]))).toEqual([])
  })
})

// The taskInfoPanel pool (CHAT194, the tables lane's icon rule, TABLE-282): an icon a route's
// entry does not already load joins that entry's chunk group, its group key changes, and the
// task panel's pool re-merges, a copy more for 58 modules on every route. AlarmClock was in
// 24 groups and none of them the Inbox's or Later's, so the snooze draws icons those entries
// already load: Clock (the Snooze… tool) and Bell (a snoozed notice's row in Later).
// "Already loads" is the entry's OWN group (TABLE-282:100-118), not every icon its chunks hold: Inbox sits in Later's
// entry chunks only through the app layout (29 groups, none of them Later's), so LaterPage drawing it put Later's
// entry in its groups and moved its layout bucket (POOLI-P2S2: an EDGE into a shared module, MAIN 02:0x 3 Dec).
const lucideNames = (file: string) =>
  (readFileSync(file, "utf8").match(/import \{([^}]*)\} from "@\/lib\/icons"/)?.[1] ?? "").split(",").map((s) => s.trim())
// The 35 icons the entry group app/app/later/page itself reaches at web LIVE wZ40i3 (its build's chunks and module
// graph, slack11/wz40i3-modules-base.data; l45/chat268-later-icons.mjs).
const LATER_ENTRY_ICONS = [
  "Bell", "Bookmark", "Box", "CalendarClock", "CalendarDays", "Check", "ChevronRight", "CircleAlert", "ClipboardList",
  "Clock", "Ellipsis", "FileText", "Flag", "Globe", "Hash", "Heart", "Info", "Layers", "LayoutDashboard", "LoaderCircle",
  "Lock", "MessageCircle", "MessageSquare", "Minus", "Paperclip", "Rocket", "Search", "Shield", "Target", "Trash2",
  "TriangleAlert", "Undo2", "Users", "X", "Zap",
]

describe("the snooze's icons", () => {
  it("the row's Snooze… tool draws Clock, which the Inbox's entry already loads", () => {
    const names = lucideNames("components/activity/activityCard.tsx")
    expect(names).toContain("Clock")
    expect(names).not.toContain("AlarmClock")
  })

  it("Later's page draws only icons Later's entry already loads: a snoozed notice's row draws Bell", () => {
    const names = lucideNames("components/later/LaterPage.tsx")
    expect(names.filter((n) => !LATER_ENTRY_ICONS.includes(n)), "an icon outside Later's entry group re-keys a shared module").toEqual([])
    expect(names).toContain("Bell")
    expect(readFileSync("components/later/LaterPage.tsx", "utf8")).toMatch(/case "inbox":\n\s+return <Bell /)
  })
})
