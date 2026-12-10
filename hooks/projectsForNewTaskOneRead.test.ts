import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

import { sourceFiles } from "@/lib/testing/sourceFiles"

// The projects someone may add tasks to (GET /project/forNewTask, by Work
// Access) are read in one place, useProjectsForNewTask, by every surface that
// makes tasks in a project the person picks (UX-PROJECTS-H2). Each read the
// projects one admins, so a member had nowhere to put a task.

describe("the projects for new tasks are read once", () => {
  const files = sourceFiles(["app", "components", "hooks", "lib", "services", "store"], /\.(t|j)sx?$/)
  const naming = (text: string | RegExp) =>
    files.filter((file) => { const src = readFileSync(file, "utf8"); return typeof text === "string" ? src.includes(text) : text.test(src) })

  // As a string the code reads; a comment may name the path.
  it("names the endpoint in the projects area's new-task slice alone", () => {
    expect(naming(/["'`]\/project\/forNewTask/)).toEqual(["services/endpoints/projects.forNewTask.ts"])
  })

  it("reads it in useProjectsForNewTask alone, which every surface that makes tasks in a picked project uses", () => {
    expect(naming("ProjectsNewTask.ForNewTask")).toEqual(["hooks/useProjectsForNewTask.ts"])
    const users = naming("useProjectsForNewTask(").filter((file) => file !== "hooks/useProjectsForNewTask.ts").sort()
    expect(users).toEqual(["components/ai/DocAiTasks.tsx", "components/ai/ExtractTasksDialog.tsx", "components/board/boardTools.tsx", "components/minimal-tiptap/extensions/connected/ProjectPickerDialog.tsx", "components/task/taskCreateForm.tsx"])
  })

  it("leaves the projects one admins to what only an admin may do (workflows)", () => {
    // As a string the code reads: only the admin endpoints file, so no surface fetches it by the raw path.
    expect(naming(/["'`]\/project\/projectListByAdminUID/)).toEqual(["services/endpoints/admin.ts"])
    const users = naming("AdminGet.projectListByAdminUID").sort()
    expect(users).toEqual(["components/admin/WorkflowEditDialog.tsx", "components/admin/WorkflowsCard.tsx"])
  })
})
