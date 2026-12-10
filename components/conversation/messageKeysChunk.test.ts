import { describe, expect, it } from "vitest"
import { dynamicImportRe, importRe, routeEntries, sourceOf, walk } from "../../scripts/fluidity/reach.mjs"
import { pageFiles } from "../../scripts/fluidity/routes.mjs"

// The layout's chunks are cut by signature: the set of groups (each page, layout and
// lazy chunk) that reach a module. H4's first cut gave lib/goKeys, lib/shortcuts/pageGroups
// and lib/whenIdle more groups (the chat, group and channel pages through the message keys'
// hook; every message page through the More trigger's idle warm) and @radix-ui/react-popper
// and components/ui/floatMark one more (the More menu's open body), and the layout re-cut
// from 4 chunks to 5: one more request and +1,130 gz on 64 routes (MAIN 00:4x 3 Dec). So the
// message pieces a page loads reach none of the layout's key and idle helpers, and the open
// body reaches no menu primitive: the trigger, which the page loads anyway, hands them in.

const HOOK = "components/conversation/useMessageFocus.ts"
const TRIGGER = "components/MessageDesktopHover/MessageDesktopDropdown.tsx"
const BODY = "components/MessageDesktopHover/messageMoreMenu.tsx"
/** The More menu's one loader (MAIN 21:5x: one lazy module, one loader every call site uses). */
const LOADER = "components/MessageDesktopHover/moreMenuLoad.ts"
/** What the layout holds for keys and idle work. */
const LAYOUT_HELD = ["lib/goKeys.ts", "lib/shortcuts/pageGroups.ts", "lib/whenIdle.ts"]

describe("the message pieces a page loads add no group to the layout's key and idle helpers", () => {
  it("the message keys' hook reaches no Go chord, keys list or idle helper", () => {
    const { files } = walk([HOOK])
    expect(LAYOUT_HELD.filter((f) => files.has(f))).toEqual([])
  })

  // The keys' own chunk too: a lazy group that reached lib/goKeys and lib/shortcuts/pageGroups gave
  // them one more chunk group, and the layout's chunks were cut again (+422 gz on every /app route,
  // MAIN 03:0x 3 Dec). The layout hands both over at run time (hooks/useAppKeys, APP_KEYS_ASK).
  it("the message keys' own chunk reaches no Go chord, keys list or idle helper: the layout hands them over", () => {
    const { files } = walk(["components/conversation/messageFocusKeys.ts"])
    expect(LAYOUT_HELD.filter((f) => files.has(f))).toEqual([])
  })

  it("the More trigger reaches no idle helper", () => {
    const { files } = walk([TRIGGER])
    expect(files.has("lib/whenIdle.ts")).toBe(false)
  })

  it("the open More menu reaches no menu primitive and no package: it draws with what the trigger hands in", () => {
    const { files, packages } = walk([BODY])
    expect(packages.map(([spec]) => spec)).toEqual([])
    expect([...files.keys()].map(String).filter((f) => f !== BODY && !f.startsWith("lib/conversation/"))).toEqual([])
  })

  it("the open More menu loads only through its one loader", () => {
    const all = [...walk(pageFiles().flatMap((page) => routeEntries(page)), { dynamic: true }).files.keys()].map(String)
    const spec = "@/components/MessageDesktopHover/messageMoreMenu"
    const importers = all.filter((f) => [...sourceOf(f).matchAll(importRe), ...sourceOf(f).matchAll(dynamicImportRe)].some((m) => m[1] === spec))
    expect(importers).toEqual([LOADER])
  })
})
