"use client"

/**
 * A draft's owner and date in the extract dialog's approve list, set before Make tasks (a board's themes,
 * claude-boards-02). Its own chunk: the dialog loads it by import() only when its caller sets `owners`, so channel,
 * chat, the recording and the palette never fetch the owner and date editors (lib/ai/extractTasksChunkGuard.test.ts).
 * An owner is one of the chosen project's people (its members, as the task page's assignee picker lists them).
 */
import { TaskAssigneePicker } from "@/components/task/taskAssigneePicker"
import { DateProperty } from "@/components/task/taskDateField"
import { displayNameOf } from "@/lib/personName"
import type { ProposedTask } from "@/services/taskExtractService"
import type { UserProfileDataInterface } from "@/types/user"

function dueDate(due?: string): Date | undefined {
  const d = due ? new Date(due) : undefined
  return d && !isNaN(d.getTime()) ? d : undefined
}

export interface DraftOwnerAndDateProps {
  task: ProposedTask
  /** The chosen project's people, once read. */
  members?: UserProfileDataInterface[]
  onChange: (change: Partial<ProposedTask>) => void
}

/**
 * Under a finger each picker is a finger's height (44 px), its name centred on it, as the list's other rows are: the
 * task panel's 32 px rows, 2 px apart, were under the target. A mouse keeps the panel's rows. The rows are 44 px with
 * the owner still a name (no project yet), so nothing moves when it turns into a picker; the dialog's placeholder for
 * this chunk is the two rows' height.
 */
const TOUCH_ROWS = "pointer-coarse:[&>div]:min-h-11 pointer-coarse:[&>div]:items-center pointer-coarse:[&_button]:h-11"

export function DraftOwnerAndDate({ task: t, members, onChange }: DraftOwnerAndDateProps) {
  const owner: UserProfileDataInterface | undefined =
    members?.find((m) => m.user_uuid === t.assignee_uuid) ?? (t.assignee_uuid ? { user_uuid: t.assignee_uuid, user_name: t.assignee_name ?? "", user_profile_object_key: "" } : undefined)
  const unseeing = !!members && !!t.assignee_uuid && !members.some((m) => m.user_uuid === t.assignee_uuid)
  return (
    <div className={TOUCH_ROWS}>
      <TaskAssigneePicker
        isAdmin={!!members}
        label="Owner"
        members={members ?? []}
        assignee={owner}
        onChange={(p) => onChange({ assignee_uuid: p?.user_uuid, assignee_name: p ? displayNameOf(p) : undefined })}
      />
      <DateProperty
        isAdmin
        label="Due"
        value={dueDate(t.due)}
        onSelect={(d) => onChange({ due: d ? d.toISOString() : undefined })}
        onClear={() => onChange({ due: undefined })}
      />
      {unseeing ? (
        <p role="alert" className="text-2xs text-danger-ink">
          {t.assignee_name || "This person"} can&apos;t see this project, so this one won&apos;t be made. Pick someone who can.
        </p>
      ) : t.assignee_name && !t.assignee_uuid ? (
        <p className="text-2xs text-muted-foreground">&ldquo;{t.assignee_name}&rdquo; isn&apos;t anyone here yet. Pick who it is.</p>
      ) : null}
    </div>
  )
}
