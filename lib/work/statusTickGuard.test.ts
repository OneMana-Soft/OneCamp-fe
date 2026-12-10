import { describe, expect, it } from "vitest"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

// A status write is never dropped because another write is out. The project's
// list and My tasks returned early on the one `post.isSubmitting`, so a second
// tick while the first saved was dropped after its done animation had played
// (UX review 7 Dec, A6). They tick through hooks/useStatusTick, in turn per task.
const root = process.cwd()
const sources = ["components", "app", "lib", "hooks"].flatMap((dir) =>
  readdirSync(join(root, dir), { recursive: true, encoding: "utf8" })
    .filter((f) => /\.tsx?$/.test(f) && !f.includes(".test."))
    .map((f) => join(dir, f)),
)

describe("a task's status write", () => {
  it("is never skipped because another write is out", () => {
    const writing = sources.filter((f) => readFileSync(join(root, f), "utf8").includes("PostEndpointUrl.UpdateTaskStatus"))
    expect(writing.length).toBeGreaterThanOrEqual(3)
    const dropping = writing.filter((f) => /\bisSubmitting\)?\s*\)?\s*return\b/.test(readFileSync(join(root, f), "utf8")))
    expect(dropping).toEqual([])
  })

  it("is made through useStatusTick in both lists that tick", () => {
    for (const f of ["components/project/projectTaskList.tsx", "components/myTask/myTaskList.tsx"]) expect(readFileSync(join(root, f), "utf8"), f).toMatch(/\buseStatusTick\(/)
  })
})
