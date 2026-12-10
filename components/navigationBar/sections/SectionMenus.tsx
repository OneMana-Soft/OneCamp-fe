"use client"

import { memo, useCallback, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from "react"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { useSheetMode } from "@/components/ui/overlayMode"
import { watchMore } from "@/components/ui/moreMarks"
import { MoreHorizontal } from "@/lib/icons"
import { ix } from "@/lib/ui/interactive"
import { useLongPress } from "@/hooks/useLongPress"
import { useConfirm } from "@/hooks/useConfirm"
import { useSectionKit, type SectionKit } from "@/components/navigationBar/sections/sectionKit"
import { layoutSections, RULE_TITLES, type RowAbout, type RowSignal, type SidebarLayout } from "@/lib/nav/chatSections"
import type { RowExtra, SectionExtras, SidebarSection } from "@/components/navigationBar/desktop/desktopSideNavigationBar"
import type { ChatSection } from "@/types/chatSection"
import type { DesktopChildrenNavType } from "@/types/nav"
import type { ChannelInfoInterface } from "@/types/channel"
import type { UserDMInterface, UserProfileDataInterface } from "@/types/user"
import {
  createSection,
  deleteSection,
  dropConversation,
  foldFromSidebar,
  moveConversation,
  onlyShowHere,
  renameSection,
  stepSection,
  toggleRule,
  type Target,
} from "@/components/navigationBar/sections/sectionActions"

/**
 * The sidebar sections' one lazy chunk (slack-02 B1): the layout (the person's
 * sections in order, the rule sections derived from the rows), the "..."
 * buttons and their menus, the drag and drop, the fold, the sheets, and every
 * change, through the kit (./sectionKit), which each reads from the store
 * itself. The always-loaded part (./sectionsCore) asks for it when the
 * sidebar mounts and holds the sidebar's loading rows for a person with
 * sections until it is in; the sidebar takes what it adds to a section as
 * SectionExtras.
 *
 * It takes no module the sidebar's first load brings that lazy chunks didn't
 * share already (lib/lazy/lazyStaticGuard): what it needs of the sidebar (the
 * section it draws, a row's signal) comes in as arguments.
 */

/** The rules a person turns on and off (Starred is always there). */
const OPTIONAL_RULES = ["unread", "external", "agents"] as const

type Conv = { kind: "channel" | "dm"; id: string }

/** The conversation a row's key names (RowAbout's conv: "channel:<uuid>" or "dm:<grouping id>"), as the server's move takes it; null if it names none. */
const convOf = (key: string): Conv | null => {
  const at = key.indexOf(":")
  const kind = key.slice(0, at)
  return (kind === "channel" || kind === "dm") && at < key.length - 1 ? { kind, id: key.slice(at + 1) } : null
}

/** What a dragged sidebar row carries: its conversation's key. */
const CONV_DRAG = "application/x-onecamp-conversation"

type Zone = NonNullable<SectionExtras["zone"]>

// What each channel's and DM's sidebar row is about, by the id its link ends in, as last laid out: a row's "..." and a dragged row's link name its conversation.
let aboutAt = new Map<string, RowAbout>()

/** The id a sidebar row's link (its path, or an href) ends in: a channel's uuid, a group DM's grouping id, a DM's other person. */
const linkId = (path: string) => path.slice(path.lastIndexOf("/") + 1)

/** A row's RowAbout, by its link. */
const aboutOf = (r: DesktopChildrenNavType) => aboutAt.get(linkId(r.path))

/** The sidebar's lists a row's RowAbout comes from (its Redux userSidebar). */
type SidebarLists = { userChannels?: (ChannelInfoInterface | null)[]; userChats?: (UserDMInterface | null)[] }

/** The sidebar's own helpers aboutRows needs (lib/utils' isExternalUser and getOtherUserId), handed in: a static import would re-cut the first load's chunks. */
type IsExternal = (u: UserProfileDataInterface) => boolean
type OtherUserId = (groupingId: string, self: string) => string

/**
 * Each channel's and DM's row, by the id its link ends in, as the sidebar
 * builds them (desktopNavigationBar's channelRow and DM rows), with what the
 * row is about: the rows themselves carry neither, so the first load doesn't.
 */
function aboutRows({ userChannels, userChats }: SidebarLists, self: string, isExternal: IsExternal, otherUserId: OtherUserId) {
  const at = new Map<string, RowAbout>()
  for (const c of userChannels ?? []) if (c) at.set(c.ch_uuid, { conv: `channel:${c.ch_uuid}`, external: !!c.has_external })
  for (const d of userChats ?? []) {
    if (!d) continue
    const id = d.dm_grouping_id, others = d.dm_participants.filter((t) => t && t.user_uuid != self)
    at.set(others.length > 1 ? id : otherUserId(id, self), { conv: `dm:${id}`, external: others.some((o) => isExternal(o)) })
  }
  return at
}

// One zone, one fold, one set of extras per place, made once: a memo section keeps its props.
const zones = new Map<string, Zone>()
const folds = new Map<string, (open: boolean) => void>()
const extrasOf = new Map<string, SectionExtras>()
const once = <T,>(cache: Map<string, T>, key: string, make: () => T): T => {
  let v = cache.get(key)
  if (v === undefined) cache.set(key, (v = make()))
  return v
}

/** A section a row is dragged out of: the row carries its conversation (dragstart comes up from the row's link). */
const dragOut: Zone = {
  onDragStart: (e) => {
    const conv = aboutAt.get(linkId((e.target as Element).closest?.("a[href]")?.getAttribute("href") ?? ""))?.conv
    if (conv) e.dataTransfer.setData(CONV_DRAG, conv)
  },
}

/**
 * A section a dragged conversation is filed into when dropped on it: a custom
 * section's uuid, "starred", or "" (back to Channels or Direct messages).
 * While one is over it, it carries data-drop (app/globals.css).
 */
const dropZone = (to: Target): Zone =>
  once(zones, to, () => ({
    ...dragOut,
    onDragOver: (e) => {
      if (!e.dataTransfer.types.includes(CONV_DRAG)) return
      e.preventDefault()
      e.currentTarget.dataset.drop = "true"
    },
    onDragLeave: (e) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node)) delete e.currentTarget.dataset.drop
    },
    onDrop: (e) => {
      delete e.currentTarget.dataset.drop
      const conv = convOf(e.dataTransfer.getData(CONV_DRAG))
      if (!conv) return
      e.preventDefault()
      void dropConversation(to, conv)
    },
  }))

/** A custom section's fold, saved on its node. */
const foldOf = (uuid: string) => once(folds, uuid, () => (open: boolean) => void foldFromSidebar(uuid, !open))

type Trigger = ReactElement<{ onClick?: () => void }>

/** A button that draws its menu on the first press; the menu then holds the button as its trigger, open. */
function Armed({ button, menu }: { button: Trigger; menu: (trigger: Trigger) => ReactElement }) {
  const [armed, setArmed] = useState(false)
  return armed ? menu(button) : <button.type {...button.props} onClick={() => setArmed(true)} />
}

/** A conversation row's "..." (left of its split button, if any): Move to section. */
const rowMore: RowExtra = (ch, second) => {
  const conv = aboutOf(ch)?.conv
  return conv ? (
    <Armed
      button={
        <button type="button" aria-label={`More for ${ch.title}`} title="Move to section" {...ix("icon")} className="shell-split-btn" data-second={second ? "" : undefined}>
          <MoreHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      }
      menu={(trigger) => <RowSectionMenu conv={conv} title={ch.title} trigger={trigger} />}
    />
  ) : null
}

/** A section heading's "...": its own options (section, else a list's: Channels, Direct messages), a new section, the rule sections. */
const headingMore = (title: string, section?: ChatSection) => (
  <Armed
    button={
      <button type="button" aria-label={`${title} options`} {...ix("icon")} className="shell-icon-btn shell-sect-plus" data-size="24">
        <MoreHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    }
    menu={(trigger) => <SectionHeaderMenu section={section} title={title} trigger={trigger} />}
  />
)

/**
 * A list's extras while the sidebar isn't laid out by sections, and Channels'
 * and Direct messages' when it is (drops: the drop back to them): each row's
 * "...", and the heading's, but Starred's (it has none while it has no node, which nothing makes yet).
 */
export const listExtras = (title: string, drops: boolean): SectionExtras =>
  once(extrasOf, `${title} ${drops}`, () => ({ heading: title === "Starred" ? undefined : headingMore(title), row: rowMore, zone: drops ? dropZone("") : undefined }))

// A section's extras, made again only when the section changed (a new node from the store).
const sectionExtras = new WeakMap<ChatSection, SectionExtras>()
const extrasFor = (s: ChatSection, title: string) => {
  let x = sectionExtras.get(s)
  if (!x) {
    const starred = s.chat_section_rule === "starred"
    x = {
      // Starred has no "..." while it has no node of its own, and nothing in the web makes one yet: it is
      // the stars alone, first, its fold the sidebar's cookie. A node of rule "starred" (the API can keep
      // one) would bring its "...".
      heading: !starred || s.chat_section_uuid ? headingMore(title, s) : undefined,
      row: rowMore,
      // A rule section's rows drag out of it; nothing is filed into one.
      zone: starred ? dropZone("starred") : s.chat_section_rule ? dragOut : dropZone(s.chat_section_uuid),
    }
    sectionExtras.set(s, x)
  }
  return x
}

// The rows each section was last laid out with, by its key (its uuid;
// "starred", "channels", "dms"). A section whose rows are the same rows in the
// same order gets that array back, as lib/nav/chatSections' kept does for a
// list nothing was taken from, so its memo section (SidebarSection) draws again
// only when its rows changed: opening a channel or a message draws the sections
// it touched, not every section the person has. Only the last layout's arrays
// are held, so a deleted section's go with the next one.
let drawnRows = new Map<string, DesktopChildrenNavType[]>()

/**
 * Lays the sidebar out for a person with sections: their sections in order
 * (Starred among them), and the channels and DMs in none; null for a person
 * with none (the plain lists). signal is the sidebar's row signal
 * (lib/nav/sidebarSignal); lists, self, isExternal and otherUserId the
 * sidebar's Redux lists, the person and two of its helpers (what each row is
 * about, aboutRows: kept for every row's "...", with sections or none, and
 * live, so External follows a guest in or out). A section's rows keep their
 * last array while they are the same rows (drawnRows).
 */
export function laySidebar(
  sections: readonly ChatSection[] | undefined,
  starred: readonly DesktopChildrenNavType[],
  channels: readonly DesktopChildrenNavType[],
  dms: readonly DesktopChildrenNavType[],
  signal: RowSignal,
  lists: SidebarLists,
  self: { user_uuid?: string } | undefined,
  isExternal: IsExternal,
  otherUserId: OtherUserId,
): SidebarLayout | null {
  aboutAt = aboutRows(lists, self?.user_uuid ?? "", isExternal, otherUserId)
  if (!sections?.length) {
    drawnRows = new Map()
    return null
  }
  const laid = layoutSections(sections, starred, channels, dms, signal, aboutOf)
  const drawn = drawnRows
  drawnRows = new Map()
  const keep = (key: string, rows: DesktopChildrenNavType[]) => {
    const last = drawn.get(key)
    const held = last && last.length === rows.length && last.every((r, i) => r === rows[i]) ? last : rows
    drawnRows.set(key, held)
    return held
  }
  return {
    sections: laid.sections.map((l) => ({ ...l, rows: keep(l.section.chat_section_rule === "starred" ? "starred" : l.section.chat_section_uuid, l.rows) })),
    channels: keep("channels", laid.channels),
    dms: keep("dms", laid.dms),
  }
}

/**
 * The person's sections, Starred among them, each drawn by the sidebar's own
 * section (handed in as Section) with its extras. Starred folds as the sidebar
 * keeps it (open, setOpen); a section the person made, on its node.
 */
export const LaidSections = memo(function LaidSections({ laid, Section, open, setOpen }: {
  laid: SidebarLayout
  Section: typeof SidebarSection
  open: boolean
  setOpen(open: boolean): void
}) {
  return laid.sections.map(({ section: s, title, rows }) =>
    s.chat_section_rule === "starred" ? (
      <Section key="starred" title="Starred" open={open} setOpen={setOpen} rows={rows} cap={5} extras={extrasFor(s, title)} />
    ) : (
      <Section key={s.chat_section_uuid} title={title} open={!s.chat_section_collapsed} setOpen={foldOf(s.chat_section_uuid)} rows={rows} cap={10} extras={extrasFor(s, title)} />
    ),
  )
})

/** Where a conversation can go: Starred (channels), the person's own sections, back to its list. */
function places(kit: SectionKit, conv: Conv) {
  const out: { to: Target; label: string }[] = []
  if (conv.kind === "channel") out.push({ to: "starred", label: "Starred" })
  for (const s of kit.sections) if (!s.chat_section_rule) out.push({ to: s.chat_section_uuid, label: s.chat_section_name })
  out.push({ to: "", label: conv.kind === "channel" ? "Channels" : "Direct messages" })
  return out
}

/** Where a conversation is now. */
function placeOf(kit: SectionKit, conv: Conv): Target {
  if (conv.kind === "channel" && kit.starred.has(conv.id)) return "starred"
  const s = kit.sections.find((s) =>
    !s.chat_section_rule && (conv.kind === "channel" ? s.chat_section_channels?.some((c) => c.ch_uuid === conv.id) : s.chat_section_dms?.some((d) => d.dm_grouping_id === conv.id)),
  )
  return s?.chat_section_uuid ?? ""
}

/**
 * A dialog on a computer, a bottom sheet on a phone: core's Dialog, which a
 * phone already lays on the screen's foot with its footer pinned (app/phone.css
 * C5d, data-v3-sheet: a dialog is a sheet of its own there and never floats,
 * components/ui/overlaySheetMode.test). On a computer it floats as
 * ResponsiveDialog writes it. Not ResponsiveDialog itself: Turbopack copies
 * that module (with its loading frame and words) into every lazy chunk that
 * imports it. Nor the shared drawer's sheet (components/ui/responsive-sheet):
 * its loader is no module the first load has, so this chunk carried a copy of
 * it, the one regroup main's size ruling of 6 Dec 2026 refuses.
 */
function Overlay({ title, description, footer, onClose, children }: { title: string; description?: string; footer: ReactNode; onClose(): void; children: ReactNode }) {
  const sheet = useSheetMode()
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      {/* The one overlay layout (app/overlay.css): the body between the header and the footer is the one scroller. */}
      <DialogContent size="sm" {...(sheet ? {} : { "data-overlay": "float" })} data-overlay-holds-body="" {...(description ? {} : { "aria-describedby": undefined })}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description ? <DialogDescription>{description}</DialogDescription> : null}
        </DialogHeader>
        <div ref={watchMore} data-overlay-body="" className="-mx-1 min-h-0 p-1">
          {children}
        </div>
        <DialogFooter>{footer}</DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Names a new section, or renames one: the dialog on a computer, a sheet on a phone. */
export function NamePrompt({ title, initial = "", action, onDone, onClose }: { title: string; initial?: string; action: string; onDone(name: string): void; onClose(): void }) {
  const [name, setName] = useState(initial)
  const ok = name.trim().length > 0 && name.trim().length <= 80
  const submit = () => {
    if (!ok) return
    onDone(name.trim())
    onClose()
  }
  return (
    <Overlay
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={submit} disabled={!ok}>{action}</Button>
        </>
      }
    >
      <form onSubmit={(e) => { e.preventDefault(); submit() }}>
        {/* components/ui/input's field (its look, a 44px floor under a finger), written out: that module is copied per lazy chunk too. */}
        <input
          autoFocus
          aria-label="Section name"
          placeholder="Clients, launches, people"
          maxLength={80}
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="field-surface flex h-11 w-full rounded-md px-2.5 py-1 text-base md:h-8 md:text-sm pointer-coarse:h-11"
        />
      </form>
    </Overlay>
  )
}

/** A conversation row's menu (its "..." button): move it to a section, or to a new one. */
export function RowSectionMenu({ conv: key, title, trigger }: { conv: string; title: string; trigger: ReactElement<{ onClick?: () => void }> }) {
  const kit = useSectionKit()
  const [naming, setNaming] = useState(false)
  const conv = convOf(key)
  if (!conv) return trigger
  const here = placeOf(kit, conv)
  const move = (to: Target) => void moveConversation(kit, kit.sections, conv, to, kit.starred.has(conv.id))
  return (
    <>
      <DropdownMenu defaultOpen modal={false}>
        <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
        <DropdownMenuContent side="right" align="start" aria-label={`Move ${title}`} className="shell-menu shell-pop w-56">
          <DropdownMenuLabel className="text-2xs font-medium text-ink-3">Move to section</DropdownMenuLabel>
          {places(kit, conv).map((p) => (
            <DropdownMenuCheckboxItem key={p.to || "home"} checked={p.to === here} disabled={p.to === here} onSelect={() => move(p.to)} className="shell-menu-item">
              {p.label}
            </DropdownMenuCheckboxItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setNaming(true)} className="shell-menu-item">New section…</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {naming && (
        <NamePrompt
          title="New section"
          action="Create and move"
          onClose={() => setNaming(false)}
          onDone={async (name) => {
            const made = await createSection(kit, kit.sections, { name })
            if (made) void moveConversation(kit, [...kit.sections, { ...made, chat_section_channels: [], chat_section_dms: [] }], conv, made.chat_section_uuid, kit.starred.has(conv.id))
          }}
        />
      )}
    </>
  )
}

/**
 * A section heading's menu: rename, move up or down, "only show here" (a rule
 * section), hide or delete it; and on every heading, a new section and the
 * rule sections to show.
 */
export function SectionHeaderMenu({ section, title, trigger }: {
  section?: ChatSection
  /** The heading's title. */
  title: string
  trigger: ReactElement<{ onClick?: () => void }>
}) {
  const kit = useSectionKit()
  const [naming, setNaming] = useState<"new" | "rename" | null>(null)
  const list = kit.sections
  const confirm = useConfirm()
  // One tap took a section away (UX review A20): it asks, saying where its
  // conversations go (business/ChatSection Delete). Sections are the person's own.
  const askDelete = (s: ChatSection) =>
    confirm({
      title: `Delete the section “${s.chat_section_name}”?`,
      description: "Its conversations go back to Channels and Direct messages. Only your sidebar changes.",
      confirmText: "Delete section",
      destructive: true,
      onConfirm: () => void deleteSection(kit, list, s.chat_section_uuid),
    })
  const at = section ? list.findIndex((s) => s.chat_section_uuid === section.chat_section_uuid) : -1
  const rule = section?.chat_section_rule
  return (
    <>
      <DropdownMenu defaultOpen modal={false}>
        <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
        <DropdownMenuContent side="right" align="start" aria-label={section ? `${title} options` : "Section options"} className="shell-menu shell-pop w-56">
          {section && !rule && <DropdownMenuItem onSelect={() => setNaming("rename")} className="shell-menu-item">Rename…</DropdownMenuItem>}
          {at > 0 && <DropdownMenuItem onSelect={() => void stepSection(kit, list, section!.chat_section_uuid, -1)} className="shell-menu-item">Move up</DropdownMenuItem>}
          {at >= 0 && at < list.length - 1 && <DropdownMenuItem onSelect={() => void stepSection(kit, list, section!.chat_section_uuid, 1)} className="shell-menu-item">Move down</DropdownMenuItem>}
          {section && rule && rule !== "starred" && (
            <DropdownMenuCheckboxItem checked={section.chat_section_only_here} onSelect={() => void onlyShowHere(kit, list, section.chat_section_uuid, !section.chat_section_only_here)} className="shell-menu-item">
              Only show here
            </DropdownMenuCheckboxItem>
          )}
          {section && !rule && (
            <DropdownMenuItem onSelect={() => askDelete(section)} className="shell-menu-item text-danger-ink">
              Delete section
            </DropdownMenuItem>
          )}
          {section && rule !== "starred" && <DropdownMenuSeparator />}
          <DropdownMenuItem onSelect={() => setNaming("new")} className="shell-menu-item">New section…</DropdownMenuItem>
          <DropdownMenuLabel className="text-2xs font-medium text-ink-3">Show sections</DropdownMenuLabel>
          {OPTIONAL_RULES.map((r) => {
            const on = list.some((s) => s.chat_section_rule === r)
            return (
              <DropdownMenuCheckboxItem key={r} checked={on} onSelect={() => void toggleRule(kit, list, r, !on)} className="shell-menu-item">
                {RULE_TITLES[r]}
              </DropdownMenuCheckboxItem>
            )
          })}
        </DropdownMenuContent>
      </DropdownMenu>
      {naming && (
        <NamePrompt
          title={naming === "new" ? "New section" : "Rename section"}
          initial={naming === "rename" ? section?.chat_section_name : ""}
          action={naming === "new" ? "Create" : "Rename"}
          onClose={() => setNaming(null)}
          onDone={(name) => void (naming === "new" ? createSection(kit, list, { name }) : renameSection(kit, list, section!.chat_section_uuid, name))}
        />
      )}
    </>
  )
}

/** A list's row under a press, if it is one a hold files (data-conv). */
const rowAt = (at: EventTarget | null) => (at instanceof Element ? at.closest<HTMLElement>("[data-conv]") : null)

/**
 * The hold on a phone's channel or DM list (components/channel/chnnelListResult,
 * components/chat/chatUserList; a touch screen's contextmenu too, never a
 * mouse's right click): drawn in the list's frame
 * (its mark's parent) once this chunk is in, it holds the frame's rows, each
 * found by its data-conv (a row's key) and named by its data-conv-title, and
 * opens the held row's "Move to section" sheet. A tap still opens the
 * conversation; the hold's own click is swallowed (hooks/useLongPress). Here,
 * not in the lists: the DM list is in every chat route's first load, so a list
 * carries no more than its rows' marks and this (main's size ruling, 6 Dec 2026).
 */
export function HeldRows() {
  const mark = useRef<HTMLSpanElement>(null)
  const pressed = useRef<EventTarget | null>(null)
  const [row, setRow] = useState<HTMLElement | null>(null)
  const press = useLongPress<HTMLElement>(useCallback(() => setRow(rowAt(pressed.current)), []))
  const frame = press.ref
  // A layout effect, so the frame is the hold's before the hold's own effect takes it from its ref.
  useLayoutEffect(() => {
    const at = mark.current?.parentElement
    if (!at) return
    frame.current = at
    const down = (e: Event) => void (pressed.current = e.target)
    const menu = (e: MouseEvent) => {
      const held = rowAt(e.target)
      // Under a finger only (lib/ui/touchScreen's query, written out: this chunk
      // takes nothing the first load has): Android's long press sends a
      // contextmenu, and it opens the sheet; a mouse's right click keeps the
      // browser's own menu (Open link in new tab, Copy link address), and a
      // computer files a row by its "..." in the sidebar.
      if (!held || !window.matchMedia?.("(pointer: coarse)").matches) return
      e.preventDefault()
      setRow(held)
    }
    at.addEventListener("touchstart", down, { passive: true })
    at.addEventListener("contextmenu", menu)
    return () => {
      at.removeEventListener("touchstart", down)
      at.removeEventListener("contextmenu", menu)
    }
  }, [frame])
  return (
    <>
      {/* The mark: its parent is the frame, and data-held-rows says the list's rows hold (a hold before the chunk is in is a tap). */}
      <span ref={mark} hidden data-held-rows="" />
      {row && <MoveToSectionSheet conv={row.dataset.conv ?? ""} title={row.dataset.convTitle ?? ""} onClose={() => setRow(null)} />}
    </>
  )
}

/** The phone's sheet from a long press on a conversation (its row's key): where it goes, a tap each. */
function MoveToSectionSheet({ conv: key, title, onClose }: { conv: string; title: string; onClose(): void }) {
  const kit = useSectionKit()
  const [naming, setNaming] = useState(false)
  const conv = convOf(key)
  if (!conv) return null
  const here = placeOf(kit, conv)
  const move = (to: Target) => {
    void moveConversation(kit, kit.sections, conv, to, kit.starred.has(conv.id))
    onClose()
  }
  if (naming) {
    return (
      <NamePrompt
        title="New section"
        action="Create and move"
        onClose={onClose}
        onDone={async (name) => {
          const made = await createSection(kit, kit.sections, { name })
          if (made) void moveConversation(kit, [...kit.sections, { ...made, chat_section_channels: [], chat_section_dms: [] }], conv, made.chat_section_uuid, kit.starred.has(conv.id))
        }}
      />
    )
  }
  return (
    <Overlay
      title="Move to section"
      description={title}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="outline" onClick={() => setNaming(true)}>New section</Button>
        </>
      }
    >
      <div role="radiogroup" aria-label="Sections" className="flex flex-col gap-1">
        {places(kit, conv).map((p) => (
          <button
            key={p.to || "home"}
            type="button"
            role="radio"
            aria-checked={p.to === here}
            onClick={() => move(p.to)}
            className="flex min-h-11 items-center justify-between rounded-lg px-3 text-left text-ui text-ink hover:bg-hover focus-visible:outline-2"
          >
            <span className="truncate">{p.label}</span>
            {p.to === here && <span aria-hidden="true" className="text-brand">✓</span>}
          </button>
        ))}
      </div>
    </Overlay>
  )
}
