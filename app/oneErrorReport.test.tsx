import { readFileSync } from "node:fs"
import { act, cleanup, render } from "@testing-library/react"
import { AxiosError, type AxiosAdapter, type InternalAxiosRequestConfig } from "axios"
import { SWRConfig } from "swr"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { sourceFiles } from "@/lib/testing/sourceFiles"
import { chainOf, walk } from "../scripts/fluidity/reach.mjs"

/**
 * One report per failure (owner's policy, 12 Oct 2026):
 *   - a read whose screen draws its own error state says it there only;
 *   - a toast is for something the person did (a write) and for a read that
 *     nothing on screen explains;
 *   - a refresh that fails under what is already shown says nothing.
 *
 * Members said a failed list in place and again in a toast, and so did every
 * card that drew ErrorState; a failed refresh in chat raised "Something went
 * wrong · internal error" over messages that were all there.
 *
 * The mechanism: lib/http/loadFailure (tellReadFailure, useSaysLoadFailure),
 * hooks/useFetch (refreshes and retries stay quiet) and the request
 * interceptor (a write at once, a read through tellReadFailure).
 */

const toasts: { title?: string; description?: string }[] = []
vi.mock("@/hooks/use-toast", () => ({
  toast: (t: { title?: string; description?: string }) => {
    toasts.push(t)
    return { id: String(toasts.length), dismiss: () => toasts.splice(toasts.indexOf(t), 1), update: () => undefined }
  },
  useToast: () => ({ toast: () => undefined, dismiss: () => undefined, toasts: [] }),
}))

const { default: axiosInstance } = await import("@/lib/axiosInstance")
const { useFetch } = await import("@/hooks/useFetch")
const { READ_FAILURE_BEAT_MS } = await import("@/lib/http/loadFailure")
const { ErrorState } = await import("@/components/ui/error-state")

/** The server, in memory: a path answers 200 with its body, or fails with a status and a message. */
let answers: Record<string, { status: number; data: unknown }> = {}
const adapter: AxiosAdapter = async (config: InternalAxiosRequestConfig) => {
  const path = String(config.url).replace(/^https?:\/\/[^/]+\/?/, "/").replace(/^\/?/, "/")
  const a = answers[path] ?? { status: 404, data: { msg: "nothing here" } }
  const response = { status: a.status, statusText: "", data: a.data, headers: {}, config }
  if (a.status < 400) return response
  throw new AxiosError(`Request failed with status code ${a.status}`, "ERR_BAD_RESPONSE", config, null, response)
}

const beat = () => act(() => new Promise((r) => setTimeout(r, READ_FAILURE_BEAT_MS + 150)))

function Screen({ url, drawsError }: { url: string; drawsError: boolean }) {
  const { data, isError, mutate } = useFetch<{ ok: boolean }>(url)
  ;(Screen as unknown as { retry: () => unknown }).retry = () => mutate()
  if (isError && drawsError) return <ErrorState subject="members" onRetry={() => void mutate()} />
  return <p>{data ? "loaded" : "…"}</p>
}

const show = (url: string, drawsError: boolean) =>
  render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, shouldRetryOnError: false, revalidateOnFocus: false }}>
      <Screen url={url} drawsError={drawsError} />
    </SWRConfig>,
  )

beforeEach(() => {
  axiosInstance.defaults.adapter = adapter
  toasts.length = 0
  answers = {}
})
afterEach(cleanup)

describe("one report per failure", () => {
  it("says a failed read in place only, when the screen draws an error state", async () => {
    answers["/members"] = { status: 500, data: { msg: "members are being moved (a)" } }
    const view = show("/members", true)
    await beat()
    expect(view.getByText("Couldn't load members")).toBeTruthy()
    expect(toasts).toEqual([])
  })

  it("toasts a failed read that nothing on screen explains, once, in words written for people", async () => {
    answers["/sidebar"] = { status: 500, data: { msg: "internal error" } }
    show("/sidebar", false)
    await beat()
    expect(toasts).toHaveLength(1)
    expect(toasts[0].description).not.toMatch(/internal error/)
    expect(toasts[0].description).toBe("The server hit a problem. Try again in a moment.")
    // SWR's retry of the same failed read stays quiet.
    await act(async () => {
      await (Screen as unknown as { retry: () => Promise<unknown> }).retry()
    })
    await beat()
    expect(toasts).toHaveLength(1)
  })

  it("says nothing when a refresh fails under what is already shown", async () => {
    answers["/channel"] = { status: 200, data: { ok: true } }
    const view = show("/channel", false)
    await beat()
    expect(view.getByText("loaded")).toBeTruthy()
    answers["/channel"] = { status: 500, data: { msg: "refresh failed (c)" } }
    await act(async () => {
      await (Screen as unknown as { retry: () => Promise<unknown> }).retry()
    })
    await beat()
    expect(view.getByText("loaded")).toBeTruthy()
    expect(toasts).toEqual([])
  })

  // A write's toast waits one turn of the event loop, for a row that says it
  // in place (lib/http/writeFailure, V-397); nothing here says it.
  it("toasts a failed write that nothing on screen says: the person's own change must not vanish without a word", async () => {
    answers["/save"] = { status: 409, data: { msg: "Someone renamed this first (d)" } }
    await axiosInstance.post("/save", {}).catch(() => undefined)
    await act(() => new Promise<void>((r) => setTimeout(r, 0)))
    expect(toasts.map((t) => t.description)).toEqual(["Someone renamed this first (d)"])
  })

  // An error state says its own read, and no other: one on screen kept every
  // failed read quiet, a read made by hand for something else too, which
  // nothing on screen explained (REVIEW-FE-SHELL, 16 Oct 2026).
  it("keeps the read an error state says quiet, again when it fails again, and toasts a read made by hand for something else", async () => {
    answers["/members"] = { status: 500, data: { msg: "members are being moved (e)" } }
    const view = show("/members", true)
    await beat()
    expect(toasts).toEqual([])
    await axiosInstance.get("/members").catch(() => undefined)
    await beat()
    expect(toasts).toEqual([])
    answers["/export"] = { status: 500, data: { msg: "export is busy (e)" } }
    await axiosInstance.get("/export").catch(() => undefined)
    await beat()
    expect(toasts.map((t) => t.description)).toEqual(["export is busy (e)"])
    view.unmount()
  })
})

// --- The source: every error state says it is there, and nothing says a failure twice.

const sources = sourceFiles(["app", "components", "hooks", "lib", "services"], /\.tsx?$/)
const code = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "")
const read = (f: string) => code(readFileSync(f, "utf8"))

// The error states drawn in place of what failed to load.
const ERROR_STATES: Record<string, string> = {
  "components/ui/error-state.tsx": "ErrorState",
  "components/error/errorState.tsx": "ErrorState",
  "components/ui/settingsSection.tsx": "SettingsCardError",
  "components/activity/hubEmpty.tsx": "HubError",
  "components/ui/load-failure-state.tsx": "LoadFailureState",
  // A part that failed beside what loaded (calendar F2): one row, in the page's flow.
  "components/ui/load-failed-row.tsx": "LoadFailedRow",
}

// A load's failure in a screen's own words.
const SAYS_A_LOAD_FAILED = /Couldn(?:'|&apos;|’)t load|Could not load|Failed to load|Unable to load|(?:isn|aren)(?:'|&apos;|’)t loading/

// Files whose words say something else failed, not a read the app made.
const NOT_A_READ = new Map<string, string>([
  // An <img> that failed in the browser: no request of the app's raised a toast.
  ["components/minimal-tiptap/extensions/image/components/image-view-block.tsx", "an image element's own failure"],
  // Find a time: the server's answer names the Google calendars it couldn't read; the app's own read succeeded.
  ["components/calendar/findTimeSuggestions.tsx", "the server's own read of a Google calendar"],
  // A part whose code couldn't come (lib/lazy/lazyPart): a chunk the browser fetched, which raises no toast. Marked
  // as saying a read, it would take back a toast for a read that failed beside it, so that read went unsaid.
  ["components/ui/part-retry.tsx", "a part's code that couldn't come, not a read"],
  // The same for a chart's code (components/charts/chartRoom's ChartFailed, the one failed room of svgChartPart and
  // scatterPart): its room says so itself, since PartRetry and PieceUnavailable each cost every chart's chunk a re-cut
  // (PieceUnavailable's row also brings the shared core).
  ["components/charts/chartRoom.tsx", "a chart's code that couldn't come, not a read"],
  // The same for the share dialogs' Invite row (V-1515, components/dialog/shareParts' InviteRow): the box says its
  // code couldn't come, in a file of its own so shareParts.tsx stays under this guard.
  ["components/dialog/shareInviteUnavailable.tsx", "the Invite row's code that couldn't come, not a read"],
  // A guest's move of a booking (UX review A27, MAIN CR 4907): the picker's times are a public read (services/publicApi
  // publicCall), which raises no toast, so the picker's own words are the one saying; the app's error state would cost
  // the guest's page its toast and load-failure code for a toast that never comes.
  ["components/booking/MoveBooking.tsx", "a guest's public read (services/publicApi publicCall) raises no toast, so the picker's own words are the one saying"],
])

// A read made quiet: OWN_ERRORS, its suppressErrorToast, or a makeRequest request's own `quiet: true` (hooks/usePost.ts
// turns quiet into suppressErrorToast, so the global toast stands down and the file's words are the one saying).
const QUIET_READ = /OWN_ERRORS|suppressErrorToast|\bquiet:\s*true\b/

// Files whose reads go through a service (or a hook) that makes them quietly (QUIET_READ).
const QUIET_SERVICE = new Map<string, string>([
  ["components/inbox/InboxPage.tsx", "services/inboxService.ts"],
  // An event's call recap (gcal-new-event-notes): the event panel reads the projects for Make task by
  // lib/calendar/eventRecap's projectsRequest (quiet) and hands the read in, so the lazy recap chunk imports nothing.
  ["components/calendar/callRecap.tsx", "lib/calendar/eventRecap.ts"],
  // A slide's poll card (miro-28): the board's polls are read by useSlidePolls, with OWN_ERRORS.
  ["components/board/slidePoll.tsx", "components/board/useSlidePolls.ts"],
])

describe("every error state says it is there", () => {
  it("scans the whole app", () => {
    expect(sources.length).toBeGreaterThan(500)
  })

  it("has each shared error state register itself while it is on screen", () => {
    for (const [f, name] of Object.entries(ERROR_STATES)) {
      const src = read(f)
      const body = src.slice(src.search(new RegExp(`export (function|const) ${name}\\b`)))
      expect(body.slice(0, 1600), `${f} ${name}`).toMatch(/useSaysLoadFailure\(/)
    }
  })

  it("takes a service's read as quiet by OWN_ERRORS, suppressErrorToast or a request's quiet: true, and no other", () => {
    expect(QUIET_READ.test(`export const projectsRequest = { method: "GET", apiEndpoint: "/user/userProjectList", quiet: true } as const`)).toBe(true)
    expect(QUIET_READ.test(`await api.get("/inbox", OWN_ERRORS)`)).toBe(true)
    expect(QUIET_READ.test(`export const projectsRequest = { method: "GET", apiEndpoint: "/user/userProjectList" } as const`)).toBe(false)
    expect(QUIET_READ.test(`const r = { method: "GET", apiEndpoint: "/x", quiet: false }`)).toBe(false)
    expect(QUIET_READ.test(`const unquiet = true`)).toBe(false)
  })

  it("draws a failed load through a shared error state, or says it there with useSaysLoadFailure or OWN_ERRORS", () => {
    const offenders: string[] = []
    for (const f of sources.filter((f) => f.endsWith(".tsx"))) {
      if (f in ERROR_STATES || NOT_A_READ.has(f)) continue
      const src = read(f)
      // The words a shared error state draws: ErrorState's subject, SettingsCardError's what, HubError's text, LoadFailedRow's words.
      const own = src.replace(/<(ErrorState|SettingsCardError|HubError|ConversationLoadError)\b[\s\S]*?\/>/g, "").replace(/<LoadFailedRow\b[\s\S]*?<\/LoadFailedRow>/g, "")
      if (!SAYS_A_LOAD_FAILED.test(own)) continue
      if (/useSaysLoadFailure\(|<SaysLoadFailure\b|OWN_ERRORS|suppressErrorToast/.test(src)) continue
      if (QUIET_SERVICE.has(f) && QUIET_READ.test(read(QUIET_SERVICE.get(f)!))) continue
      offenders.push(`${f}: says a load failed in its own words; draw ErrorState, or put <SaysLoadFailure /> beside the words, or make the read with OWN_ERRORS`)
    }
    expect(offenders).toEqual([])
  })

  it("never toasts a failed load over the read's own toast", () => {
    const offenders: string[] = []
    for (const f of sources) {
      const src = read(f)
      for (const m of src.matchAll(/toast\(\{[^}]*?title:\s*(["'`])((?:(?!\1).)*)\1/g)) {
        if (!SAYS_A_LOAD_FAILED.test(m[2])) continue
        const quiet = QUIET_SERVICE.has(f) ? QUIET_READ.test(read(QUIET_SERVICE.get(f)!)) : /OWN_ERRORS|suppressErrorToast/.test(src)
        if (!quiet) offenders.push(`${f}: toasts "${m[2]}" for a read that raises its own; make that read with OWN_ERRORS`)
      }
    }
    expect(offenders).toEqual([])
  })

  it("sends a failed read in the interceptor through the policy, and useFetch's reads through the hook", () => {
    const interceptor = read("lib/axiosInstance.ts")
    expect(interceptor).toMatch(/method === "get" \|\| method === "head"\) \{\s*tellReadFailure\(error\)/)
    const hook = read("hooks/useFetch.ts")
    expect(hook).toMatch(/suppressErrorToast: true/)
    expect(hook.match(/failure\.run\(/g)?.length).toBe(3)
  })
})

// --- Writes (V-397): a row that says a failed write in place keeps its toast
// quiet (useSaveStatus claims the failure while it is on screen), so every
// row that saves through it must draw what it says. A row that dropped its
// status would leave a failed change unsaid.
describe("every row that says a failed write draws it", () => {
  it("passes useSaveStatus' status to what draws it: SavedTick, a row's status prop, or the hook's own caller", () => {
    const callers = sources.filter((f) => !/\.test\.tsx?$/.test(f) && f !== "components/ui/saveStatus.tsx" && /\buseSaveStatus\(\)/.test(read(f)))
    expect(callers.length).toBeGreaterThan(15)
    const silent = callers.filter((f) => !/SavedTick|\bstatus=\{[\w.]+\}|return \{[^}]*\bstatus\b/.test(read(f)))
    expect(silent).toEqual([])
  })
})

// A row's save status claims a failed write without the toast: every lazy card
// that saves a row (LegalHoldsCard, AppsCard, the AI switches) reaches
// components/ui/saveStatus, and the claim must not pull hooks/use-toast into
// its chunk. Only the request interceptor's side of the arbiter toasts.
describe("a row's save status reaches no toast", () => {
  it("claims through lib/http/writeSaid, never hooks/use-toast", () => {
    const { files } = walk(["components/ui/saveStatus.tsx"]) as { files: Map<string, string | null> }
    expect(files.has("hooks/use-toast.ts") ? chainOf(files, "hooks/use-toast.ts") : "").toBe("")
    expect(files.has("lib/http/writeSaid.ts")).toBe(true)
  })
})
