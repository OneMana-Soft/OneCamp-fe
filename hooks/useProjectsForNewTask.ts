"use client"

// The projects the signed-in person may add tasks to (GET /project/forNewTask,
// by Work Access): the ones they admin, and the ones they're a member of unless
// "Who can change tasks" is admins; never as a viewer or a commenter, never an
// archived project. The server decides, and decides the create by the same
// rule; this only shows its list, each project with its people (no outsiders).
// New task picks a project from it, and so do a board's notes or a mind map's
// branch made into tasks, a doc's action items and Extract tasks: its one read
// (projectsForNewTaskOneRead.test.ts). They read the projects one admins, so a
// member had nowhere to put a task (UX-PROJECTS-H2).

import { useOwnList, type OwnListStatus } from "@/hooks/useOwnList"
import { ProjectsNewTask } from "@/services/endpoints/projects.forNewTask"
import type { ProjectInfoInterface } from "@/types/project"

/** Why the list is empty, and whom to ask: the same words wherever it's read. */
export const NO_PROJECT_FOR_TASKS = "No project you can add tasks to yet. Ask a project's admin to add you."

/** Reads nothing until enabled. */
export function useProjectsForNewTask(enabled = true): { projects?: ProjectInfoInterface[]; status: OwnListStatus; retry: () => void } {
  const { list, status, retry } = useOwnList<ProjectInfoInterface>(ProjectsNewTask.ForNewTask, enabled)
  return { projects: list, status, retry }
}
