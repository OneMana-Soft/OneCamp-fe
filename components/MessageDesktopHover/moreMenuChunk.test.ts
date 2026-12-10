import { describe, expect, it } from "vitest"
import { dynamicImportRe, importRe, reach, routeEntries, routeReach, sourceOf } from "../../scripts/fluidity/reach.mjs"
import { pageFiles } from "../../scripts/fluidity/routes.mjs"

// A message's More menu draws its open body from a chunk of its own
// (slack-11 H4): the trigger stays in the page, the rows, the Remind me
// submenu and the in-place delete ask come when the menu is first wanted.
// These routes draw a message's menu in their comment lists; their first
// load carries the trigger and its rule, never the open menu.

const ROUTES = ["app/app/doc/[doc-id]/comment/[thread-id]/page.tsx", "app/app/doc/[doc-id]/comment/new/page.tsx", "app/app/task/[task-id]/page.tsx"]
const TRIGGER = "components/MessageDesktopHover/MessageDesktopDropdown.tsx"
const BODY = "components/MessageDesktopHover/messageMoreMenu.tsx"
/** The trigger's loader: the one import() of the body, apart from the trigger so the tests' setup can fetch it (vitest.setup.ts). */
const LOADER = "components/MessageDesktopHover/moreMenuLoad.ts"
/** What only the open menu draws. (The delete ask is drawn only there too, but the trigger hands in its frame, so it names DeleteConfirm.) */
/**
 * The menu's drawing pieces are handed in the same way (MENU_PARTS: the trigger loads components/ui/dropdown-menu with the page
 * anyway, and a body that imported them re-cut the layout's chunks, MAIN 00:4x 3 Dec), so the trigger names DropdownMenuContent
 * and DropdownMenuSubContent: what it must never do is draw them, so the guard reads their JSX.
 */
const OPEN_ONLY = ["<DropdownMenuContent", "<DropdownMenuSubContent", "RemindMeItems", "reminderChoices("]
/**
 * What the body may import: its drawing pieces. Its data, its service calls, its words, its icons and its delete ask's frame
 * come from the trigger as props; an icon the body imported would be one the page may lack (TABLE-282's icon rule), so none
 * is allowed, and the ask's frame, which other pages load statically, would gain a copy.
 * The registry's words are the one exception (MAIN 23:0x 2 Dec): only an open menu, the phone's sheet and the keys draw them,
 * so they come in the body's chunk (WORDS) and no first load carries them.
 */
const BODY_IMPORTS = ["react", "@/components/ui/dropdown-menu", "@/components/ui/button", "@/lib/conversation/messageWords"]
/** The registry's words (MESSAGE_WORDS): imported only by the lazy parts that draw them, never by a first load. */
const WORDS = "lib/conversation/messageWords.ts"

describe("the More menu's open body is a chunk of its own", () => {
  for (const page of ROUTES) {
    it(`${page.split("/").slice(2, -1).join("/")}: the first load holds the trigger and no open menu`, () => {
      const files = [...routeReach(page).keys()].map(String)
      expect(files.some((f) => f.endsWith(TRIGGER)), "the trigger stays in the page").toBe(true)
      expect(files.filter((f) => f.endsWith(BODY))).toEqual([])
      const trigger = sourceOf(files.find((f) => f.endsWith(TRIGGER))!)
      expect(OPEN_ONLY.filter((word) => trigger.includes(word))).toEqual([])
    })
  }

  it("the trigger loads the body by import(), and the body imports only its drawing pieces", () => {
    expect([...sourceOf(TRIGGER).matchAll(importRe)].map((m) => m[1])).toContain("@/components/MessageDesktopHover/moreMenuLoad")
    const loads = [...sourceOf(LOADER).matchAll(dynamicImportRe)].map((m) => m[1])
    expect(loads).toContain("@/components/MessageDesktopHover/messageMoreMenu")
    expect([...sourceOf(LOADER).matchAll(importRe)].map((m) => m[1]), "the loader brings nothing but the fetch").toEqual(["@/lib/lazy/once"])
    const imports = [...sourceOf(BODY).matchAll(importRe)].map((m) => m[1])
    expect(imports.filter((spec) => !BODY_IMPORTS.includes(spec))).toEqual([])
    expect([...sourceOf(BODY).matchAll(dynamicImportRe)]).toEqual([])
  })

  it("the registry's words reach no first load: the open menu imports them itself", () => {
    const firstLoads = [...reach(pageFiles().flatMap((page) => routeEntries(page))).keys()].map(String)
    expect(firstLoads.filter((f) => f.endsWith(WORDS)), "no page, layout or boundary imports the words statically").toEqual([])
    expect(firstLoads.filter((f) => /^export const MESSAGE_WORDS\b/m.test(sourceOf(f))), "nor holds the table itself").toEqual([])
    expect([...sourceOf(BODY).matchAll(importRe)].map((m) => m[1]), "the open menu brings its words").toContain("@/lib/conversation/messageWords")
    // The toolbar's word for a thread is drawn on the first load: it stays there (messageActions) and the table imports it, one source.
    expect([...sourceOf(WORDS).matchAll(importRe)].map((m) => m[1]), "the words bring nothing but that one").toEqual(["@/lib/conversation/messageActions"])
  })
})
