import { describe, expect, it } from "vitest"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

// One task's Delete is offered to who may delete that task, by one rule
// (lib/work/canDelete, canDeleteTask), wherever the menu is. The phone's task
// menu (drawers/taskDrawer) offered it to everyone while the desktop panel
// asked canDeleteTask: a viewer or guest saw Delete in red, and the task left
// their list before the server refused (UX review 7 Dec, A21). A file that
// deletes one task (deleteTasks([task]), hooks/useDeleteTasks) asks the rule.
const root = process.cwd()
const sources = ["components", "app", "lib", "hooks"].flatMap((dir) =>
  readdirSync(join(root, dir), { recursive: true, encoding: "utf8" })
    .filter((f) => /\.tsx?$/.test(f) && !f.includes(".test."))
    .map((f) => join(dir, f)),
)

describe("one task's Delete", () => {
  it("is offered by canDeleteTask in every file that deletes one task", () => {
    const deleting = sources.filter((f) => /\bdeleteTasks\(\[/.test(readFileSync(join(root, f), "utf8")))
    expect(deleting.length, "the files that delete one task: the panel and the phone's menu at least").toBeGreaterThanOrEqual(2)
    expect(deleting.filter((f) => !/\bcanDeleteTask\(/.test(readFileSync(join(root, f), "utf8")))).toEqual([])
  })
})

// A selection's Delete is the same rule's, task by task (MAIN, 8 Dec): the
// bulk bar (components/task/BulkTaskBar) offered Delete for, and deleted,
// every task the reader could change, so a member who changes the tasks
// assigned to them deleted others'. Every file that deletes tasks through
// hooks/useDeleteTasks, one or a selection, asks canDeleteTask.
describe("a selection's Delete", () => {
  const deleting = sources.filter((f) => /\buseDeleteTasks\(/.test(readFileSync(join(root, f), "utf8")) && !/function useDeleteTasks\b/.test(readFileSync(join(root, f), "utf8")))

  it("is offered by canDeleteTask in every file that deletes tasks", () => {
    expect(deleting, "the panel, the phone's menu and the bulk bar at least").toEqual(expect.arrayContaining(["components/task/BulkTaskBar.tsx"]))
    expect(deleting.filter((f) => !/\bcanDeleteTask\(/.test(readFileSync(join(root, f), "utf8")))).toEqual([])
  })

  // A file that asks the rule somewhere could still delete the whole
  // selection: the palette's Delete did, and the per-file check above passed
  // (CODE-REVIEWER-889, mutant W7). So each call of the delete hook is read:
  // what it deletes is one task (that file asks the rule, above), or a list
  // filtered by the rule, by canDeleteTask itself or a callback that is only
  // it, inline or through names bound to such a list.
  it("deletes, at each call, one task or a list filtered by canDeleteTask", () => {
    const calls: string[] = []
    const wrong: string[] = []
    for (const f of deleting) {
      const src = readFileSync(join(root, f), "utf8")
      const hooks = [...src.matchAll(/\bconst (\w+) = useDeleteTasks\(/g)].map((m) => m[1])
      if (!hooks.length) wrong.push(`${f}: useDeleteTasks() not bound to a name this guard can follow`)
      const rules = ["canDeleteTask", ...[...src.matchAll(/\bconst (\w+) = (?:React\.)?(?:useCallback\()?\([^()]*\)\s*=>\s*canDeleteTask\(/g)].map((m) => m[1])]
      const ruled = new RegExp(`^[\\w.?]+\\.filter\\((?:${rules.join("|")})\\)$`)
      const lists = new Set<string>()
      for (const m of src.matchAll(/\bconst (\w+) = (?:(?:React\.)?useMemo\(\(\) => )?([\w.?]+\.filter\(\w+\))/g)) if (ruled.test(m[2])) lists.add(m[1])
      for (const m of src.matchAll(/\bconst (\w+) = (\w+)\s*$/gm)) if (lists.has(m[2])) lists.add(m[1])
      for (const hook of hooks) {
        for (const m of src.matchAll(new RegExp(`\\b${hook}\\(`, "g"))) {
          let depth = 1
          let i = m.index! + m[0].length
          const start = i
          for (; i < src.length && depth > 0; i++) depth += src[i] === "(" ? 1 : src[i] === ")" ? -1 : 0
          const arg = src.slice(start, i - 1).trim()
          calls.push(`${f}: ${hook}(${arg})`)
          if (!/^\[\s*\w+\s*\]$/.test(arg) && !ruled.test(arg) && !lists.has(arg)) wrong.push(`${f}: ${hook}(${arg})`)
        }
      }
    }
    expect(calls.length, `the calls read: ${calls.join("; ")}`).toBeGreaterThanOrEqual(4)
    expect(wrong).toEqual([])
  })
})
