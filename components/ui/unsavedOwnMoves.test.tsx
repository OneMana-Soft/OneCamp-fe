import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, screen } from "@testing-library/react"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import type { ReactNode } from "react"
import { useRouter } from "next/navigation"
import { renderAtAddress } from "@/lib/testing/nextAddress"

// A MOVE THE PAGE MAKES TO ITS OWN QUERY NEVER ASKS (CR 4980, MAIN, 9 Dec 2026).
//
// Every way off a page with unsaved work asks first (components/ui/unsavedGuard,
// unsavedLeave.test). A push or replace that keeps the page and changes only its query, made by the
// page itself (a tab, a tool's ?tool=, a dialog opened from ?open=), leaves the work on screen, so it
// never asks: one from away (a link's press, the command palette) asks, as a link always did.
//
// The moves of that kind found that can run while something holds unsaved work (a SaveBar on the
// admin pages; a form's edits, a release's notes or a clip in their dialogs, which are modal, so only a
// move the page makes by itself runs under them), each below with its own router and its own address:
//   components/admin/ai/AIAgentsSection.tsx        choose: a sub-tab of AI & agents (?sub=), with nothing unsaved; with a
//                                                  SaveBar's changes it moves from away (the tab change unmounts the panel
//                                                  that holds them: CODE-REVIEWER-902, CR 4997)
//   hooks/useOpenFromUrl.ts:64                     ?open= taken out once its dialog opens, on every page (LayoutContent)
//   components/project/ProjectToolButtons.tsx:117  ?tool= taken out once its tool opens, on the project page
//   components/project/ProjectLinksStrip.tsx:31    ?tool=links, the project's Links
//   components/project/projectTaskDesktop.tsx:197  a count's filter (?status=…), the project page
//   components/recording/useMomentLink.ts:28       ?t= taken out once the moment opens, a recording's page
//   components/channel/channelListTabs.tsx:47      a channel list's tab
//   components/activity/activityListTabs.tsx:206   the activity tabs' address
//   components/activity/activityFeedList.tsx:314   the activity feed's address
//   components/doc/docListTabs.tsx:140             the docs list's tab
//   components/project/ProjectsOverview.tsx:595    the projects overview's view, written as ?view=…
// Not router moves, so never asked about: history.replaceState in app/app/admin/page.tsx (its
// ?success= cleanup), MarketplaceCard, ImportCard, AppsCard, SlackImportCard, useTabInAddress.
// From away, so they ask: a link's press (unsavedGuard), the command palette (CommandPalette,
// useCommandRunner: lib/navigation/awayRouter; CommandActionBridge: fromAway), a notification's way in
// (FCMHandler), Search settings' jump (SettingsNav), an Alt-press on a link (useSplitView).

const state = vi.hoisted(() => ({ asked: [] as { title: string; onConfirm: () => void }[] }))
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => (opts: (typeof state.asked)[number]) => void state.asked.push(opts) }))
const dispatch = vi.hoisted(() => vi.fn())
vi.mock("react-redux", async (actual) => ({ ...(await actual<typeof import("react-redux")>()), useDispatch: () => dispatch }))
// AI & agents' sub-pages stand in as one line each (components/admin/ai/aiAgentsTabs.test.tsx does the same), but
// Overview holds a SaveBar, as ModelsTab (ModelRoutingCard), AgentsTab (AgentDelegationCard) and GovernanceTab
// (MCPServerCard) do: in its panel, as in the app, with changes while `overview.dirty`.
const overview = vi.hoisted(() => ({ dirty: false }))
for (const tab of ["ModelsTab", "AgentsTab", "GovernanceTab", "UsageTab", "AdvancedTab"])
  vi.doMock(`@/components/admin/ai/tabs/${tab}`, () => ({ default: () => <div>{tab}</div> }))
vi.doMock("@/components/admin/ai/tabs/OverviewTab", async () => {
  const { SaveBar } = await import("@/components/ui/settingsSection")
  return { default: () => <SaveBar dirty={overview.dirty} saving={false} onSave={() => {}} onDiscard={() => {}} what="model changes" /> }
})

const { AppRouterProvider, useAppRouter, leaving } = await import("@/lib/navigation/appRouter")
// The confirm the app's pages hand the guard (app/app/ClientProviders: the store's).
leaving.confirm = (opts) => void state.asked.push(opts)
const { useUnsavedClose } = await import("@/components/ui/unsavedClose")
const { unsavedWhat } = await import("@/lib/unsavedChanges")
const { default: AIAgentsSection } = await import("@/components/admin/ai/AIAgentsSection")
const { useOpenFromUrl } = await import("@/hooks/useOpenFromUrl")

type Move = (href: string, options?: { scroll?: boolean }) => void
let moves: { next: { push: Move; replace: Move }; app: { push: Move; replace: Move } }
function Navigates() {
  moves = { next: useRouter(), app: useAppRouter() }
  return null
}
function Holds() {
  useUnsavedClose("changes to this form")
  return null
}
function OpensFromUrl() {
  useOpenFromUrl()
  return null
}

const nudged = vi.fn()
beforeEach(() => {
  state.asked.length = 0
  overview.dirty = false
  nudged.mockClear()
  dispatch.mockClear()
  window.addEventListener("onecamp:save-nudge", nudged)
})
afterEach(() => {
  cleanup()
  window.removeEventListener("onecamp:save-nudge", nudged)
})

/** The page drawn, and the guard's chunk let come: its unsaved work sent for it (lib/unsavedChanges). */
async function draw(url: string, page: ReactNode) {
  history.replaceState(null, "", url)
  const at = renderAtAddress(
    <AppRouterProvider>
      {page}
      <Navigates />
    </AppRouterProvider>,
    url,
  )
  await act(async () => {
    await import("@/components/ui/unsavedGuard")
    for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0))
  })
  return at
}

describe("the moves a page makes to its own query, with work unsaved", () => {
  it("AI & agents' sub-tab with nothing unsaved: no ask, the tab moves and the replace reaches Next as made", async () => {
    const at = await draw("/app/admin?tab=ai-models", <AIAgentsSection />)
    const models = screen.getByRole("tab", { name: "Models" })
    act(() => void (fireEvent.mouseDown(models), fireEvent.click(models)))
    expect(at.router.replace).toHaveBeenCalledWith("/app/admin?tab=ai-models&sub=models", { scroll: false })
    expect(screen.getByRole("tab", { name: "Models" }).getAttribute("aria-selected")).toBe("true")
    expect(state.asked).toHaveLength(0)
  })

  it("AI & agents' sub-tab with a SaveBar's changes in its panel asks from away, and the panel stays until Discard", async () => {
    // The tab change unmounts the panel the SaveBar is in (Radix Tabs.Content), so it is not a move within the page's
    // work: it asks as from away, and the ?sub= the replace writes moves the tab (CODE-REVIEWER-902, CR 4997).
    overview.dirty = true
    const at = await draw("/app/admin?tab=ai-models", <AIAgentsSection />)
    // Overview's chunk (next/dynamic) comes, with its SaveBar's changes.
    await screen.findByRole("region", { name: "Unsaved changes" })
    expect(unsavedWhat()).toBe("model changes")
    const models = screen.getByRole("tab", { name: "Models" })
    act(() => void (fireEvent.mouseDown(models), fireEvent.click(models)))
    expect(nudged).not.toHaveBeenCalled()
    expect(state.asked.map((a) => a.title)).toEqual(["Discard your unsaved model changes?"])
    expect(at.router.replace).not.toHaveBeenCalled()
    expect(unsavedWhat()).toBe("model changes")
    act(() => state.asked[0].onConfirm())
    expect(at.router.replace).toHaveBeenCalledWith("/app/admin?tab=ai-models&sub=models", { scroll: false })
    act(() => at.go("/app/admin?tab=ai-models&sub=models"))
    expect(screen.getByRole("tab", { name: "Models" }).getAttribute("aria-selected")).toBe("true")
    expect(unsavedWhat()).toBeNull()
  })

  it("?open= taken out once its dialog opens, under a form's edits: no ask", async () => {
    const at = await draw(
      "/app/project/p1?tab=kanban&open=createTask&title=Ship",
      <>
        <Holds />
        <OpensFromUrl />
      </>,
    )
    expect(dispatch).toHaveBeenCalledTimes(1)
    expect(at.router.replace).toHaveBeenCalledWith("/app/project/p1?tab=kanban", { scroll: false })
    expect(state.asked).toHaveLength(0)
  })

  // Each with the router its file uses and the address it writes.
  const own: [string, "next" | "app", "push" | "replace", string, string][] = [
    ["ProjectToolButtons.tsx:117 ?tool= out", "next", "replace", "/app/project/p1?tab=kanban&tool=time", "/app/project/p1?tab=kanban"],
    ["ProjectLinksStrip.tsx:31 ?tool=links", "next", "replace", "/app/project/p1?tab=releases", "/app/project/p1?tab=releases&tool=links"],
    ["projectTaskDesktop.tsx:197 a count's filter", "next", "push", "/app/project/p1?tab=list", "/app/project/p1?tab=list&status=overdue"],
    ["useMomentLink.ts:28 ?t= out", "next", "replace", "/app/recording/r1?t=42", "/app/recording/r1"],
    ["channelListTabs.tsx:47 a tab", "next", "replace", "/app/channel?tab=all", "/app/channel?tab=mine"],
    ["activityListTabs.tsx:206 its tab", "next", "replace", "/app/activity?tab=all", "/app/activity?tab=mentions"],
    ["activityFeedList.tsx:314 its address", "app", "replace", "/app/activity?tab=all", "/app/activity?tab=all&unread=1"],
    ["docListTabs.tsx:140 a tab", "next", "replace", "/app/doc?tab=recent", "/app/doc?tab=shared"],
    ["ProjectsOverview.tsx:595 ?view=", "next", "replace", "/app/project?view=list", "?view=workload"],
  ]
  it.each(own)("%s: no ask, the move reaches Next as made", async (_name, router, move, from, to) => {
    const at = await draw(from, <Holds />)
    act(() => moves[router][move](to, { scroll: false }))
    expect(at.router[move]).toHaveBeenCalledWith(to, { scroll: false })
    expect(state.asked).toHaveLength(0)
  })
})

describe("the ways from away move as from away (their moves ask even within the page)", () => {
  const read = (f: string) => readFileSync(join(process.cwd(), f), "utf8")
  it.each(["components/ui/CommandPalette.tsx", "components/command/useCommandRunner.ts"])("%s moves through useAwayRouter alone", (f) => {
    const src = read(f)
    expect(src).toMatch(/const router = useAwayRouter\(\)/)
    expect(src).not.toMatch(/\buse(App)?Router\(\)/)
  })
  // In the shell, so not through lib/navigation/awayRouter (a module the shell and the palette's lazy chunks both
  // took is copied into lazy chunks: lib/lazy/lazyStaticGuard V-1571): each of their moves is made fromAway.
  it.each(["components/command/CommandActionBridge.tsx", "components/fcm/FCMHandler.tsx"])("%s makes every move from away", (f) => {
    const src = read(f)
    const moves = src.match(/\brouter\.(push|replace)\(/g) ?? []
    expect(moves.length).toBeGreaterThan(0)
    expect(src.match(/fromAway\(\(\) => router\.(push|replace)\(/g) ?? []).toHaveLength(moves.length)
    expect(src).not.toMatch(/from "@\/lib\/navigation\/awayRouter"/)
  })
  it.each([
    ["components/ui/unsavedGuard.ts", "fromAway(() => leaving.moves?.push(url.pathname + url.search + url.hash))"],
    ["components/navigationBar/desktop/SettingsNav.tsx", "fromAway(() => router.push(href))"],
    ["hooks/useSplitView.ts", "fromAway(() => router.push(a.pathname + a.search + a.hash))"],
  ])("%s makes its jump from away", (f, line) => expect(read(f)).toContain(line))
})
