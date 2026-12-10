"use client"

// Settings › Permissions › Project roles (jira-14): the workspace's own roles
// for its projects, beside Admin, Member, Commenter and Viewer. Each is a name
// and the member's capabilities it adds to reading; a project's admins give
// one to someone in the project from its members dialog. Only workspace
// admins see this card (it is under /admin) and the server refuses anyone
// else's change (/admin/workRoles); every member reads the roles, a guest
// none. What a role adds is judged as a member's: a project's own rules bind
// it, and it never reaches an admin's powers or a restricted task.
//
// The roles are read by the Projects card beside its policies (roles, below):
// this card is in that card's chunk, so its code and its data arrive
// together, and the admin page carries neither; a change reads them again.

import * as React from "react"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { ResponsiveDialog } from "@/components/ui/responsive-dialog"
import { SavedTick, useSaveStatus } from "@/components/ui/saveStatus"
import { SettingsCard, SettingsCardError, SettingsRowsSkeleton, SettingsSection, sectionActionClass } from "@/components/ui/settingsSection"
import { ToggleChip } from "@/components/ui/toggleChip"
import { useConfirm } from "@/hooks/useConfirm"
import { Plus, Users } from "@/lib/icons"
import { apiErrorMessage } from "@/lib/utils/apiError"
import {
  CAPABILITY_GROUPS,
  MAX_ROLE_NAME,
  TASK_PARTS,
  addsLine,
  capabilityLabel,
  changeWorkRole,
  draftProblem,
  floorOf,
  makeWorkRole,
  removeWorkRole,
  type WorkRolesHttp,
} from "@/lib/work/workRoles"
import type { WorkRole, WorkRolesRead } from "@/lib/work/workRolesRead"

/** The Projects card's read of the roles (useFetch on WORK_ROLES_KEY), passed in so the card never starts it late. */
export interface WorkRolesState {
  data?: { data?: WorkRolesRead }
  isError?: unknown
  mutate: () => Promise<unknown>
}

const FLOOR_WORD = { commenter: "Commenter", viewer: "Viewer" } as const

export default function WorkRolesCard({ roles: read, http }: { roles: WorkRolesState; http: WorkRolesHttp }) {
  const { status, run } = useSaveStatus()
  const confirm = useConfirm()
  const [open, setOpen] = React.useState<{ role?: WorkRole } | null>(null)
  const payload = read.data?.data
  const roles = payload?.roles ?? []
  const most = payload?.most ?? 30
  const reload = () => read.mutate()

  const done = (what: string, back?: () => Promise<unknown>) => {
    setOpen(null)
    void run(reload, back ? { what, undo: async () => { await back(); await reload() } } : undefined)
  }
  // A removal is asked first and has no way back (its holders are at their
  // floors at once), so it ticks nothing: the role leaves the list.
  const remove = (role: WorkRole) =>
    confirm({
      title: `Remove the ${role.name} role?`,
      description: `Everyone who holds it falls back to ${FLOOR_WORD[floorOf(role.adds)]}, in every project.`,
      confirmText: "Remove role",
      destructive: true,
      onConfirm: async () => {
        await removeWorkRole(http, role.id)
        void reload()
      },
    })

  return (
    <SettingsSection
      id="permissions-project-roles"
      title="Project roles"
      description="Roles of your own beside Admin, Member, Commenter and Viewer. Each can see a project and do the things you pick. A project's admins give them out from its members."
    >
      <div className="grid gap-2">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <h3 className="text-sm font-semibold text-foreground">Roles</h3>
            <SavedTick status={status} />
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className={sectionActionClass}
            disabled={!payload || roles.length >= most}
            title={roles.length >= most ? `A workspace keeps ${most} roles of its own. Remove one first.` : undefined}
            onClick={() => setOpen({})}
          >
            <Plus className="h-4 w-4" aria-hidden />
            Make a role
          </Button>
        </div>
        {!payload && !read.isError && (
          <SettingsCard aria-label="Loading the project roles">
            <SettingsRowsSkeleton rows={2} control="button" />
          </SettingsCard>
        )}
        {!payload && !!read.isError && <SettingsCardError what="the project roles" onRetry={() => void reload()} />}
        {payload && roles.length === 0 && (
          <EmptyState
            icon={Users}
            headingLevel={4}
            title="No roles of your own yet"
            description="Make one, such as QA: reads, comments and moves tasks along, and changes nothing else."
          />
        )}
        {roles.length > 0 && (
          <SettingsCard>
            <ul aria-label="Project roles" className="divide-y divide-border">
              {roles.map((r) => (
                <li key={r.id} aria-label={r.name} data-work-role={r.name} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
                  <div className="grid min-w-0 flex-1 gap-1.5">
                    <p className="font-medium text-foreground [overflow-wrap:anywhere]">{r.name}</p>
                    <ul aria-label={`What ${r.name} can do`} className="flex flex-wrap gap-1">
                      {r.adds.map((c) => (
                        <li key={c} className="chip h-[22px] px-2 text-meta text-ink-2">
                          {capabilityLabel(c)}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div className="flex gap-2">
                    <Button type="button" variant="outline" size="sm" className={sectionActionClass} aria-label={`Change ${r.name}`} onClick={() => setOpen({ role: r })}>
                      Change
                    </Button>
                    <Button type="button" variant="destructive" size="sm" className={sectionActionClass} aria-label={`Remove ${r.name}`} onClick={() => remove(r)}>
                      Remove
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          </SettingsCard>
        )}
      </div>
      {open && <RoleDialog http={http} role={open.role} roles={roles} onClose={() => setOpen(null)} onDone={done} />}
    </SettingsSection>
  )
}

/** Making a role, or changing one: its name and what it adds, grouped. */
function RoleDialog({
  http,
  role,
  roles,
  onClose,
  onDone,
}: {
  http: WorkRolesHttp
  role?: WorkRole
  roles: WorkRole[]
  onClose: () => void
  onDone: (what: string, back?: () => Promise<unknown>) => void
}) {
  const [name, setName] = React.useState(role?.name ?? "")
  const [adds, setAdds] = React.useState<string[]>(role?.adds ?? [])
  const [error, setError] = React.useState("")
  const [saving, setSaving] = React.useState(false)
  const formId = React.useId()
  const whole = adds.includes("edit_tasks")
  // Changing any task brings every part with it, so the parts aren't sent apart.
  const sent = whole ? adds.filter((c) => !TASK_PARTS.includes(c as (typeof TASK_PARTS)[number])) : adds
  const toggle = (c: string, on: boolean) => (setAdds((cur) => (on ? [...cur, c] : cur.filter((x) => x !== c))), setError(""))

  const submit = async () => {
    const problem = draftProblem(name, sent, roles, role?.id)
    if (problem) return setError(problem)
    setSaving(true)
    try {
      const saved = role ? await changeWorkRole(http, role.id, name, sent) : await makeWorkRole(http, name, sent)
      onDone(`${saved.name}: ${role ? "changed" : "made"}`, role ? () => changeWorkRole(http, role.id, role.name, role.adds) : () => removeWorkRole(http, saved.id))
    } catch (err) {
      setError(apiErrorMessage(err, role ? "The role didn't change. Try again." : "The role wasn't made. Try again."))
      setSaving(false)
    }
  }

  return (
    <ResponsiveDialog
      title={role ? `Change ${role.name}` : "Make a role"}
      description={role ? "Everyone who holds it, in every project, follows the change at once." : "Holders can see each project they have it in, and do the things you pick."}
      onClose={onClose}
      footer={
        <>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={formId} busy={saving}>
            {role ? "Save the role" : "Make the role"}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        data-work-role-form=""
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <div className="grid gap-1.5">
          <Label htmlFor={`${formId}-name`}>Name</Label>
          <Input
            id={`${formId}-name`}
            value={name}
            maxLength={MAX_ROLE_NAME}
            autoComplete="off"
            placeholder="QA"
            onChange={(e) => (setName(e.target.value), setError(""))}
          />
        </div>
        {CAPABILITY_GROUPS.map((g) => (
          <div key={g.title} className="grid gap-1.5">
            <p id={`${formId}-${g.title}`} className="text-xs font-medium text-ink-2">
              {g.title}
            </p>
            {whole && g.items.some((i) => TASK_PARTS.includes(i.value)) ? (
              <p className="text-meta text-ink-3">Every part comes with Change any task.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5" role="group" aria-labelledby={`${formId}-${g.title}`}>
                {g.items.map((i) => (
                  <ToggleChip key={i.value} tone="neutral" offMark="plus" pressed={adds.includes(i.value)} onPressedChange={(on) => toggle(i.value, on)}>
                    {i.label}
                  </ToggleChip>
                ))}
              </div>
            )}
          </div>
        ))}
        <p className="text-meta text-ink-3" aria-live="polite">
          {sent.length ? `Reads, and: ${addsLine(sent).toLowerCase()}.` : "Reads only, so far."}
        </p>
        {error && (
          <p role="alert" className="text-sm text-danger-ink text-pretty">
            {error}
          </p>
        )}
      </form>
    </ResponsiveDialog>
  )
}
