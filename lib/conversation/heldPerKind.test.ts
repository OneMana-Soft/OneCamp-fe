import { readdirSync, readFileSync, statSync } from "node:fs"
import { join, relative } from "node:path"
import { beforeAll, describe, expect, it, vi } from "vitest"

// slack-23 W1, MAIN 18:5x: each kind's held state (lib/conversation/held) is
// its own module, so a page loads only its own kind's: a DM's page carries no
// channel's or group's. Two halves: the kinds' modules are imported by their
// own kind's page and by nothing every page loads, and the readers of any
// kind (store/conversations, the adapters) find a kind's held state once its
// module has loaded, and say so by name when it hasn't.

const ROOT = join(__dirname, "..", "..")
const TREES = ["app", "components", "hooks", "lib", "store", "services", "context"]
const KIND_MODULE = /["']@\/lib\/conversation\/(channel|dm|group)Held["']/g

function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) {
      if (name !== "node_modules" && name !== "testing") sources(path, out)
    } else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(relative(ROOT, path))
  }
  return out
}

describe("each kind's held state loads with its own kind's page only", () => {
  it("is imported by its kind's page and by no other app file", () => {
    const importers: Record<string, string[]> = {}
    for (const file of TREES.flatMap((t) => sources(join(ROOT, t)))) {
      for (const m of readFileSync(join(ROOT, file), "utf8").matchAll(KIND_MODULE)) (importers[m[1]] ??= []).push(file)
    }
    expect(importers).toEqual({
      channel: ["components/conversation/ChannelConversation.tsx"],
      dm: ["components/conversation/DmConversation.tsx"],
      group: ["components/conversation/GroupConversation.tsx"],
    })
  })
})

describe("a kind's held state as the readers of any kind find it", () => {
  // One fresh module graph (the test setup loads every kind into its own), its
  // kinds then loaded one at a time, as a page loads its own.
  let held: typeof import("@/lib/conversation/held")
  let conv: typeof import("@/store/conversations")
  let adapters: typeof import("@/lib/conversation/adapters")
  let store: (typeof import("@/store/store"))["default"]
  const GROUP = { kind: "group", id: "g-1" } as const
  beforeAll(async () => {
    vi.resetModules()
    held = await import("@/lib/conversation/held")
    conv = await import("@/store/conversations")
    adapters = await import("@/lib/conversation/adapters")
    store = (await import("@/store/store")).default
  }, 120_000) // the store's whole graph, fresh: slow on a loaded machine

  it("says by name that a kind whose module hasn't loaded isn't, never answering it as empty", () => {
    expect(() => held.heldOfKind("group")).toThrow("the group kind's held state isn't loaded (lib/conversation/groupHeld)")
    expect(() => conv.heldRows(store.getState(), GROUP)).toThrow("the group kind's held state isn't loaded")
    expect(() => adapters.groupAdapter.held).toThrow("the group kind's held state isn't loaded")
  })

  it("is the kind's own object once its module loads, the same for store/conversations and the adapter, and only that kind's", async () => {
    const { groupHeld } = await import("@/lib/conversation/groupHeld")
    expect(held.heldOfKind("group")).toBe(groupHeld)
    expect(adapters.groupAdapter.held).toBe(groupHeld)
    expect(() => held.heldOfKind("channel")).toThrow("the channel kind's held state isn't loaded (lib/conversation/channelHeld)")
    const rows = [{ chat_uuid: "c-1" }]
    vi.spyOn(groupHeld, "rows").mockReturnValue(rows as never)
    expect(conv.heldRows(store.getState(), GROUP)).toBe(rows)
  })
})
