import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

import { sourceFiles } from "@/lib/testing/sourceFiles"

// The teams someone may start a project in (GET /team/forNewProject, by the
// workspace's "Who can make projects") are read in one place, useProjectTeams,
// by New project and by a table template's "also make a project" (V-1270).
// Two copies of the read drifted: New project read the teams one admins.

describe("the teams for a new project are read once", () => {
  const files = sourceFiles(["app", "components", "hooks", "lib", "services", "store"], /\.(t|j)sx?$/)
  const naming = (text: string | RegExp) =>
    files.filter((file) => { const src = readFileSync(file, "utf8"); return typeof text === "string" ? src.includes(text) : text.test(src) })

  // As a string the code reads; a comment may name the path.
  it("names the endpoint in the projects area's endpoints alone", () => {
    expect(naming(/["'`]\/team\/forNewProject/)).toEqual(["services/endpoints/projects.ts"])
  })

  it("reads it in useProjectTeams alone, which New project and the templates use", () => {
    expect(naming("ProjectsGet.TeamsForNewProject")).toEqual(["hooks/useProjectTeams.ts"])
    const users = naming("useProjectTeams(").filter((file) => file !== "hooks/useProjectTeams.ts").sort()
    expect(users).toEqual(["app/app/templates/page.tsx", "components/dialog/createProjectDialog.tsx"])
  })
})
