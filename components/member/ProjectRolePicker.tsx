"use client"

// Someone's role in a project (Work Access, A1): Admin, Member, Commenter or
// Viewer, or one of the workspace's own roles (jira-14), chosen from their
// row in the members dialog by the project's admins and its team's admins.
// Anyone else sees the role as a word: a workspace role by its name. The
// project's creator stays one of its admins. The workspace's roles are read
// when the menu first opens, never with the dialog.

import { useState } from "react"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { useFetch } from "@/hooks/useFetch"
import { OWN_ERRORS } from "@/lib/http/ownErrors"
import { ChevronDown } from "@/lib/icons"
import { cn } from "@/lib/utils/helpers/cn"
import { displayNameOf } from "@/lib/personName"
import type { ProjectMember, Role } from "@/lib/work/types"
import { addsLine, floorOf } from "@/lib/work/workRoles"
import { WORK_ROLES_KEY, type WorkRole, type WorkRolesRead } from "@/lib/work/workRolesRead"
import type { UserProfileDataInterface } from "@/types/user"

export const ROLES: Role[] = ["admin", "member", "commenter", "viewer"]

/** A role's name as the app writes it. */
const ROLE_LABEL: Record<Role, string> = {
  admin: "Admin",
  member: "Member",
  commenter: "Commenter",
  viewer: "Viewer",
}

/** What each role does, in a line, for the picker. */
const ROLE_DETAIL: Record<Role, string> = {
  admin: "Runs the project: its settings and its people.",
  member: "Makes tasks and works on them.",
  commenter: "Reads and comments.",
  viewer: "Reads only.",
}

/** Someone's role as a member list carries it, or as its admin flag says. Pure. */
export function roleOf(member: Pick<UserProfileDataInterface, "user_project_role" | "user_is_admin">): Role {
  return member.user_project_role || (member.user_is_admin ? "admin" : "member")
}

export function ProjectRolePicker({
  member,
  canChange,
  isCreator = false,
  busy = false,
  onChoose,
}: {
  member: ProjectMember
  /** The reader manages the project's people. */
  canChange: boolean
  /** The project's creator, who stays one of its admins. */
  isCreator?: boolean
  busy?: boolean
  /** A built-in role, or one of the workspace's own (custom). */
  onChoose: (role: Role, custom?: WorkRole) => void
}) {
  const role = roleOf(member)
  const custom = member.user_project_custom_role
  const word = custom?.name || ROLE_LABEL[role]
  const name = displayNameOf(member) || "This person"
  if (!canChange || isCreator) {
    return (
      <span
        data-project-role={role}
        data-custom-role={custom?.id}
        title={isCreator && canChange ? "The project's creator stays one of its admins." : custom ? "One of the workspace's own roles." : ROLE_DETAIL[role]}
        className="inline-flex h-6 items-center rounded-full bg-press px-2 text-meta font-medium text-ink-2"
      >
        {word}
      </span>
    )
  }
  return <RoleMenu name={name} role={role} customId={custom?.id} word={word} busy={busy} onChoose={onChoose} />
}

/** The menu, for someone who manages the project's people: the four, then the workspace's roles once it has opened. */
function RoleMenu({ name, role, customId, word, busy, onChoose }: {
  name: string
  role: Role
  customId?: string
  word: string
  busy: boolean
  onChoose: (role: Role, custom?: WorkRole) => void
}) {
  const [opened, setOpened] = useState(false)
  const read = useFetch<{ data?: WorkRolesRead }>(opened ? WORK_ROLES_KEY : "", undefined, { revalidateOnFocus: false }, OWN_ERRORS)
  const roles = read.data?.data?.roles ?? []
  const value = customId ? `custom:${customId}` : role
  const choose = (v: string) => {
    if (v === value) return
    if (!v.startsWith("custom:")) return onChoose(v as Role)
    const picked = roles.find((r) => `custom:${r.id}` === v)
    if (picked) onChoose(floorOf(picked.adds), picked)
  }
  return (
    <DropdownMenu modal={false} onOpenChange={(o) => o && setOpened(true)}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          data-project-role={role}
          data-custom-role={customId}
          disabled={busy}
          aria-label={`${name}'s role: ${word}`}
          className={cn("h-8 gap-1 px-2 text-ui-sm font-medium text-ink-2 hover:text-ink pointer-coarse:h-11", busy && "opacity-60")}
        >
          <span className="max-w-[10rem] truncate">{word}</span>
          <ChevronDown className="size-3.5 text-ink-3" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-[min(28rem,var(--radix-dropdown-menu-content-available-height))] w-64 overflow-y-auto">
        <DropdownMenuLabel className="text-meta text-ink-3">What {name} can do here</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={value} onValueChange={choose}>
          {ROLES.map((r) => (
            <DropdownMenuRadioItem key={r} value={r} className="items-start py-1.5 pointer-coarse:min-h-11">
              <span className="flex flex-col">
                <span>{ROLE_LABEL[r]}</span>
                <span className="text-meta text-ink-3">{ROLE_DETAIL[r]}</span>
              </span>
            </DropdownMenuRadioItem>
          ))}
          {roles.length > 0 && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="text-meta text-ink-3">The workspace&apos;s roles</DropdownMenuLabel>
              {roles.map((r) => (
                <DropdownMenuRadioItem key={r.id} value={`custom:${r.id}`} className="items-start py-1.5 pointer-coarse:min-h-11">
                  <span className="flex min-w-0 flex-col">
                    <span className="[overflow-wrap:anywhere]">{r.name}</span>
                    <span className="text-meta text-ink-3">Reads, and: {addsLine(r.adds).toLowerCase()}</span>
                  </span>
                </DropdownMenuRadioItem>
              ))}
            </>
          )}
        </DropdownMenuRadioGroup>
        {opened && !read.data && (
          <DropdownMenuItem disabled className="text-meta text-ink-3" data-work-roles-state={read.isError ? "failed" : "loading"}>
            {read.isError ? "Couldn't load the workspace's roles." : "Loading the workspace's roles…"}
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
