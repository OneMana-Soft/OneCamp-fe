// @vitest-environment node
import { existsSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { describe, expect, it } from "vitest"
import { testFiles } from "@/lib/testing/sourceFiles"
import { againstKnown, unmarkedComputerSites, type ModuleText } from "@/lib/testing/computerTitles"

// Computer-only flows say so (BH1-P390). A release gate runs every spec again in a phone project (390 px,
// touch), and a context opened there inherits its touch, even one sized as a computer. A computer's flow then
// fails on every run, on LIVE too: protectedLock's owner bar and its Unlock context menu, splitArrange's
// narrower window, the docs block handle's hover. Each test or describe whose title says "computer" either
// calls computerOnly() (e2e/devices.ts), which skips it where the project is a phone, or says how it gets a
// computer. The rules are in lib/testing/computerTitles.ts.
//
// KNOWN holds the sites that passed none of the rules when this guard came in (BUGHUNT-LEAD-36 ruling (b),
// 2 Dec): computer flows sized as computers that inherit the phone project's touch and still passed at 390.
// It is keyed by file and title path, never by a line, and it only shrinks: a site not on it fails, a key no
// site has any more fails (take it off), and CEILING is its count, lowered with it. Each entry says why:
//   devices-helper  the file's DEVICES.computer is { viewport } only, opened through a helper;
//   use-viewport    a test.use({ viewport }) with no hasTouch;
//   default         the project's own context (resized at most);
//   screen-helper   a SCREENS loop's screen handed to a helper that opens the context with the screen's touch.
// The burn-down is V-1730: a computer context that drops touch (hasTouch: false, isMobile: false), or computerOnly().

const ROOT = process.cwd()
const moduleText: ModuleText = (file, from) => {
  for (const path of [join(ROOT, dirname(file), `${from}.ts`), join(ROOT, dirname(file), from, "index.ts")]) if (existsSync(path)) return readFileSync(path, "utf8")
  return null
}

describe("computer-only flows", () => {
  it("every e2e test or describe titled 'computer' is marked computerOnly() or says how it gets a computer", () => {
    const specs = testFiles(["e2e"], /\.spec\.ts$/)
    expect(specs.length).toBeGreaterThan(100)
    const sites = specs.flatMap((file) => unmarkedComputerSites(file, readFileSync(join(ROOT, file), "utf8"), moduleText))
    const { unlisted, stale } = againstKnown(sites, KNOWN.map(([key]) => key))
    expect(unlisted.map((s) => `${s.place} ${s.title}`), "mark these computerOnly() (e2e/devices.ts), or say how they get a computer").toEqual([])
    expect(stale, "these are marked or gone: take them off KNOWN and lower CEILING").toEqual([])
    expect(KNOWN.length).toBe(CEILING)
  })
})

describe("the frozen list", () => {
  it("names a site it doesn't hold, and a key no site has any more", () => {
    const sites = [{ key: "e2e/a.spec.ts › on a computer" }, { key: "e2e/b.spec.ts › on a computer" }]
    expect(againstKnown(sites, ["e2e/a.spec.ts › on a computer", "e2e/c.spec.ts › on a computer"])).toEqual({
      unlisted: [{ key: "e2e/b.spec.ts › on a computer" }],
      stale: ["e2e/c.spec.ts › on a computer"],
    })
    expect(againstKnown(sites, sites.map((s) => s.key))).toEqual({ unlisted: [], stale: [] })
  })
})

describe("the computer titles read from a spec", () => {
  const SCREENS = 'export const SCREENS = [{ name: "computer", width: 1280 }, { name: "phone", width: 390 }] as const'
  const fake: ModuleText = (_file, from) => (from === "./screens" ? SCREENS : null)
  const flagged = (text: string) => unmarkedComputerSites("e2e/fake.spec.ts", text, fake).map((s) => `${s.place} ${s.title}`)

  it("lets a title that never says computer be", () => {
    expect(flagged('test("on a laptop", async ({ page }) => {})')).toEqual([])
  })

  it("1. passes a site marked computerOnly(), in its body or from a describe's beforeEach, and flags one that isn't", () => {
    expect(flagged('test("on a computer, a menu", async ({ page }) => {\n  computerOnly()\n})')).toEqual([])
    expect(flagged('test.describe("on a computer", () => {\n  test.beforeEach(() => computerOnly())\n  test("a menu", async () => {})\n})')).toEqual([])
    expect(flagged('test("on a computer, a menu", async ({ page }) => {\n  await page.goto("/")\n})')).toEqual(["e2e/fake.spec.ts:1 on a computer, a menu"])
    // A mark inside one test of a describe is that test's, not the describe's.
    expect(flagged('test.describe("on a computer", () => {\n  test("a", async () => {\n    computerOnly()\n  })\n})')).toEqual(["e2e/fake.spec.ts:1 on a computer"])
  })

  it("2. passes a test.use that sets touch (screenUse, a hasTouch key, both branches of a choice), and flags one sized only", () => {
    expect(flagged('test.describe("on a computer", () => {\n  test.use({ viewport: { width: 1280, height: 800 }, hasTouch: false })\n  test("a", async () => {})\n})')).toEqual([])
    expect(flagged('test.use(screenUse(SCREENS[0], "light"))\ntest("on a computer", async () => {})')).toEqual([])
    expect(flagged('test.describe("on a computer", () => {\n  test.use({ viewport: { width: 1280, height: 800 } })\n  test("a", async () => {})\n})')).toEqual(["e2e/fake.spec.ts:1 on a computer"])
    expect(flagged('test.describe("on a computer", () => {\n  test.use(phone ? { hasTouch: true } : { viewport: { width: 1280, height: 800 } })\n})')).toEqual(["e2e/fake.spec.ts:1 on a computer"])
  })

  it("3. passes a site that opens its own context with touch set (hasTouch, screenUse), and flags one sized only by a viewport or unsized", () => {
    // A context sized only by a viewport inherits the phone project's touch (protectedLock :112 on LIVE).
    expect(flagged('test("on a computer", async ({ browser }) => {\n  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })\n})')).toEqual(["e2e/fake.spec.ts:1 on a computer"])
    expect(flagged('test("on a computer", async ({ browser }) => {\n  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, hasTouch: false })\n})')).toEqual([])
    expect(flagged('test("on a computer", async ({ browser }) => {\n  const context = await browser.newContext({ locale: "en-GB" })\n})')).toEqual(["e2e/fake.spec.ts:1 on a computer"])
  })

  it("4. passes a phone flow that names a computer inside a phone describe, and flags it inside any other", () => {
    expect(flagged('test.describe("on a phone", () => {\n  test("views kept on a computer don\'t draw", async () => {})\n})')).toEqual([])
    expect(flagged('test.describe("on a tablet", () => {\n  test("views kept on a computer don\'t draw", async () => {})\n})')).toEqual(["e2e/fake.spec.ts:2 views kept on a computer don't draw"])
  })

  it("5. reads a loop over imported SCREENS: passes the screen given to screenUse() or the device to computerOnly(device), and flags it given to neither", () => {
    const head = 'import { SCREENS, screenUse } from "./screens"\n'
    expect(flagged(`${head}for (const screen of SCREENS) {\n  test.describe(\`\${screen.name}, light\`, () => {\n    test.use(screenUse(screen, "light"))\n    test("a", async () => {})\n  })\n}`)).toEqual([])
    expect(flagged(`${head}for (const screen of SCREENS) {\n  test(\`a menu (\${screen.name})\`, async () => {\n    computerOnly(screen.name)\n  })\n}`)).toEqual([])
    expect(flagged(`${head}for (const screen of SCREENS) {\n  test.describe(\`\${screen.name}, light\`, () => {\n    test.use({ colorScheme: "light" })\n  })\n}`)).toEqual(["e2e/fake.spec.ts:3 computer, light"])
  })

  it("fills a hole from a loop written in the file, by name, slot and field", () => {
    expect(flagged('for (const device of ["computer", "phone"] as const) {\n  test(`a bar (${device})`, async () => {})\n}')).toEqual(["e2e/fake.spec.ts:2 a bar (computer)"])
    expect(flagged('for (const [name, size] of [["a computer", 1280]] as const) {\n  test(`on ${name}`, async () => {})\n}')).toEqual(["e2e/fake.spec.ts:2 on a computer"])
    expect(flagged('const VIEWS = [{ on: "a computer" }]\nVIEWS.forEach((view) => test(`on ${view.on}`, async () => {}))')).toEqual(["e2e/fake.spec.ts:2 on a computer"])
  })
})

/** Only goes down, with KNOWN. */
const CEILING = 141

type Reason = "devices-helper" | "use-viewport" | "default" | "screen-helper"
const KNOWN: ReadonlyArray<readonly [string, Reason]> = [
  ["e2e/boardAddWork.spec.ts › a project's task dragged onto the board and a task found by search pressed are cards; a card under the pointer says so itself (computer)", "devices-helper"],
  ["e2e/boardAddWork.spec.ts › on a new, empty board, a task let go on the starter card is laid right there, and the starter card is gone (computer)", "devices-helper"],
  ["e2e/boardAddWork.spec.ts › a deleted project listed first, and one deleted since, are passed over: the next one's tasks show, never \"Loading tasks…\" for good (${device})", "devices-helper"],
  ["e2e/boardCards.spec.ts › a task's link pasted on the board is its card, live, and ticked done in place (${device})", "devices-helper"],
  ["e2e/boardCodeBlock.spec.ts › an editor makes a code block from the board's tools, copies it and edits it in place (${device})", "devices-helper"],
  ["e2e/boardCodeBlock.spec.ts › a share link's guest reads and copies a board's code blocks, Auto ones too, with no Edit (${device})", "devices-helper"],
  ["e2e/boardDrawing.spec.ts › a board's highlighter and its held strokes (miro-10) › a highlight across a note leaves it readable, a held square becomes a rectangle that undo gives back as ink, a quick stroke stays ink (${device}, ${theme})", "devices-helper"],
  ["e2e/boardDrawing.spec.ts › a board's highlighter and its held strokes (miro-10) › a viewer gets neither the highlighter nor the pen, and M does nothing (${device})", "devices-helper"],
  ["e2e/boardExport.spec.ts › a board's exports › makes no export the admin log refused, and says why on top of the dialog or sheet: the dialog's CSV and a picture's PNG on a computer, a picture's PNG on a phone", "devices-helper"],
  ["e2e/boardFacilitation.spec.ts › on a computer, the facilitation bar keeps each action in its row, starts from menus, and shows the results above it", "devices-helper"],
  ["e2e/boardFacilitation.spec.ts › on a ${device}, while the bar's code is slow the board works, and the bar lands whole without moving anything", "devices-helper"],
  ["e2e/boardFacilitation.spec.ts › on a ${device}, when the bar's code can't come its place says so, the board works, and Try again brings the bar", "devices-helper"],
  ["e2e/boardFacilitation.spec.ts › a viewer's tab claiming to present, hold and bring everyone moves nobody, on a computer or a phone", "devices-helper"],
  ["e2e/boardFilters.spec.ts › board filters on a ${device}", "devices-helper"],
  ["e2e/boardFilters.spec.ts › a project's Attachments tab on a ${device} lists its boards and opens them in Boards, filtered to it", "devices-helper"],
  ["e2e/boardFind.spec.ts › a search hit on a board's words opens it at them: lit, listed frames first, Replace all is one undo, and Ctrl+F is the board's only while it has the focus (computer, ${theme})", "devices-helper"],
  ["e2e/boardFind.spec.ts › a typed word's match off a computer's screen comes into view before any step, unselected, one in view stays put, and a step then selects it (computer, ${theme})", "devices-helper"],
  ["e2e/boardFind.spec.ts › a typed word's match under a computer's Find panel comes out from under it before any step (computer, ${theme})", "devices-helper"],
  ["e2e/boardFind.spec.ts › a viewer finds on a board but never replaces: no Replace, and the board's words stay (computer, ${theme})", "devices-helper"],
  ["e2e/boardFind.spec.ts › Find dims the rest of the board while it has matches, on until it's turned off, and it ends with Find (${device}, ${theme}${motion === \"reduce\" ? \", reduced motion\" : \"\"})", "devices-helper"],
  ["e2e/boardFind.spec.ts › on a slow line, Find's frame rises at once, says it's slow at 10 s, and the panel fills it once its code lands (${device}, ${theme})", "devices-helper"],
  ["e2e/boardFirstMinutes.spec.ts › a board's first ten minutes › a board reopened after drawing still makes clean notes and shapes (${device}, ${theme})", "devices-helper"],
  ["e2e/boardFirstMinutes.spec.ts › a board's first ten minutes › a board set to Hand-drawn stays hand-drawn after a reopen (${device}, ${theme})", "devices-helper"],
  ["e2e/boardFirstMinutes.spec.ts › a note's words fit it › on a computer, a note keeps its size as its words grow, down to the floor and past it, and Alt+N sizes it", "devices-helper"],
  ["e2e/boardFirstMinutes.spec.ts › a note's words fit it › on a computer, a note fitted before its face has come fits again when the face lands", "devices-helper"],
  ["e2e/boardFirstMinutes.spec.ts › a note's words fit it › on a computer, a note's words wear its ink from their first letter, and keep it through a size (V-95)", "devices-helper"],
  ["e2e/boardFirstMinutes.spec.ts › a note's words fit it › on a computer, a note sized by Alt+N opens its words again on a double press, and the board stays up (V-104)", "devices-helper"],
  ["e2e/boardFirstMinutes.spec.ts › a board's faces come from this server › on a computer, a note's handwriting face loads with no CDN to reach, and nothing asks one (V-94)", "devices-helper"],
  ["e2e/boardFrameTasks.spec.ts › a retro's actions become tasks from their frame, the prompt left out (${device})", "devices-helper"],
  ["e2e/boardFrames.spec.ts › a frame starts at a size, from ${device === \"phone\" ? \"the Frames panel's Add a frame\" : \"the Frame tool\"} (${device})", "devices-helper"],
  ["e2e/boardFrames.spec.ts › a frame lays out its notes in a grid, in rows and in columns, growing to hold them (${device})", "devices-helper"],
  ["e2e/boardFrames.spec.ts › a note placed in a frame is the frame's, and its Lay out moves it (computer)", "devices-helper"],
  ["e2e/boardFrames.spec.ts › a note pressed 60 px inside a frame's edge joins it, wholly inside (computer)", "devices-helper"],
  ["e2e/boardFrames.spec.ts › a frame added at a size goes beside the notes, and a note, Tab's next and a pasted list join it (${device})", "devices-helper"],
  ["e2e/boardFrames.spec.ts › two sizes added in a row go a gap apart, in a line, over nothing (${device})", "devices-helper"],
  ["e2e/boardLaser.spec.ts › a laser on a board is seen by everyone on it, in its person's colour, and never sticks (${device}, ${theme})", "devices-helper"],
  ["e2e/boardLaser.spec.ts › a share link's guest sees a laser on the board, and no one's cursor or name (${device}, ${theme})", "devices-helper"],
  ["e2e/boardLaser.spec.ts › a held, moving laser keeps a short tail on everyone else's board, as on its drawer's (${device}, ${theme})", "devices-helper"],
  ["e2e/boardLaser.spec.ts › a laser held past the old 2000-point cap still moves on everyone else's board (${device})", "devices-helper"],
  ["e2e/boardLaser.spec.ts › with reduced motion, everyone else's laser is its pointer, with no moving trail (${device}, ${theme})", "devices-helper"],
  ["e2e/boardLayers.spec.ts › layers on a ${device}: make, name, move work, reorder, hide for everyone, reload, lock, delete", "devices-helper"],
  ["e2e/boardLayers.spec.ts › a guest who may draw pastes a copy of a hidden layer's shape on a ${device}: it lands on the top shown layer, drawn for the guest", "devices-helper"],
  ["e2e/boardMap.spec.ts › on a computer, the board's map opens from the zoom cluster, and a press on it brings that part of the board to the middle", "default"],
  ["e2e/boardMap.spec.ts › on a computer ${width} px wide, the bottom row's islands keep 8 px apart, the map's cluster too", "default"],
  ["e2e/boardMap.spec.ts › on a computer ${where}, where Excalidraw draws its phone tool row, the notes pill keeps a place", "default"],
  ["e2e/boardMap.spec.ts › on a computer ${where}, where Excalidraw draws its phone tool row, the board's own bars keep off Excalidraw's", "default"],
  ["e2e/boardMap.spec.ts › Follow fits what a phone shows to this computer, as the phone moves", "default"],
  ["e2e/boardMap.spec.ts › on a computer, an empty board's map shows only the part of the board this screen shows", "default"],
  ["e2e/boardMindMap.spec.ts › mind maps › a computer grows a map with Tab and Enter, laid out on every change", "default"],
  ["e2e/boardMindMap.spec.ts › mind maps › Tab and Enter keep up with a slow computer: CPU x${rate}, run ${n}", "default"],
  ["e2e/boardPhoneBar.spec.ts › on a computer", "use-viewport"],
  ["e2e/boardPolls.spec.ts › A poll on a slide: the presenter starts it, a follower votes and the tally moves live, the presenter closes it, a guest only reads (${device}, ${theme})", "devices-helper"],
  ["e2e/boardPolls.spec.ts › A slide's poll that can't be read, and a start the server refuses, say so in words (${device}, ${theme})", "devices-helper"],
  ["e2e/boardSheets.spec.ts › on a computer", "use-viewport"],
  ["e2e/boardSignals.spec.ts › on a computer a reaction from the header's popover rises under its sender's face, and with reduced motion only fades", "devices-helper"],
  ["e2e/boardSignals.spec.ts › on a ${device}, a reaction and a raised hand sent before someone opens the board never show to them as new, and the next ones do", "devices-helper"],
  ["e2e/boardSlides.spec.ts › Present steps through the frames in the Frames panel's order, with an outline, and a viewer follows (${device}, ${theme})", "devices-helper"],
  ["e2e/boardSlides.spec.ts › The outline's grid jumps to a slide, and Go to canvas leaves the slide while everyone follows, until Back to slide (${device}, ${theme})", "devices-helper"],
  ["e2e/boardSlides.spec.ts › Present on a board with no frames is as today, and its outline says how to add a frame (${device}, ${theme})", "devices-helper"],
  ["e2e/boardSlides.spec.ts › The presenter sees each slide's notes, written from the Frames panel; a follower and a guest never ask (${device}, ${theme})", "devices-helper"],
  ["e2e/boardSlides.spec.ts › Presenter notes' states and keys: offline, loading, a failed read, the cap, rows with and without, a long note, empty (${device}, ${theme})", "devices-helper"],
  ["e2e/boardStars.spec.ts › starred and recent boards › on a computer: star from More, the sidebar's row opens the board, unstar takes it away, an opened board is recent", "devices-helper"],
  ["e2e/boardTags.spec.ts › a tag shows on its notes in its colour, and its colour changes for everyone (${device})", "devices-helper"],
  ["e2e/boardTags.spec.ts › a selection clusters into a frame for each tag, named for it, and says when there's no tag to go by (${device})", "devices-helper"],
  ["e2e/boardTags.spec.ts › a note shows the tags that fit whole and counts the rest, and a tag too long for its note is cut short (${device})", "devices-helper"],
  ["e2e/boardTags.spec.ts › just above half size the chips still fit their notes, and farther out they step back (${device})", "devices-helper"],
  ["e2e/boardTags.spec.ts › a viewer sees a tag's colour change as an editor picks it, and is offered no colours (${device})", "devices-helper"],
  ["e2e/boardTags.spec.ts › a note's chips sit under Excalidraw's tool bar, its style panel and its menu (computer)", "devices-helper"],
  ["e2e/boardTags.spec.ts › the notes bar is on keys: Alt+G tidies the selection into an even grid for everyone, Alt+2 recolours it (computer)", "devices-helper"],
  ["e2e/boardTags.spec.ts › a filter by tag fades the notes without it, on this screen only, stays while the board is worked, and selects the rest (${device})", "devices-helper"],
  ["e2e/boardTags.spec.ts › with no tags yet, Filter by tag says to tag notes from the notes bar (${device})", "devices-helper"],
  ["e2e/boardTags.spec.ts › with tags enough to scroll, the filter's actions stay pinned in view (${device})", "devices-helper"],
  ["e2e/boardTags.spec.ts › on a computer, a dragged note's chips ride with it, and its bar steps aside and comes back above it at the drop", "devices-helper"],
  ["e2e/boardTags.spec.ts › on a computer, a frame dragged by its name sends its bar aside, and the bar comes back above it at the drop", "devices-helper"],
  ["e2e/boardUndo.spec.ts › a board's save dot says reconnecting while only its live connection is down, then saved (${device})", "default"],
  ["e2e/boardUndo.spec.ts › a board's save dot says offline while the device is, then saved (${device})", "default"],
  ["e2e/boardVoting.spec.ts › on a computer, Alt+U votes for each selected note and takes them all back from Vote, as the dots say", "devices-helper"],
  ["e2e/boardVoting.spec.ts › on a computer, a vote for more notes than are left changes nothing and says so", "devices-helper"],
  ["e2e/bookingPage.spec.ts › on ${name}, the page builds a handful of date formatters and one time zone picker", "use-viewport"],
  ["e2e/calendarEvent.spec.ts › a link to an event opens it beside the calendar on a computer", "use-viewport"],
  ["e2e/calendarRepeats.spec.ts › what repeats on the calendar on a computer, ${theme}", "use-viewport"],
  ["e2e/calendarYourWeek.spec.ts › your week on a computer, ${theme}", "use-viewport"],
  ["e2e/callLook.spec.ts › effects chosen in the green room are made lighter in the call when the computer can't keep up, on a ${device}", "devices-helper"],
  ["e2e/callMadeBackground.spec.ts › by keyboard alone the arrows reach Make one without choosing it, one Tab reaches the words, and focus follows every step, on a computer", "devices-helper"],
  ["e2e/chunkRecovery.spec.ts › a chat composer while the network is dead (${form})", "use-viewport"],
  ["e2e/composerKeys.spec.ts › on a computer", "use-viewport"],
  ["e2e/connectedPanel.spec.ts › on a computer (${theme})", "use-viewport"],
  ["e2e/dateFieldOnDemand.spec.ts › the date field on a page, on a computer", "default"],
  ["e2e/docSession.spec.ts › the doc session › without a header (${form}, ${colorScheme}), changes kept to sync are said, then that they are being saved, then saved", "default"],
  ["e2e/docSession.spec.ts › the doc session › on a computer (${colorScheme}), the save dot says reconnecting while only the live connection is down, and no notice repeats it", "default"],
  ["e2e/docSession.spec.ts › the doc session › offline with its socket gone (${form}, ${colorScheme}), the doc says offline, never reconnecting, and saves once back", "default"],
  ["e2e/docSession.spec.ts › the doc session › a sign-in nobody answers: a new connection brings the doc, and Try again does when that fails too (${form})", "default"],
  ["e2e/docs/docChartEmbed.spec.ts › a doc's first chart block draws its chart at once, with no chart room first (${form})", "default"],
  ["e2e/docs/findBar.spec.ts › ${screen.name}, a doc's Find with Replace open keeps each row on one line, room to type and ${screen.size} px buttons, and Replace all writes for everyone", "default"],
  ["e2e/docs/guestLinkCard.spec.ts › on ${screen.on}, a doc's link card keeps its two roles, asks no password and makes a link", "default"],
  ["e2e/docs/offlineFirstInput.spec.ts › a fresh doc typed into after the network died (${form})", "default"],
  ["e2e/docs/offlineLazyPieces.spec.ts › a fresh doc's pieces used for the first time with the network dead (${form})", "default"],
  ["e2e/docs/offlineLazyPieces.spec.ts › the docs home with its list's code not coming (${form})", "default"],
  ["e2e/docs/pageChrome.spec.ts › on ${screen.on}, general access names who it reaches in full, and its level menu marks the level", "default"],
  ["e2e/docs/phoneBar.spec.ts › a computer never draws the phone's Formatting bar, and formats from the selection bar", "default"],
  ["e2e/docs/viewedBy.spec.ts › Viewed by opens with the last 28 days, ${screen.name}, ${scheme}", "screen-helper"],
  ["e2e/endFocus.spec.ts › on a computer", "use-viewport"],
  ["e2e/forwardCount.spec.ts › the forward picker counts the places chosen to 100, on ${name} (${theme})", "default"],
  ["e2e/forwardCount.spec.ts › the forward picker stops at 100 places and says why, on ${name} (${theme})", "default"],
  ["e2e/groupCounts.spec.ts › on a computer", "use-viewport"],
  ["e2e/guestSignals.spec.ts › on a ${device}, a reaction sent before a link's guest opens the board never rises for them, and the next one does", "devices-helper"],
  ["e2e/guestSignals.spec.ts › on a computer a link's guest reacts from a popover under the React button", "devices-helper"],
  ["e2e/inputGroupStates.spec.ts › an input group draws a field's states from what it carries, on ${name}", "default"],
  ["e2e/interactionPolish.spec.ts › a computer", "default"],
  ["e2e/inviteDialog.spec.ts › ${label} on a server without email, ${theme}", "use-viewport"],
  ["e2e/inviteDialog.spec.ts › ${label}'s mixed invitation rounds, ${theme}", "use-viewport"],
  ["e2e/joinByCode.spec.ts › on a computer, ${theme}", "use-viewport"],
  ["e2e/labels.spec.ts › a board's sensitivity label (miro-44 L) › on a computer: a co-owner labels it from More; its chip, Share and Export say so; a lowering the server refuses says why", "devices-helper"],
  ["e2e/listWindow.spec.ts › a long list on a computer", "use-viewport"],
  ["e2e/listWindow.spec.ts › a long list keeps the reader's place as it grows, on a computer", "use-viewport"],
  ["e2e/liveFirstLoad.spec.ts › a project's board on a computer, by mouse", "use-viewport"],
  ["e2e/menuOnDemandTap.spec.ts › on a computer", "use-viewport"],
  ["e2e/menuOnDemandTap.spec.ts › a task row's priority, on a computer", "use-viewport"],
  ["e2e/palettePeek.spec.ts › on a computer, ${theme}", "use-viewport"],
  ["e2e/phoneFootFloor.spec.ts › on a computer", "default"],
  ["e2e/privateMode.spec.ts › on a computer, a note made in private mode reaches no other screen or the server until the round ends, a reload keeps it, and the end shows it to everyone", "devices-helper"],
  ["e2e/privateMode.spec.ts › on a computer, a public note rewritten at length in private keeps its public size and place on the server and on a teammate's screen", "devices-helper"],
  ["e2e/privateMode.spec.ts › on a ${device}, the author's tab shut in a round that then ends elsewhere shows the note's words when it opens again", "devices-helper"],
  ["e2e/privateMode.spec.ts › on a computer (${theme}), a teammate's held note is the note face down, its author's Make tasks leaves it out, and a browser that can't keep the words says so", "devices-helper"],
  ["e2e/projectFiles.spec.ts › on a computer", "use-viewport"],
  ["e2e/projectFiles.spec.ts › a project's links ${where}", "use-viewport"],
  ["e2e/reachScan.spec.ts › on a computer", "use-viewport"],
  ["e2e/selfHostedFont.spec.ts › a ${name} draws Inter from the app's own /fonts, cached for good", "default"],
  ["e2e/settingsRows.spec.ts › on a computer", "use-viewport"],
  ["e2e/shareInvite.spec.ts › on ${screen.on} (${screen.theme}), a doc's Share says no one matches, then invites an address to the workspace, its refusal and no connection said in the row", "default"],
  ["e2e/shareInvite.spec.ts › on ${screen.on} (${screen.theme}), a doc's Share invites an address on a server that couldn't email it, says so in the row and hands over its link", "default"],
  ["e2e/shareInvite.spec.ts › on ${screen.on} (${screen.theme}), a table's Share, opened by its manager with no one chosen, tells someone who may not invite to ask an admin, or share a link, and takes them to the link card", "default"],
  ["e2e/sheetEdgeFade.spec.ts › on a computer, ${theme}", "use-viewport"],
  ["e2e/shellHoldsStill.spec.ts › on a computer", "use-viewport"],
  ["e2e/taskListDraws.spec.ts › the task list on a computer, by the keyboard", "use-viewport"],
  ["e2e/taskListDraws.spec.ts › the task list on a computer, by a mouse", "use-viewport"],
  ["e2e/timelineAccess.spec.ts › a member who changes only their own tasks, on a computer", "use-viewport"],
  ["e2e/timelineAccess.spec.ts › a task from Unscheduled, carried on a computer", "use-viewport"],
  ["e2e/userStatus.spec.ts › on a computer", "use-viewport"],
  ["e2e/whoKnows.spec.ts › on a computer (${theme})", "use-viewport"],
  ["e2e/workSurfaceNews.spec.ts › on a computer", "use-viewport"],
]
