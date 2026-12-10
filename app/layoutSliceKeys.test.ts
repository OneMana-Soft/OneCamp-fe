import { describe, expect, it } from "vitest"
import { existsSync, readdirSync } from "fs"
import path from "path"

import { dynamicImportRe, importRe, resolve, sourceOf } from "../scripts/fluidity/reach.mjs"

// The /app layout's store-slice chunk keeps one key for both its halves
// (FLUID-LAYOUT, 2 Dec 2026). Turbopack (Next 16, chunking/production.rs) cuts
// a chunk group by module KEY, the set of chunk groups that reach a module.
// The layout's slice chunk is two halves merged: P (chatSlice, channelSlice,
// taskInfoSlice and their helpers, about 47 KB as Turbopack sizes it) and Q
// (groupChatSlice and the comment slices, about 48 KB). Under 50,000 B each
// half merges freely; over it, a half merges only with a partner holding its
// WHOLE key (production.rs:294/297). When P's key holds groups Q's lacks, the
// day P crosses 50,000 (chatSlice was 19 B from its rounding step) P leaves
// alone and the layout is cut again: 27 -> 28 chunks and +1.9 KB gz on all 70
// /app routes, from a change that adds a few bytes to a slice. With one key the
// halves merge whichever of them crosses, so their sizes stop mattering.
//
// The source stands in for the build here, as every first-load guard does
// (scripts/fluidity/reach.mjs, `import type` never followed): a chunk group is
// a segment file of the app folder that Next makes an entry of (page, layout,
// template, loading, error, not-found, global-error, default: the set
// app/firstLoad.test.ts's DRAWN names; a segment's error and not-found are
// client entries of their own, so an error boundary importing three slices'
// creators would split the layout as the AI page did), or a chunk a literal
// import() starts, and a file's key is the groups whose static imports reach
// it. This asserts that the groups reaching all of P are the groups reaching
// all of Q, and names the groups apart when they part. The usual cause is a
// lazy piece (the AI page's action card was one) importing a slice's action
// creators at run time to dispatch: dispatch a typed literal instead (`import
// type` and `satisfies ReturnType<typeof creator>`), with a test that pins the
// literal to the creator.
const P = ["store/slice/chatSlice.ts", "store/slice/channelSlice.ts", "store/slice/taskInfoSlice.ts", "lib/utils/removeEmptyPTags.ts"]
const Q = [
  "store/slice/groupChatSlice.ts",
  "lib/tasks/newComment.ts",
  "store/slice/createTaskCommentSlice.ts",
  "store/slice/channelCommentSlice.ts",
  "store/slice/chatCommentSlice.ts",
  "store/slice/createTaskDailogSlice.ts",
  "store/slice/projectAttachmentSlice.ts",
]
const LAYOUT = "app/app/layout.tsx"

/** Every segment file of the app folder Next makes an entry of (page, layout, error, not-found ...), the build's entry groups. */
function entryFiles(dir = "app"): string[] {
  const out: string[] = []
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) out.push(...entryFiles(p))
    else if (/^(page|layout|template|loading|error|not-found|global-error|default)\.[jt]sx?$/.test(e.name)) out.push(p)
  }
  return out
}

const specsOf = (file: string, re: RegExp) => [...(sourceOf(file) as string).matchAll(re)].map((m) => m[1] as string)

/** The source's import graph from the entries: static edges, and every literal import() target as a group of its own. */
function graph() {
  const roots = new Set(entryFiles())
  const edges = new Map<string, string[]>()
  const queue = [...roots]
  while (queue.length) {
    const file = queue.shift() as string
    if (edges.has(file)) continue
    const next = specsOf(file, importRe).map((s) => resolve(s, file) as string | null).filter((f): f is string => !!f)
    edges.set(file, next)
    queue.push(...next)
    for (const s of specsOf(file, dynamicImportRe)) {
      const lazy = resolve(s, file) as string | null
      if (lazy && !roots.has(lazy)) {
        roots.add(lazy)
        queue.push(lazy)
      }
    }
  }
  return { roots, edges }
}

const { roots, edges } = graph()
const reverse = new Map<string, string[]>()
for (const [from, tos] of edges) for (const to of tos) reverse.set(to, [...(reverse.get(to) ?? []), from])

/** The groups whose static imports reach `file`: its key. */
function keyOf(file: string): Set<string> {
  const seen = new Set([file])
  const queue = [file]
  while (queue.length) {
    for (const from of reverse.get(queue.shift() as string) ?? []) {
      if (seen.has(from)) continue
      seen.add(from)
      queue.push(from)
    }
  }
  return new Set([...seen].filter((f) => roots.has(f)))
}

/** The groups that reach every one of `files`. */
function reachingAll(files: string[]): Set<string> {
  const [first, ...rest] = files.map(keyOf)
  return new Set([...first].filter((g) => rest.every((k) => k.has(g))))
}

describe("the /app layout's store-slice chunk", () => {
  it("names files that are there, all reached by the /app layout", () => {
    for (const f of [...P, ...Q]) {
      expect(existsSync(f), `${f} is gone: name the slice chunk's halves again (logs/fluid-layout/TRACE.md)`).toBe(true)
      expect(keyOf(f).has(LAYOUT), `${f} is no longer in the /app layout`).toBe(true)
    }
  })

  it("keeps one key for both its halves", () => {
    const p = reachingAll(P)
    const q = reachingAll(Q)
    const apart = [...[...p].filter((g) => !q.has(g)).map((g) => `P only: ${g}`), ...[...q].filter((g) => !p.has(g)).map((g) => `Q only: ${g}`)].sort()
    expect(
      apart,
      "The /app layout's slice chunk is two halves, P (chatSlice, channelSlice, taskInfoSlice) and Q (groupChatSlice and the " +
        "comment slices). These groups reach one half and not the other, so the halves have two keys: when P (or Q) " +
        "crosses 50,000 B it may no longer merge with the other, and the layout re-splits on all 70 /app routes " +
        "(27 -> 28 chunks, +1.9 KB gz). Reach the slices through the layout alone (dispatch typed literals, `import type`).",
    ).toEqual([])
  })
})
