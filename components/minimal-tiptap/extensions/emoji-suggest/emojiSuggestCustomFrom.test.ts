import { beforeAll, describe, expect, it, vi } from "vitest"
import "@/components/docEditor/registry"
import { extensionsFor, loadBlocks } from "@/components/docEditor/registry/factory"
import { ALL_EDITIONS, bareContext } from "@/components/docEditor/registry/manifest"
import type { Get } from "@/lib/emoji/customEmoji"

// The `:` suggestions read the workspace's own emoji (chat B25b) with the
// API's get the editor's host hands in (BlockContext customFrom, set by
// use-minimal-tiptap): the emoji extension never imports the API itself.
const KINDS = ["doc", "task", "guest"] as const
// The doc editor's blocks load lazily (tables, code): fetched once for every test here.
beforeAll(() => Promise.all(KINDS.map((kind) => loadBlocks(kind, ALL_EDITIONS))), 30_000)

const emojiOf = (customFrom?: Get) =>
  extensionsFor({ ...bareContext("chat"), customFrom }).find((e) => e.name === "emojiSuggest") as { options: { customFrom?: Get } } | undefined

describe("the emoji suggestions' custom emoji", () => {
  it("are read with the get the editor's host hands in, in every editor", () => {
    const get = vi.fn() as unknown as Get
    expect(emojiOf(get)?.options.customFrom).toBe(get)
    for (const kind of KINDS) {
      const ext = extensionsFor({ ...bareContext(kind), customFrom: get }).find((e) => e.name === "emojiSuggest") as { options: { customFrom?: Get } }
      expect(ext.options.customFrom).toBe(get)
    }
  })

  it("are not asked for when no host hands a get in", () => {
    expect(emojiOf()?.options.customFrom).toBeUndefined()
  })
})
