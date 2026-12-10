/**
 * Action-item extraction — wraps /ai/extract-tasks(/create).
 *
 * extract: the assistant reads a conversation (channel/dm/group) or pasted
 * text and proposes candidate tasks (owner/due/priority). create: the user
 * batch-approves and the chosen tasks are created in a target project AS them
 * (project-admin enforced server-side). Read-then-approve: nothing is created
 * until the user confirms.
 */

import axiosInstance from "@/lib/axiosInstance"
import { browserTZ } from "@/lib/utils/timeZone"
import { ProjectsPost } from "@/services/endpoints/projects"

export type ExtractSourceType = "channel" | "dm" | "group" | "meeting" | "text" | "board"

/** What opens the approve list (UnifiedUIManager's extractTasks): its source, and for a board's themes their words. */
export interface ExtractTasksOpen {
  sourceType: ExtractSourceType
  sourceId?: string
  /** The words to draft from, when the opener has them already (a board's themes, as they may leave its tab): drafted as it opens. */
  text?: string
  /** Group the drafts by person and set each one's owner and date before making them (a board's themes). */
  owners?: boolean
}

export interface ProposedTask {
  title: string
  description?: string
  assignee_name?: string
  assignee_uuid?: string
  due?: string // RFC3339
  priority?: string // low | medium | high
}

interface ExtractTasksResult {
  enabled: boolean
  tasks: ProposedTask[]
  note?: string
  // How many recent messages / transcript lines the assistant scanned to
  // produce this proposal. Powers a transparent "scanned N recent messages"
  // caption. 0 (or absent) for pasted-text sources.
  scanned_count?: number
}

interface ExtractTasksInput {
  source_type: ExtractSourceType
  source_id?: string
  text?: string
}

// quiet: for a suggestion nobody asked for, a failure shows nothing. Asked in
// the reader's zone (?tz=), so "tomorrow" in the text is their tomorrow (V-1688).
// browserTZ comes from timeZone.ts, which every page already loads: readerZone
// would join this lazy chunk and re-cut the task panel's chunks (V-1688 cut).
export async function extractTasks(input: ExtractTasksInput, opts?: { quiet?: boolean }): Promise<ExtractTasksResult> {
  const res = await axiosInstance.post(ProjectsPost.AIExtractTasks, input, { ...(opts?.quiet ? { suppressErrorToast: true } : {}), params: { tz: browserTZ() } })
  return res.data?.data ?? { enabled: false, tasks: [] }
}

interface CreateTasksResult {
  created: number
  failed: number
}

export async function createTasksFromExtraction(
  projectUUID: string,
  tasks: ProposedTask[],
  opts?: { quiet?: boolean },
): Promise<CreateTasksResult> {
  const res = await axiosInstance.post(
    ProjectsPost.AIExtractTasksCreate,
    { project_uuid: projectUUID, tasks },
    opts?.quiet ? ({ suppressErrorToast: true } as never) : undefined,
  )
  return res.data?.data ?? { created: 0, failed: 0 }
}
