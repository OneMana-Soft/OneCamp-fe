/**
 * The workspace's own project roles as every member reads them (jira-14): the
 * read's shape and its SWR key. Lazy code only (the admin card, the members
 * dialog's picker and a status rule's "Roles"), so it imports nothing: the
 * shell loads services/workAccessService on every route, and these stay off
 * a page's first load.
 */

/**
 * A role of the workspace's own: a name and the member's capabilities it adds
 * to reading. Every member reads them; only the workspace's admins make,
 * change and remove them (lib/work/workRoles).
 */
export interface WorkRole {
  id: string
  name: string
  /** Capability names, in the app's order (lib/work/workRoles CAPABILITY_GROUPS). */
  adds: string[]
  updated_by?: string
  updated_at?: string
}

/** GET /workRoles: the roles, every capability's name, and how many a workspace keeps. A guest is refused. */
export interface WorkRolesRead {
  roles: WorkRole[]
  capabilities: string[]
  most: number
}

/** The workspace's roles, as SWR keys them: read when a picker or a rule asks, never on a page's first load. */
export const WORK_ROLES_KEY = "/workRoles"
