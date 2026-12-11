"use client"

import { avatarSeed } from "@/lib/utils/getAvatarColor"
import { isComposingKey } from "@/lib/keys/ime"
import * as React from "react"
import { addressOrHandleOf, displayNameOf } from "@/lib/personName"
import { Button } from "@/components/ui/button"
import { IdentityMark } from "@/components/ui/graphics/IdentityMark"
import { Tile, type TileProps } from "@/components/ui/graphics/Tile"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Building2, Check, ChevronDown, Clock, Globe, Link, Lock, ShieldCheck, Users, X, type LucideIcon } from "@/lib/icons"
import { useUserAvatar } from "@/hooks/useUserAvatar"
import { cn } from "@/lib/utils/helpers/cn"
import { shortDate } from "@/lib/utils/date/shortDate"
import { ACCESS_LEVEL_LABEL } from "@/lib/docAccess"
import { saidHere } from "@/lib/http/saidHere"
import type { AccessLevel } from "@/types/docAccess"
import type { UserProfileDataInterface } from "@/types/user"
import { MenuCheck } from "@/components/ui/menuCheck"
import { lazyPart } from "@/lib/lazy/lazyPart"
import { ShareInviteUnavailable } from "@/components/dialog/shareInviteUnavailable"
import type { ShareInviteRowProps } from "@/components/dialog/shareInviteRow"

/**
 * What a doc's and a board's share dialogs have in common (content.md D18):
 * the token invite, a person with access, the access cards and Copy link. One
 * copy of each, so the two dialogs read alike. Only Invite is ever primary.
 */

export interface ShareRole {
  value: string
  /** The role as the menu says it: "Can edit". */
  label: string
  /** What it lets someone do, under its name in the menu. */
  hint?: string
  /** A role a team can't be given (Full access): left out of the menu once a team is picked. */
  peopleOnly?: boolean
}

/** The 12/510 ink-2 heading over a group, in sentence case, never a capitals eyebrow. */
export function ShareHeading({ children }: { children: React.ReactNode }) {
  return <h3 className="text-meta font-medium text-ink-2">{children}</h3>
}

/**
 * One person with access: a 44 px row with a 28 px avatar, the name at
 * 14/510 and the email at 12 ink-3, and the role as a ghost menu. Remove is in
 * that menu ("Remove access"), not a hover X. The owner's role is plain text.
 * A role change flashes the row (cell-commit).
 */
export function ShareUserRow({
  user,
  role,
  roles,
  onRoleChange,
  onRemove,
  removeLabel = "Remove access",
  canEdit,
}: {
  user: UserProfileDataInterface
  role: string
  roles: ShareRole[]
  onRoleChange?: (role: string) => void
  onRemove?: () => void
  /** What the menu's remove says: one who keeps their access otherwise says what they lose. */
  removeLabel?: string
  canEdit: boolean
}) {
  const { src } = useUserAvatar(user.user_profile_object_key)
  const name = displayNameOf(user) || "Someone"
  const secondLine = addressOrHandleOf(user)
  const [flash, setFlash] = React.useState(0)
  const label = role === "owner" ? "Owner" : roles.find((r) => r.value === role)?.label ?? role
  return (
    <div
      key={flash}
      className={cn("flex min-h-11 items-center gap-3 rounded-lg py-1", flash > 0 && "content-cell-commit")}
      data-share-row=""
    >
      <IdentityMark variant="avatar" size={28} id={avatarSeed(user)} label={name} src={src} />
      <div className="min-w-0 flex-1">
        <span className="block truncate text-ui font-medium text-ink">{name}</span>
        {secondLine && <span className="block truncate text-meta text-ink-3">{secondLine}</span>}
      </div>
      {role === "owner" || !canEdit ? (
        <span className="shrink-0 pr-2 text-ui-sm text-ink-3" data-share-role="">
          {label}
        </span>
      ) : (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm" className="h-7 shrink-0 gap-1 px-2 text-ui-sm font-medium text-ink-2" data-share-role="" aria-label={`${name}: ${label}`}>
              {label}
              <ChevronDown className="size-3.5" aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-40">
            {roles.map((r) => (
              <DropdownMenuItem
                key={r.value}
                aria-current={r.value === role ? "true" : undefined}
                onSelect={() => {
                  if (r.value === role) return
                  setFlash((n) => n + 1)
                  onRoleChange?.(r.value)
                }}
                className="justify-between gap-4"
              >
                {r.label}
                <MenuCheck checked={r.value === role} />
              </DropdownMenuItem>
            ))}
            {onRemove ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={onRemove} className="text-danger-ink focus:text-danger-ink">
                  {removeLabel}
                </DropdownMenuItem>
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  )
}

/** The people a dialog lists, the owner once: an owner also listed as an editor showed twice. */
export function withoutOwner<T extends { user_uuid: string }>(list: T[] | undefined, ownerId?: string): T[] {
  return (list ?? []).filter((u) => u.user_uuid !== ownerId)
}

export type GeneralAccess = "restricted" | "public" | "public_comment"

/** A neutral tile on an access card: the hover ground, since the card is sunken and the tile's tint would match it. */
export function AccessTile({ className, ...rest }: Omit<TileProps, "hue">) {
  return <Tile hue="ink" {...rest} className={cn("bg-hover", className)} />
}

/** General access: a lock or a building; a new choice pops in. */
export function GeneralAccessMark({ value }: { value: GeneralAccess }) {
  return value === "restricted" ? (
    <AccessTile key="lock" data-access-tile="restricted" className="content-pop-in">
      <Lock aria-hidden="true" />
    </AccessTile>
  ) : (
    <AccessTile key="ws" data-access-tile="workspace" className="content-pop-in">
      <Building2 aria-hidden="true" />
    </AccessTile>
  )
}

/** The anyone-with-the-link tile: the globe, neutral. */
export function LinkAccessTile() {
  return (
    <AccessTile data-access-tile="link">
      <Globe aria-hidden="true" />
    </AccessTile>
  )
}

/**
 * What general access means, in true words: a doc or board that is not
 * restricted is open to everyone in the workspace, signed in. "Anyone on the
 * internet with the link" is what a guest link is for, not this setting.
 */
export function generalAccessLine(value: GeneralAccess, noun: "doc" | "board"): string {
  if (value === "restricted") return `Only the people above can open this ${noun}.`
  if (value === "public_comment") return `Everyone in the workspace can find it, read it and comment.`
  return `Everyone in the workspace can find it and read it.`
}

export const GENERAL_ACCESS_LABEL: Record<GeneralAccess, string> = {
  restricted: "Only people added",
  public: "Everyone in the workspace",
  public_comment: "Everyone in the workspace can comment",
}

/**
 * An access card (D18): the sunken ground, r12, 12 px in, a 32 px tile, the
 * label at 14/510 (a menu with a chevron when there is a choice) and what the
 * current choice means at 13 ink-2. `aside` sits on the right (a switch);
 * children expand below (D19's link options).
 */
export function AccessCard({
  tile,
  label,
  description,
  options,
  value,
  onChange,
  disabled,
  aside,
  children,
  ...rest
}: {
  tile: React.ReactNode
  label: string
  description: React.ReactNode
  options?: { value: string; label: string; description: string }[]
  value?: string
  onChange?: (value: string) => void
  disabled?: boolean
  aside?: React.ReactNode
  children?: React.ReactNode
} & Omit<React.HTMLAttributes<HTMLDivElement>, "onChange">) {
  return (
    <div className="rounded-xl bg-sunken p-3" data-access-card="" {...rest}>
      <div className="flex items-center gap-3">
        {tile}
        <div className="min-w-0 flex-1">
          {options && onChange && !disabled ? (
            <DropdownMenu>
              <DropdownMenuTrigger data-touch-target="" className="inline-flex max-w-full items-start gap-1 rounded-sm text-left text-ui font-medium text-ink outline-none focus-visible:ring-2 focus-visible:ring-brand">
                <span className="line-clamp-2 text-pretty">{label}</span>
                <ChevronDown className="mt-[3px] size-3.5 shrink-0 text-ink-3" aria-hidden="true" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-72">
                {options.map((o) => (
                  <DropdownMenuItem key={o.value} onSelect={() => o.value !== value && onChange(o.value)} aria-current={o.value === value ? "true" : undefined} className="items-start gap-2 py-2">
                    <MenuCheck checked={o.value === value} className="mt-0.5" />
                    <span className="flex min-w-0 flex-col">
                      <span className="text-ui-sm font-medium text-ink">{o.label}</span>
                      <span className="text-ui-sm text-ink-3">{o.description}</span>
                    </span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <span className="line-clamp-2 text-pretty text-ui font-medium text-ink">{label}</span>
          )}
          <span className="mt-0.5 block text-ui-sm text-ink-2">{description}</span>
        </div>
        {aside}
      </div>
      {children}
    </div>
  )
}

/**
 * Copy link: a secondary sm button with the link icon; it says "Copied" with
 * a moss check for 1.5 s, the icon swapping on the spring. A secret that must
 * not read as a page to share passes its own icon (a key).
 */
export function CopyLinkButton({
  href,
  label = "Copy link",
  className,
  icon: Icon = Link,
}: {
  href?: string
  label?: string
  className?: string
  icon?: LucideIcon
}) {
  const [copied, setCopied] = React.useState(false)
  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      className={cn("gap-1.5", className)}
      onClick={() => {
        void navigator.clipboard?.writeText(href ?? window.location.href)
        setCopied(true)
        setTimeout(() => setCopied(false), 1500)
      }}
    >
      {copied ? (
        <Check key="ok" className="content-pop-in size-3.5 text-[var(--camp-moss-ink)]" aria-hidden="true" />
      ) : (
        <Icon key="link" className="size-3.5" aria-hidden="true" />
      )}
      {copied ? "Copied" : label}
    </Button>
  )
}

/**
 * The dialog's shell (D18 on the v3 dialog: r16, e4, 20 px in): the title
 * "Share “…”" at 17/24, the description, the body, then a hairline and the
 * footer with Copy link (secondary) and Done (ghost), straight in the dialog
 * after its body. On a phone the dialog component makes it a sheet, and the
 * footer, marked as the sheet's, is its foot: the one rule for every phone
 * sheet's footer stands Done off it (app/overlay.css 8b), never a foot of its own.
 */
export function ShareFooter({ onDone, href, link = true }: { onDone: () => void; href?: string; /** false where there is no link to copy (a calendar). */ link?: boolean }) {
  return (
    <div data-sheet-footer="" className={cn("sticky bottom-0 flex items-center border-t border-line bg-sheet px-5 py-3", link ? "justify-between" : "justify-end")}>
      {link ? <CopyLinkButton href={href} /> : null}
      <Button variant="ghost" size="sm" onClick={onDone}>
        Done
      </Button>
    </div>
  )
}

// ─── A doc's sharing on A5's levels (B6) ─────────────────────────────────────

/** A level someone can be given: none is taking access away. */
export type GrantLevel = Exclude<AccessLevel, "none">

/** What each level lets someone do, under its name in a level menu. */
export const LEVEL_HINT: Record<GrantLevel, string> = {
  full: "Edit, share and lock it",
  edit: "Change it, and invite others",
  comment: "Read it and comment",
  view: "Read it",
}

/** When a grant ends, in days from now; 0 is for good. */
export const UNTIL_CHOICES: { label: string; days: number }[] = [
  { label: "For good", days: 0 },
  { label: "1 day", days: 1 },
  { label: "7 days", days: 7 },
  { label: "30 days", days: 30 },
  { label: "90 days", days: 90 },
]

/** RFC 3339 for days from now, or null for good. */
export const untilIn = (days: number, now = Date.now()): string | null => (days > 0 ? new Date(now + days * 86_400_000).toISOString() : null)

/** "Until 20 Oct" under a person's name. */
export function UntilNote({ until }: { until?: string | null }) {
  if (!until) return null
  return (
    <span className="inline-flex items-center gap-1 text-meta text-ink-3" data-share-until="">
      <Clock aria-hidden="true" className="size-3" />
      Until {shortDate(new Date(until))}
    </span>
  )
}

/**
 * The level menu of someone with access (D18 on A5's levels): the levels
 * with what each lets them do, when their access ends, and Remove access.
 * Plain text for whoever can't change it.
 */
export function LevelMenu<L extends GrantLevel>({
  value,
  levels,
  who,
  onChange,
  onUntil,
  onRemove,
  canEdit,
}: {
  value: L
  levels: L[]
  /** Whose level it is, for the button's name. */
  who: string
  onChange?: (level: L) => void
  onUntil?: (until: string | null) => void
  onRemove?: () => void
  canEdit: boolean
}) {
  const label = ACCESS_LEVEL_LABEL[value]
  if (!canEdit)
    return (
      <span className="shrink-0 pr-2 text-ui-sm text-ink-3" data-share-role="">
        {label}
      </span>
    )
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="h-7 shrink-0 gap-1 px-2 text-ui-sm font-medium text-ink-2" data-share-role="" aria-label={`${who}: ${label}`}>
          {label}
          <ChevronDown className="size-3.5" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        {levels.map((l) => (
          <DropdownMenuItem key={l} onSelect={() => l !== value && onChange?.(l)} aria-current={l === value ? "true" : undefined} className="items-start gap-2 py-2" data-level={l}>
            <MenuCheck checked={l === value} className="mt-0.5" />
            <span className="flex min-w-0 flex-col">
              <span className="text-ui-sm font-medium text-ink">{ACCESS_LEVEL_LABEL[l]}</span>
              <span className="text-meta text-ink-3">{LEVEL_HINT[l]}</span>
            </span>
          </DropdownMenuItem>
        ))}
        {onUntil ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuSub>
              <DropdownMenuSubTrigger className="gap-2">
                <Clock className="size-3.5 text-ink-3" aria-hidden="true" />
                Access ends
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                {UNTIL_CHOICES.map((c) => (
                  <DropdownMenuItem key={c.label} onSelect={() => onUntil(untilIn(c.days))}>
                    {c.days ? `In ${c.label}` : c.label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          </>
        ) : null}
        {onRemove ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={onRemove} className="text-danger-ink focus:text-danger-ink">
              Remove access
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** A team with access: its tile, its name and how many are in it, and its level. */
export function ShareTeamRow({ name, members, until, children }: { name: string; members: number; until?: string | null; children: React.ReactNode }) {
  return (
    <div className="flex min-h-11 items-center gap-3 rounded-lg py-1" data-share-team="">
      <span className="inline-flex shrink-0">
        <Tile hue="dusk" size="md">
          <Users aria-hidden="true" />
        </Tile>
      </span>
      <div className="min-w-0 flex-1">
        <span className="block truncate text-ui font-medium text-ink">{name}</span>
        <span className="flex items-center gap-2 text-meta text-ink-3">
          {members === 1 ? "1 person" : `${members} people`}
          <UntilNote until={until} />
        </span>
      </div>
      {children}
    </div>
  )
}

/** Someone or a team picked in the invite input. */
export type InvitePick = { kind: "user"; id: string; name: string; user: UserProfileDataInterface } | { kind: "team"; id: string; name: string; members?: number }

/** The people among the picks, for a dialog that shares with people alone. */
export const usersOf = (picked: InvitePick[]): UserProfileDataInterface[] => picked.flatMap((p) => (p.kind === "user" ? [p.user] : []))

/** A doc's levels as the invite input's roles: each with what it lets someone do; a team is at most an editor. */
export const levelRoles = (levels: GrantLevel[]): ShareRole[] =>
  levels.map((l) => ({ value: l, label: ACCESS_LEVEL_LABEL[l], hint: LEVEL_HINT[l], peopleOnly: l === "full" }))

/**
 * The Invite row (V-1461) is a part of its own (V-1515): the nine share dialogs
 * are each a chunk, and what the row needs (the capability check, the
 * invitation call, the address test, the invitation's words) shipped in all
 * nine. Its code comes once a search in the workspace finds no one for text
 * that could be an address. While it comes, the box says what it said before
 * the row was there: nothing is offered and no one is told to ask an admin.
 * When it can't come, the box says so, with a way to try again (it tries again
 * by itself once the browser is back online: lib/lazy/lazyPart). The chunk's
 * failure raises no toast (lib/lazy/lazyPiece's codeOrSaid only warns), so the
 * box's words are the one saying, and they are no read's error state: they
 * take back no toast of a read that failed beside them
 * (components/dialog/shareInviteUnavailable).
 */
/** Text the Invite row may offer: in a workspace's dialog, with an "@" (the row itself decides with isEmailAddress). */
const mayBeAddress = (from: "workspace" | "project", text: string) => from === "workspace" && text.includes("@")
const InviteRow = lazyPart<ShareInviteRowProps>(() => import("@/components/dialog/shareInviteRow").then((m) => m.ShareInviteRow), {
  placeholder: ({ shown, frame }) => (shown ? frame() : null),
  failed: ({ shown, text, frame, retry }) =>
    shown
      ? frame(
          text.includes("@") ? <ShareInviteUnavailable retry={retry} /> : undefined,
        )
      : null,
})

/**
 * The invite input (D18), the one every share dialog uses: one token input,
 * 32 px on the raised ground, for people (the dialog's search) and, where the
 * dialog offers them, teams. Picks become 22 px chips; the role is a ghost
 * menu inside the input on the right (with when access ends, where the dialog
 * sets it). Invite (primary sm) appears once someone is picked; until then the
 * slot shows the ⏎ key. Whoever has access says so and can't be picked.
 * A search that finds no one says so (V-1461), and for text that could be an
 * address, in a workspace's dialog, draws the Invite row (shareInviteRow.tsx, a
 * lazy part): the workspace's own invitation for whoever may invite people, the
 * ask-an-admin line for everyone else. The row owns what it offers and sends;
 * the input reads one thing from it, the invite option's send, for Enter and
 * the combobox's aria.
 */
export function ShareTokenInvite({
  search,
  roles,
  defaultRole,
  existing,
  onInvite,
  teams,
  until: ends = false,
  placeholder,
  from = "workspace",
}: {
  search: (q: string) => Promise<UserProfileDataInterface[]>
  /** The roles this person may give, strongest first. */
  roles: ShareRole[]
  defaultRole: string
  /** Who (and which teams) already have access. */
  existing: Set<string>
  onInvite: (picked: InvitePick[], role: string, until: string | null) => Promise<void>
  /** The teams the inviter is in, offered beside people (a doc's). */
  teams?: { team_uuid: string; team_name: string; team_member_count?: number }[]
  /** Whether the role menu also sets when access ends (a doc's). */
  until?: boolean
  placeholder?: string
  /** Whose people the search finds: the workspace's, or a project's (a task's), which offers no workspace invite. */
  from?: "workspace" | "project"
}) {
  const [query, setQuery] = React.useState("")
  const [found, setFound] = React.useState<{ q: string; people: UserProfileDataInterface[]; failed?: boolean } | null>(null)
  const [picked, setPicked] = React.useState<InvitePick[]>([])
  const [role, setRole] = React.useState(defaultRole)
  const [until, setUntil] = React.useState<string | null>(null)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState("")
  const [active, setActive] = React.useState(0)
  const [sendInvite, setSendInvite] = React.useState<(() => void) | null>(null)
  const [rowKept, keepRow] = React.useState(false)
  const inputRef = React.useRef<HTMLInputElement>(null)
  const listId = React.useId()
  const onOffer = React.useCallback((send: (() => void) | null) => setSendInvite(() => send), [])
  const clearQuery = React.useCallback(() => setQuery(""), [])

  React.useEffect(() => {
    const q = query.trim()
    if (q.length < 2) {
      setFound(null)
      return
    }
    let live = true
    const t = setTimeout(async () => {
      try {
        const res = await search(q)
        if (!live) return
        const people = Array.isArray(res) ? res : []
        // No one has it: the Invite row's code starts coming as the answer is drawn.
        if (!people.length && mayBeAddress(from, q)) void InviteRow.warm()
        setFound({ q, people })
      } catch {
        // A search that failed found no one, and says nothing about it.
        if (live) setFound({ q, people: [], failed: true })
      }
    }, 250)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [query, search, from])
  React.useEffect(() => setActive(0), [query])

  const q = query.trim()
  const lower = q.toLowerCase()
  const options: InvitePick[] = [
    ...(lower && teams ? teams.filter((t) => t.team_name.toLowerCase().includes(lower)).slice(0, 4) : []).map((t) => ({ kind: "team" as const, id: t.team_uuid, name: t.team_name, members: t.team_member_count })),
    ...(found?.people ?? []).map((u) => ({ kind: "user" as const, id: u.user_uuid, name: displayNameOf(u) || "Someone", user: u })),
  ].filter((o) => !picked.some((p) => p.id === o.id))
  const none = !!found && found.q === q && !found.failed && found.people.length === 0 && options.length === 0
  // Once drawn, the row stays drawn (hidden while the box is), so an invitation on its way, or made, is still said.
  if (none && mayBeAddress(from, q) && !rowKept) keepRow(true)
  const offer = sendInvite !== null
  const hasTeam = picked.some((p) => p.kind === "team")
  const allowed = hasTeam ? roles.filter((r) => !r.peopleOnly) : roles
  const shownRole = allowed.some((r) => r.value === role) ? role : (allowed[0]?.value ?? role)
  const roleLabel = roles.find((r) => r.value === shownRole)?.label ?? shownRole
  const ownsTeams = teams !== undefined

  const pick = (o: InvitePick) => {
    if (existing.has(o.id)) return
    setPicked((p) => [...p, o])
    setQuery("")
    setFound(null)
    setError("")
    inputRef.current?.focus()
  }
  const invite = async () => {
    if (!picked.length || busy) return
    setBusy(true)
    setError("")
    try {
      await onInvite(picked, shownRole, until)
      setPicked([])
      setUntil(null)
    } catch (e) {
      // A refusal in the server's words (an editor's invite past their own level, say).
      setError(saidHere(e, "Couldn't invite them. Try again."))
    } finally {
      setBusy(false)
    }
  }
  const noneBox = (row?: React.ReactNode) => (
    <div className="content-float absolute inset-x-0 top-full z-10 mt-1 rounded-xl bg-raised p-1 shadow-e3" data-share-invite-none="">
      <p className="px-2 py-1.5 text-ui-sm text-ink-2">{from === "project" ? "No one in the project matches" : "No one in your workspace matches"}</p>
      {row}
    </div>
  )

  return (
    <div className="relative" data-share-invite-row="">
      <div className="flex items-start gap-2">
        <div
          className="@container flex min-h-8 min-w-0 flex-1 flex-wrap items-center gap-1 rounded-lg bg-raised py-1 pl-1.5 pr-1 shadow-e1 focus-within:focus-halo"
          data-share-field-row=""
          onClick={() => inputRef.current?.focus()}
        >
          {picked.map((p) => (
            <span key={p.id} className="content-pop-in inline-flex h-[22px] max-w-full items-center gap-1 rounded-md bg-sunken pl-0.5 pr-1 text-ui-sm text-ink" data-share-chip={p.kind}>
              {p.kind === "user" ? <IdentityMark variant="avatar" size={18} id={avatarSeed(p.user)} label={p.name} /> : <Users aria-hidden="true" className="ml-0.5 size-3.5 text-[var(--camp-dusk-ink)]" />}
              <span className="truncate">{p.name}</span>
              <button
                type="button"
                aria-label={`Remove ${p.name}`}
                onClick={(e) => {
                  e.stopPropagation()
                  setPicked((all) => all.filter((x) => x.id !== p.id))
                }}
                className="inline-flex size-4 items-center justify-center rounded-xs text-ink-3 hover:bg-hover hover:text-ink"
              >
                <X className="size-3" />
              </button>
            </span>
          ))}
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              // An input method's Enter picks its word (a name in Japanese, say), never a person or a team.
              if (isComposingKey(e.nativeEvent)) return
              if (e.key === "ArrowDown" && options.length) {
                e.preventDefault()
                setActive((i) => (i + 1) % options.length)
              } else if (e.key === "ArrowUp" && options.length) {
                e.preventDefault()
                setActive((i) => (i - 1 + options.length) % options.length)
              } else if (e.key === "Enter") {
                e.preventDefault()
                if (options[active]) pick(options[active])
                else if (sendInvite) sendInvite()
                else void invite()
              } else if (e.key === "Backspace" && !query && picked.length) {
                setPicked((p) => p.slice(0, -1))
              }
            }}
            placeholder={picked.length ? "" : (placeholder ?? (ownsTeams ? "Add people or teams" : "Add people by name or email"))}
            aria-label={ownsTeams ? "Add people or teams" : "Add people"}
            role="combobox"
            aria-expanded={options.length > 0 || offer}
            aria-controls={listId}
            aria-activedescendant={options[active] ? `${listId}-${options[active].id}` : offer ? `${listId}-invite` : undefined}
            className="h-6 min-w-24 flex-1 bg-transparent px-1 text-ui text-ink outline-none placeholder:text-ink-3 @max-[26.25rem]:basis-full max-sm:text-base pointer-coarse:h-11"
          />
          {roles.length > 1 || ends ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  className="ml-auto h-6 shrink-0 gap-1 px-1.5 text-ui-sm font-medium text-ink-2 @max-[26.25rem]:ml-0"
                  aria-label={`Role: ${roleLabel}${until ? `, until ${shortDate(new Date(until))}` : ""}`}
                  data-share-invite-level=""
                >
                  {roleLabel}
                  {until ? <Clock className="size-3 text-ink-3" aria-hidden="true" /> : null}
                  <ChevronDown className="size-3.5" aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className={roles.some((r) => r.hint) ? "w-64" : undefined}>
                {allowed.map((r) => (
                  <DropdownMenuItem
                    key={r.value}
                    onSelect={() => setRole(r.value)}
                    aria-current={r.value === shownRole ? "true" : undefined}
                    className={r.hint ? "items-start gap-2 py-2" : "justify-between gap-4"}
                    data-level={r.value}
                  >
                    {r.hint ? (
                      <>
                        <MenuCheck checked={r.value === shownRole} className="mt-0.5" />
                        <span className="flex min-w-0 flex-col">
                          <span className="text-ui-sm font-medium text-ink">{r.label}</span>
                          <span className="text-meta text-ink-3">{r.hint}</span>
                        </span>
                      </>
                    ) : (
                      <>
                        {r.label}
                        <MenuCheck checked={r.value === shownRole} />
                      </>
                    )}
                  </DropdownMenuItem>
                ))}
                {ends ? (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuSub>
                      <DropdownMenuSubTrigger className="gap-2">
                        <Clock className="size-3.5 text-ink-3" aria-hidden="true" />
                        {until ? `Until ${shortDate(new Date(until))}` : "Access ends"}
                      </DropdownMenuSubTrigger>
                      <DropdownMenuSubContent>
                        {UNTIL_CHOICES.map((c) => (
                          <DropdownMenuItem key={c.label} onSelect={() => setUntil(untilIn(c.days))}>
                            {c.days ? `In ${c.label}` : c.label}
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuSubContent>
                    </DropdownMenuSub>
                  </>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </div>
        {picked.length > 0 ? (
          <Button size="sm" onClick={() => void invite()} busy={busy} className="shrink-0" data-share-invite="">
            Invite
          </Button>
        ) : (
          <kbd className="kbd mt-2 shrink-0 max-sm:hidden" aria-hidden="true">
            ⏎
          </kbd>
        )}
      </div>
      {options.length > 0 ? (
        <ul id={listId} role="listbox" aria-label={ownsTeams ? "People and teams" : "People"} className="content-float absolute inset-x-0 top-full z-10 mt-1 max-h-56 overflow-y-auto rounded-xl bg-raised p-1 shadow-e3">
          {options.map((o, i) => {
            const has = existing.has(o.id)
            return (
              <li
                key={o.id}
                id={`${listId}-${o.id}`}
                role="option"
                aria-selected={i === active}
                aria-disabled={has}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(o)}
                onMouseEnter={() => setActive(i)}
                className={cn("flex h-10 cursor-pointer items-center gap-2.5 rounded-lg px-2 pointer-coarse:h-11", i === active && "bg-hover", has && "cursor-default")}
              >
                {o.kind === "user" ? (
                  <IdentityMark variant="avatar" size={24} id={avatarSeed(o.user)} label={o.name} />
                ) : (
                  <Tile hue="dusk" size="sm">
                    <Users aria-hidden="true" />
                  </Tile>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-ui-sm font-medium text-ink">{o.name}</span>
                  {o.kind === "team" ? (
                    <span className="block truncate text-meta text-ink-3">Team{o.members !== undefined ? ` · ${o.members === 1 ? "1 person" : `${o.members} people`}` : ""}</span>
                  ) : o.user.user_email_id ? (
                    <span className="block truncate text-meta text-ink-3">{o.user.user_email_id}</span>
                  ) : null}
                </span>
                {has ? <span className="shrink-0 text-meta text-ink-3">Already has access</span> : null}
              </li>
            )
          })}
        </ul>
      ) : none && !rowKept ? (
        noneBox()
      ) : null}
      {rowKept ? <InviteRow.Part shown={none} text={q} listId={listId} frame={noneBox} onOffer={onOffer} onLinkCard={clearQuery} CopyLink={CopyLinkButton} /> : null}
      {error ? (
        <p role="alert" className="mt-1.5 text-meta text-danger-ink">
          {error}
        </p>
      ) : null}
    </div>
  )
}

/** The dialog's foot line: every change to who can open a doc is recorded (A6's audit). */
export function ShareRecordedNote() {
  return (
    <span className="inline-flex items-center gap-1.5 text-meta text-ink-3" data-share-recorded="">
      <ShieldCheck aria-hidden="true" className="size-3.5" />
      Sharing changes are recorded.
    </span>
  )
}
