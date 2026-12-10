/**
 * The workspace's own project roles (jira-14), as the app words them: what
 * each capability adds to reading, in the groups the admins' editor shows,
 * and the admins' changes. The server decides everything (backend
 * business/WorkAccess customRoles.go): each capability a role adds is judged
 * as a member's, so a project's own rules bind it, and it never reaches past
 * a member, an admin's powers or a restricted task. The row that carries it
 * holds its floor, Commenter when it comments, else Viewer.
 *
 * Lazy code only (the admin card and the members dialog's picker): the
 * requests take the app's http client from their caller. Giving someone a
 * role in a project (setMemberRole) lives here too, off the shell's
 * services/workAccessService, as only the members dialog gives one.
 */
import type { AxiosInstance } from "axios"
import { OWN_ERRORS } from "@/lib/http/ownErrors"
import type { Role } from "@/lib/work/types"
import type { WorkRole } from "@/lib/work/workRolesRead"

/** What a role may add, as the server spells it (customRoles.go Capabilities). */
export type Capability =
  | "comment"
  | "create_tasks"
  | "edit_tasks"
  | "set_status"
  | "set_dates"
  | "set_assignee"
  | "set_fields"
  | "set_plan"
  | "set_content"
  | "delete_tasks"
  | "log_time"
  | "post_updates"
  | "add_files"

/** The capabilities in the editor's groups, each with its words; the server's order within the role is its own. */
export const CAPABILITY_GROUPS: { title: string; items: { value: Capability; label: string }[] }[] = [
  { title: "Talk", items: [{ value: "comment", label: "Comment" }] },
  {
    title: "Tasks",
    items: [
      { value: "create_tasks", label: "Add tasks" },
      { value: "edit_tasks", label: "Change any task" },
      { value: "delete_tasks", label: "Delete their own" },
    ],
  },
  {
    title: "Parts of a task",
    items: [
      { value: "set_status", label: "Status" },
      { value: "set_dates", label: "Dates" },
      { value: "set_assignee", label: "Assignee" },
      { value: "set_fields", label: "Field values" },
      { value: "set_plan", label: "Priority and planning" },
      { value: "set_content", label: "Name and description" },
    ],
  },
  {
    title: "Project",
    items: [
      { value: "log_time", label: "Log time" },
      { value: "post_updates", label: "Post updates" },
      { value: "add_files", label: "Add files" },
    ],
  },
]

/** The parts of a task that "Change any task" adds with it (customRoles.go partOfEditing). */
export const TASK_PARTS: readonly Capability[] = ["set_status", "set_dates", "set_assignee", "set_fields", "set_plan", "set_content"]

const LABEL = new Map(CAPABILITY_GROUPS.flatMap((g) => g.items.map((i) => [i.value as string, i.label])))

/** What a role adds, in words and in the editor's order: "Comment, Status, Log time". Pure. */
export function addsLine(adds: readonly string[]): string {
  const words = CAPABILITY_GROUPS.flatMap((g) => g.items)
    .filter((i) => adds.includes(i.value))
    .map((i, n) => (n ? i.label.toLowerCase() : i.label))
  return words.length ? words.join(", ") : "Reads only"
}

/** A capability's words, or the name itself for one this app doesn't know. Pure. */
export const capabilityLabel = (c: string) => LABEL.get(c) ?? c

/** The built-in role a holder's row keeps (customRoles.go FloorOf): Commenter when it comments, else Viewer. Pure. */
export function floorOf(adds: readonly string[]): "commenter" | "viewer" {
  return adds.includes("comment") ? "commenter" : "viewer"
}

/** A role's name, as the server keeps it: trimmed, its runs of spaces one. Pure. */
export const cleanName = (name: string) => name.split(/\s+/).filter(Boolean).join(" ")

/** The longest name the server keeps (business/WorkRole MaxName). */
export const MAX_ROLE_NAME = 40

const BUILT_IN = new Set(["admin", "member", "commenter", "viewer"])

/**
 * Why a draft can't be saved yet, in words, or "": the server's own checks,
 * said before asking (it still decides). id is the role being changed. Pure.
 */
export function draftProblem(name: string, adds: readonly string[], roles: readonly WorkRole[], id?: string): string {
  const n = cleanName(name)
  if (!n) return "Give the role a name."
  if (BUILT_IN.has(n.toLowerCase())) return `${n} is a built-in role. Pick another name.`
  if (roles.some((r) => r.id !== id && r.name.toLowerCase() === n.toLowerCase())) return "Another role has that name."
  if (!adds.length) return "Pick at least one thing it can do. A role that only reads is a Viewer."
  return ""
}

export type WorkRolesHttp = Pick<AxiosInstance, "post" | "put">

/** POST /admin/workRoles: a workspace admin makes a role. */
export async function makeWorkRole(http: WorkRolesHttp, name: string, adds: string[]): Promise<WorkRole> {
  const res = await http.post<{ data: WorkRole }>("/admin/workRoles", { name: cleanName(name), adds }, OWN_ERRORS)
  return res.data.data
}

/** PUT /admin/workRoles/{id}: its name and what it adds; holders' rows take its new floor. */
export async function changeWorkRole(http: WorkRolesHttp, id: string, name: string, adds: string[]): Promise<WorkRole> {
  const res = await http.put<{ data: WorkRole }>(`/admin/workRoles/${encodeURIComponent(id)}`, { name: cleanName(name), adds }, OWN_ERRORS)
  return res.data.data
}

/** POST /admin/workRoles/{id}/delete: its holders keep its floor, Viewer or Commenter, never more. */
export async function removeWorkRole(http: WorkRolesHttp, id: string): Promise<void> {
  await http.post(`/admin/workRoles/${encodeURIComponent(id)}/delete`, undefined, OWN_ERRORS)
}

/** A built-in role, or one of the workspace's own as "custom:<id>". */
export type RoleChoice = Role | `custom:${string}`

/** Gives someone in the project a role: a built-in one, or one of the workspace's own (its floor is then their row's). */
export async function setMemberRole(http: Pick<WorkRolesHttp, "post">, projectId: string, userId: string, role: RoleChoice): Promise<void> {
  await http.post(`/project/${projectId}/members/${userId}/role`, { role }, OWN_ERRORS)
}
