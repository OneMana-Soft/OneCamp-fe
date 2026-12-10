import { describe, expect, it } from "vitest"
import { readFileSync, readdirSync } from "node:fs"
import { resolve } from "node:path"
/**
 * On a list surface, the failure branch must be checked BEFORE the empty branch.
 *
 * This is an ordering bug, not a missing-feature bug, and ordering is exactly the
 * kind of thing that gets quietly reversed by a later edit. SWR leaves `data`
 * undefined when a request fails, so `items.length === 0` is true on failure as
 * well as on a genuinely empty list. Whichever branch is tested first wins. Put
 * the empty check first and the app tells a user with a hundred tables that they
 * have none — and offers no retry, because as far as the page knows nothing went
 * wrong.
 *
 * So this asserts the order in source for the surfaces that were fixed. It is
 * intentionally a small, named list rather than a codebase-wide rule: plenty of
 * components legitimately have no error branch (an inline widget, a count, a
 * surface whose parent already reports the failure), and a blanket rule would
 * either be wrong or be disabled.
 */
const root = resolve(__dirname, "..")
/**
 * Surfaces where a blank list is indistinguishable from a failure, and where the
 * empty copy makes a claim about the user's own work.
 */
const SURFACES = [
  // Pages.
  "app/app/tables/page.tsx",
  "app/app/templates/page.tsx",
  "app/app/board/page.tsx",
  "app/app/posts/page.tsx",
  // The recordings page and a channel's, a DM's and a group's tab draw RecordingsView.
  "components/recording/RecordingsView.tsx",
  // The user's own primary work. The empty copy on these asserts the work does
  // not exist, which is the most alarming reading of a failed request.
  "components/myTask/myTaskList.tsx",
  "components/project/ProjectsOverview.tsx",
  "components/project/timeline/ProjectTimeline.tsx",
  "components/project/ProjectsWorkload.tsx",
  "components/team/TeamList.tsx",
  "components/channel/channelListTabActive.tsx",
  "components/chat/chatUserList.tsx",
  // Activity. The empty copy here says nothing needs the user, which is the one
  // conclusion they must not reach from a request that merely failed.
  // Priority, All and Mentions are one list since 10 Oct.
  "components/activity/activityFeedList.tsx",
  // Comments. "Be the first to add a comment" invites a reply to a thread that
  // may already hold a discussion, which the user then talks over.
  "components/rightPanel/docCommentList.tsx",
  "components/rightPanel/docMobileCommentList.tsx",
  "components/rightPanel/taskInfoPanel.tsx",
  // Secondary user content.
  "components/channel/channelListTabArchive.tsx",
  "components/team/TeamListTabProject.tsx",
  "components/project/projectAttachmentList.tsx",
  "components/task/GitHubActivityTab.tsx",
  // Admin. Lower stakes than a member's own work, but the claim is still false —
  // and GitHubIntegrationCard's was actively misleading: isConnected is
  // `status?.connected || false`, so a failed status fetch read as "not
  // connected" and offered a Connect button that starts a redundant OAuth flow.
  "components/admin/ApiTokensCard.tsx",
  "components/admin/DataSourcesCard.tsx",
  "components/admin/McpServersCard.tsx",
  "components/admin/AgentsCard.tsx",
  "components/admin/WebhooksCard.tsx",
  "components/admin/SlackImportCard.tsx",
  "components/admin/GitHubIntegrationCard.tsx",
  // Wave 2 (10 Oct 2026): settings and admin surfaces that read SWR's isError.
  // The admin lists and cards whose failure comes from a service call held in
  // state (a load-failed flag rather than isError) are held by their own
  // behaviour tests instead, since this guard reads the SWR pattern.
  "components/connectors/ConnectorsCard.tsx",
  "components/admin/ArchiveCard.tsx",
  "components/admin/ImportCard.tsx",
  "components/admin/EmailSettingsCard.tsx",
  // Both said "No workflows yet" and "No AI activity yet" when their lists
  // failed (44614a16, fc046724).
  "components/admin/WorkflowsCard.tsx",
  "components/admin/AIActivityCard.tsx",
]
/**
 * Strips comments before any structural analysis.
 *
 * Not a nicety: the first version of the guard below was defeated by the
 * explanatory comment written beside the fix. TeamList's comment contains the
 * literal "!isError" while explaining why !isError is needed, so deleting the
 * real guard left the test still matching — on prose. A test that can be
 * satisfied by a comment is worse than no test, because it reports success.
 */
function stripComments(source: string): string {
  return source
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, " ") // {/* jsx */}
    .replace(/\/\*[\s\S]*?\*\//g, " ") // /* block */
    .replace(/^\s*\/\/.*$/gm, " ") // whole-line //
    .replace(/([^:"'`\\])\/\/[^\n"'`]*$/gm, "$1") // trailing //
}
describe("failed list fetches are not shown as empty", () => {
  it.each(SURFACES)("%s reports the failure and offers a retry", (rel) => {
    const src = readFileSync(resolve(root, rel), "utf8")
    expect(src, "must read isError from the fetch hook").toMatch(/isError/)
    // ErrorState, or on the hub's lists HubError (hub.md A9): the same claim
    // and retry, said where the hub's empty states sit.
    expect(src, "must render the shared ErrorState").toMatch(/<(ErrorState|HubError)\b/)
    // The retry must go through SWR's mutate for the key the surface is already
    // bound to — a retry built any other way could disagree with the cache. The
    // identifier is what is checked, not the call shape, because aliasing it
    // (`mutate: refetch`) is legitimate and SlackImportCard does exactly that.
    expect(src, "must offer a retry").toMatch(/onRetry=/)
    expect(src, "the retry must revalidate via SWR's mutate").toMatch(/\bmutate\b/)
  })

  /**
   * Surfaces whose empty state is driven by a DIFFERENT source than the fetch
   * being guarded, so excluding the error from it would be wrong.
   */
  const ORDERING_EXEMPT: Record<string, string> = {
    // Its only empty state is search-scoped ("No conversations match"), driven by
    // the search results rather than the chat-list fetch. A search with no matches
    // is genuinely empty whether or not the list fetch failed.
    "components/chat/chatUserList.tsx":
      "empty state belongs to the search results, not the guarded fetch",
  }

  it.each(SURFACES)("%s cannot render its empty state on a failure", (rel) => {
    if (ORDERING_EXEMPT[rel]) return
    const src = stripComments(readFileSync(resolve(root, rel), "utf8"))

    // EVERY empty state, not just the first. An earlier version checked only the
    // first occurrence, which under-covered files with more than one: removing the
    // !isError guard from GitHubIntegrationCard's "GitHub not connected" block
    // left the suite green, because the "No repositories linked" block above it
    // still carried a guard and was the only one examined.
    const sites = [...src.matchAll(/<(EmptyState|StatePlaceholder)\b/g)].map((m) => m.index!)
    if (sites.length === 0) return

    for (const at of sites) {
      const before = src.slice(0, at)

      // Only two things actually make an empty state unreachable on a failure, and
      // the distinction matters more than it looks:
      //
      //   exclusive   `isError ? … :` and `if (isError) return` — the empty branch
      //               is genuinely not evaluated.
      //   NOT         `{isError && …}` as a SIBLING block. The error renders, and
      //               then the empty block renders too, because nothing stopped it.
      //
      // An earlier version accepted "isError appears before the empty state", which
      // the sibling shape satisfies while still being broken; it passed when the
      // guard was deleted from TeamList. So a sibling block has to carry !isError
      // on the empty condition, and that is checked explicitly.
      const exclusiveChain = /\bisError\b[^?\n]*\?/.test(before)
      const earlyReturn = /if\s*\(\s*[\w.]*\bisError\b/.test(before)
      // Scoped to the enclosing JSX expression rather than the whole prefix, so a
      // guard on an EARLIER block cannot vouch for this one.
      const enclosing = before.slice(before.lastIndexOf("{"))
      const guardedEmpty = /!\s*[\w.]*\bisError\b/.test(enclosing)

      // A search-scoped empty state is exempt, and this is a real distinction
      // rather than a convenience: "no teams match your search" is true whether or
      // not a background fetch failed, and its emptiness is a property of the query.
      // Requiring !isError there would suppress a correct message.
      //
      // POLARITY is what separates the two, not the mere presence of the word.
      // A search block renders when a search IS active (`searchText && …`); the main
      // empty block mentions the same variable in order to EXCLUDE it
      // (`!searchText && …`). Matching on the identifier alone exempted TeamList's
      // main block and let a real regression through.
      const searchPositive = /(^|[^!\w.])[\w.]*[Ss]earch\w*\s*&&/.test(enclosing)
      if (searchPositive) continue

      expect(
        exclusiveChain || earlyReturn || guardedEmpty,
        `${rel}: an empty state at offset ${at} can still render while the fetch ` +
          "has failed, so a failed request gets reported to the user as 'you have " +
          "nothing here'. Use `isError ? … :`, an early return, or add !isError to " +
          "that block's own condition — an `{isError && …}` sibling block is not " +
          "enough on its own, because the empty block still renders after it.",
      ).toBe(true)
    }
  })
})

/**
 * The class, everywhere (UX review A27, 8 Dec): the named list above holds the
 * order on the surfaces fixed by hand, and kept missing new ones ("No booking
 * pages yet", "You don't have any tables yet", "Nothing in progress" all drew
 * on a failed read). This sweep reads every screen: one that reads a list from
 * the server and draws empty copy must also read the failure (isError) or draw
 * an error state, and no failed read is stored as an empty list. It starts at
 * no offenders and keeps no list of excused files: fix the screen.
 *
 * The first two rules read a file as a whole, so they passed a hook they don't
 * name (useGoals, useTaskViews), a catch that stores [] another way
 * (`catch { setSessions([]) }`, `.catch(() => live && setCustomers([]))`), and
 * empty copy they don't know ("No earlier chats", "No open goals")
 * (CODE-REVIEWER-888 item 6). Two more rules, each on a stated principle:
 * - A: a hook's answer the screen waits for (its destructure names isLoading or
 *   loading) is a read, whatever the hook's name. If the component that holds
 *   it draws empty copy, the same destructure names the read's failure
 *   (isError, error, failed, loadFailed or status). A hook that answers no
 *   failure starts answering it (useTaskViews, useProjectStatuses).
 * - B: a catch (`.catch(…)` or `catch {…}`, matched to its closing bracket)
 *   that stores an empty list (set…([])) in a file that draws empty copy also
 *   sets a failed flag (set…Error|Failed|Failure|Problem) in the same body.
 * Empty copy, for both: the empty primitives, a quoted or JSX-text "No …" or
 * "Nothing …" (not an aria-label), "No … yet", "You don't have any".
 */
describe("every list says a failed read, not 'nothing here'", () => {
  const files: string[] = []
  const walk = (dir: string) => {
    for (const entry of readdirSync(resolve(root, dir), { withFileTypes: true })) {
      const rel = `${dir}/${entry.name}`
      if (entry.isDirectory()) walk(rel)
      else if (/\.tsx$/.test(entry.name) && !/\.(test|spec)\.tsx$/.test(entry.name)) files.push(rel)
    }
  }
  walk("app")
  walk("components")
  const read = (rel: string) => stripComments(readFileSync(resolve(root, rel), "utf8"))

  // A list read from the server: a fetch hook whose answer is waited for (isLoading) or stood in for by an empty list.
  const FETCH = /\buse(Fetch|FetchOnlyOnce|SWR)\s*[<(]/
  const LIST = /\bisLoading\b|\bdata\??\.[\w?.]*\s*(\|\||\?\?)\s*\[\]/
  // Empty copy: the empty primitives, or the words that say there is nothing.
  const EMPTY = /<(EmptyState|ResourceListEmpty|StatePlaceholder)\b|\bNo [a-z][^"'`<>{}\n]{0,40} yet\b|You don.t have any|\bNothing (in progress|here|yet)\b/
  // The failure, read: SWR's isError, or one of the shared error states. A screen may also hand its read's failure
  // (error={…}) to the shared rules dialog, which draws ErrorState with Try again first (the next test holds it to that).
  const FAILURE = /\bisError\b|<(ErrorState|ErrorRow|LoadFailureState|LoadFailedRow|HubError|PublicGone)\b|<RulesDialog\b[^<]*?\berror=\{/

  it("a screen that reads a list and draws empty copy reads the failure too", () => {
    const offenders = files.filter((rel) => {
      const src = read(rel)
      return FETCH.test(src) && LIST.test(src) && EMPTY.test(src) && !FAILURE.test(src)
    })
    expect(offenders, "read isError and draw ErrorState (ErrorRow in a one-row slot) with Try again before the empty copy").toEqual([])
  })

  it("the shared rules dialog a screen hands its failure to draws ErrorState before anything else, its empty copy included", () => {
    const src = read("components/work/rules/RulesDialog.tsx")
    const failed = src.search(/\bif\s*\(\s*error\s*\)\s*\{\s*body\s*=\s*<ErrorState\b[^\n]*onRetry=/)
    expect(failed, "if (error) { body = <ErrorState … onRetry=… /> } heads the body's chain").toBeGreaterThan(-1)
    expect(failed).toBeLessThan(src.search(/<EmptyState\b/))
  })

  it("no failed read is stored as an empty list", () => {
    const offenders = files.filter((rel) => /\.catch\(\s*\(\s*\w*\s*\)\s*=>\s*set\w+\(\s*\[\s*\]\s*\)\s*\)/.test(read(rel)))
    expect(offenders, "keep the failure (a failed flag) and draw ErrorState with Try again; [] says there is nothing").toEqual([])
  })

  // The wider empty copy rules A and B look for: the primitives, any quoted or JSX-text "No …" / "Nothing …" that isn't
  // an aria-label, "No … yet", "You don't have any".
  const EMPTY_ANY = /<(EmptyState|ResourceListEmpty|StatePlaceholder)\b|(?<!aria-label=)["'`>]\s*(No|Nothing) [a-z][^"'`<>{}\n]{0,60}["'`<]|\bNo [a-z][^"'`<>{}\n]{0,40} yet\b|You don.t have any/

  it("a hook read the screen waits for names its failure where the component draws empty copy (rule A)", () => {
    const offenders: string[] = []
    for (const rel of files) {
      const src = read(rel)
      if (!EMPTY_ANY.test(src)) continue
      for (const m of src.matchAll(/const\s*\{([^}]*)\}\s*=\s*(use[A-Z]\w*)\s*[<(]/g)) {
        if (!/\bisLoading\b|\bloading\b/.test(m[1]) || /\b(isError|error|failed|loadFailed|status)\b/.test(m[1])) continue
        // The component that holds the read: up to the file's next top-level function or Component.
        const rest = src.slice(m.index)
        const end = rest.slice(1).search(/\n(export\s+)?(default\s+)?(function\s|const\s+[A-Z]\w*\s*[:=])/)
        if (EMPTY_ANY.test(end < 0 ? rest : rest.slice(0, end + 1))) offenders.push(`${rel} ${m[2]}`)
      }
    }
    expect(offenders, "name the read's failure (the hook answers isError) and draw ErrorState/ErrorRow with Try again before the empty copy").toEqual([])
  })

  it("a catch that stores an empty list sets a failed flag in the same body (rule B)", () => {
    // The body from its opening bracket to the one that closes it.
    const body = (src: string, at: number, open: string, close: string) => {
      let depth = 0
      for (let j = at; j < src.length; j++) {
        if (src[j] === open) depth++
        else if (src[j] === close && --depth === 0) return src.slice(at, j + 1)
      }
      return src.slice(at)
    }
    const offenders: string[] = []
    for (const rel of files) {
      const src = read(rel)
      if (!EMPTY_ANY.test(src)) continue
      const bodies = [
        ...[...src.matchAll(/\.catch\s*\(/g)].map((m) => body(src, m.index + m[0].length - 1, "(", ")")),
        ...[...src.matchAll(/\bcatch\s*(\([^)]*\))?\s*\{/g)].map((m) => body(src, m.index + m[0].length - 1, "{", "}")),
      ]
      if (bodies.some((b) => /\bset[A-Z]\w*\(\s*\[\s*\]\s*\)/.test(b) && !/\bset\w*(Error|Failed|Failure|Problem)\s*\(/.test(b))) offenders.push(rel)
    }
    expect(offenders, "keep the failure in a failed flag beside the [] and draw ErrorState/ErrorRow with Try again").toEqual([])
  })
})
