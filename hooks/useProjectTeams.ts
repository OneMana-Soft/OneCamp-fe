"use client"
// The teams the signed-in person may start a project in (GET /team/forNewProject),
// by the rule the create checks; read here alone (projectTeamsOneRead.test.ts).
import { useOwnList, type OwnListStatus } from "@/hooks/useOwnList"
import { ProjectsGet } from "@/services/endpoints/projects"
import type { TeamInfoInterface } from "@/types/team"

export type ProjectTeam = Pick<TeamInfoInterface, "team_uuid" | "team_name">
export const NO_PROJECT_TEAM = "There's no team you may make a project in."
export type ProjectTeamsStatus = OwnListStatus

export function useProjectTeams(enabled = true) {
  const { list, status, retry } = useOwnList<ProjectTeam>(ProjectsGet.TeamsForNewProject, enabled)
  return { teams: list, status, retry }
}
