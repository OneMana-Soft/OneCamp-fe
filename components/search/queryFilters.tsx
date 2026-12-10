"use client"

/**
 * The search page's filters (docs C2-1): each modifier in the text as a chip
 * with its ×, and From, In and Date for the ones not there yet. A chip only
 * writes text (lib/search/query.ts): the field shows exactly what will be
 * searched, a filter typed by hand is a chip too, and the server reads both
 * the same way. People and places are found as the person may see them
 * (/user/searchUserAndChannelList, their projects and teams).
 *
 * Task, for a task's fields (asana-13): Status, Priority, Assignee and
 * Project, and open, done or unassigned tasks, each picked in two steps in
 * one menu. An OR group in the text (linear-31) is one chip, "Any of: …",
 * removed whole, with "or" beside it to add one more choice of its field.
 * The server reads every name as the reader (a name they can't see is
 * words): the pickers only offer what the reader may see.
 */
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react"

import { AtSign, Calendar, CheckCircle2, ChevronLeft, Hash, Plus } from "@/lib/icons"
import { Chip } from "@/components/ui/chip"
import { Combobox, ComboboxContent, ComboboxEmpty, ComboboxGroup, ComboboxInput, ComboboxItem, ComboboxList, ComboboxTrigger } from "@/components/ui/combobox"
import { useDebounce } from "@/hooks/useDebounce"
import { useFetch } from "@/hooks/useFetch"
import { usePost } from "@/hooks/usePost"
import { OWN_ERRORS } from "@/lib/axiosInstance"
import { ix } from "@/lib/ui/interactive"
import { cn } from "@/lib/utils/helpers/cn"
import { addToGroup, removeSpan, replaceModifiers, setModifier, topGroupList, topModifierList, type Sym, type TopGroup } from "@/lib/search/query"
import { DATE_FIELDS, DATE_PRESETS, hasDate, modifierLabel, PRIORITY_CHOICES, STATUS_CHOICES, TASK_IS_CHOICES } from "@/lib/search/queryChips"
import { GetEndpointUrl, PostEndpointUrl } from "@/services/endPoints"
import type { ChannelAndUserListInterfaceResp } from "@/types/user"
import type { ProjectInfoInterface } from "@/types/project"
import type { TeamListResponseInterface } from "@/types/team"

export function QueryFilters({ text, onChange, inConversation = false }: {
  text: string
  /** The text with a chip's filter written in, or taken out. */
  onChange: (text: string) => void
  /** Searching one conversation already: In isn't offered. */
  inConversation?: boolean
}) {
  const mods = useMemo(() => topModifierList(text), [text])
  const groups = useMemo(() => topGroupList(text), [text])
  const has = (field: string) => mods.some((m) => m.field.toLowerCase() === field)
  // A filter picked edits the text as it is then: one handler for the
  // pickers, so a key redraws the chips its text changed, not them (fluid-13).
  // Kept as hooks/useStableCallback keeps one, in this chunk: a lazy chunk
  // takes no module core takes (lib/lazy/lazyStaticGuard.test.ts).
  const now = useRef({ text, onChange })
  useLayoutEffect(() => {
    now.current = { text, onChange }
  })
  const edit = useCallback((change: (text: string) => string) => now.current.onChange(change(now.current.text)), [])

  return (
    // Its chips join the row the page draws (display: contents), after the conversation's chip.
    <div data-query-filters="" className="contents">
      {mods.map((m) => {
        const label = modifierLabel(m)
        return (
          <Chip key={`${m.span[0]}-${label}`} title={label} onRemove={() => onChange(removeSpan(text, m.span))} removeLabel={`Remove ${label}`}>
            {label}
          </Chip>
        )
      })}
      {groups.map((g, i) => (
        <GroupChip key={`g${g.span[0]}`} group={g} onRemove={() => onChange(removeSpan(text, g.span))} edit={edit} at={i} />
      ))}
      <AddFilters from={!has("from")} place={!has("in") && !inConversation} date={!hasDate(mods)} task={!inConversation} edit={edit} />
    </div>
  )
}

/** What a picker writes: the value, and the compare for an ordered field (priority:>=high). */
type Pick = (value: string, op?: Sym) => void

/**
 * A field's picker, as the Task chip's second step and an OR group's "or"
 * show it: null for a field with none.
 */
function fieldPicker(field: string, onPick: Pick): ReactNode {
  switch (field) {
    case "status":
      return <Choices choices={STATUS_CHOICES} onPick={onPick} />
    case "priority":
      return <PriorityChoices onPick={onPick} />
    case "assignee":
      return <PeopleAndPlaces placeholder="Search people…" people me onPick={onPick} />
    case "project":
      return <PeopleAndPlaces placeholder="Search your projects…" projects onPick={onPick} />
    case "from":
      return <PeopleAndPlaces placeholder="Search people…" people me onPick={onPick} />
    case "in":
      return <PeopleAndPlaces placeholder="Search channels, people, projects…" people places onPick={onPick} />
  }
  return null
}

/**
 * An OR group as one chip (linear-31): its choices as they read, its × taking
 * the whole group out; when every choice is on one field with a picker, "or"
 * beside it adds one more inside its brackets.
 */
const GroupChip = memo(function GroupChipView({ group, onRemove, edit, at }: {
  group: TopGroup
  onRemove: () => void
  edit: (change: (text: string) => string) => void
  /** Which group of the text it is: a pick finds it again in the text as it is then. */
  at: number
}) {
  const label = `Any of: ${group.members.map((m) => (m.mod ? modifierLabel(m.mod) : m.text)).join(", ")}`
  const field = group.field
  const picker =
    field &&
    fieldPicker(field, (value, op) =>
      edit((text) => {
        const now = topGroupList(text)[at]
        return now ? addToGroup(text, now.span, field, value, op) : text
      }),
    )
  return (
    <>
      <span data-query-group="" className="contents">
        <Chip title={label} onRemove={onRemove} removeLabel={`Remove ${label}`}>
          {label}
        </Chip>
      </span>
      {picker ? (
        <FilterButton label="or" filter="or" icon={null} searched>
          {picker}
        </FilterButton>
      ) : null}
    </>
  )
})

const TASK_STEPS = [
  { field: "status", label: "Status" },
  { field: "priority", label: "Priority" },
  { field: "assignee", label: "Assignee" },
  { field: "project", label: "Project" },
]

/**
 * The Task chip's menu: a task field, then its value (a person or a project
 * searched as the reader may see them), or open, done or unassigned tasks.
 */
function TaskFields({ edit, close }: { edit: (change: (text: string) => string) => void; close: () => void }) {
  const [step, setStep] = useState<string | null>(null)
  if (step) {
    const label = TASK_STEPS.find((s) => s.field === step)?.label ?? step
    return (
      <>
        <button
          type="button"
          data-query-step-back=""
          onClick={() => setStep(null)}
          className="flex h-9 w-full items-center gap-1 border-b border-line px-2 text-ui-sm font-medium text-ink-2 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ChevronLeft className="size-3.5" aria-hidden />
          {label}
        </button>
        {fieldPicker(step, (value, op) => {
          edit((text) => setModifier(text, step, value, op))
          close()
        })}
      </>
    )
  }
  return (
    <ComboboxList>
      <ComboboxGroup>
        {TASK_STEPS.map((s) => (
          <ComboboxItem key={s.field} value={s.field} keepOpen onSelect={() => setStep(s.field)}>
            <span className="flex-1">{s.label}</span>
          </ComboboxItem>
        ))}
      </ComboboxGroup>
      <ComboboxGroup heading="Show">
        {TASK_IS_CHOICES.map((c) => (
          <ComboboxItem key={c.value} value={`is-${c.value}`} onSelect={() => edit((text) => setModifier(text, "is", c.value))}>
            {c.label}
          </ComboboxItem>
        ))}
      </ComboboxGroup>
    </ComboboxList>
  )
}

/** An option field's values, each picked as written. */
function Choices({ choices, onPick }: { choices: { value: string; label: string }[]; onPick: Pick }) {
  return (
    <ComboboxList>
      {choices.map((c) => (
        <ComboboxItem key={c.value} value={c.value} onSelect={() => onPick(c.value)}>
          {c.label}
        </ComboboxItem>
      ))}
    </ComboboxList>
  )
}

/** Priority: one, or one and those above it (priority:>=high). */
function PriorityChoices({ onPick }: { onPick: Pick }) {
  return (
    <ComboboxList>
      <ComboboxGroup>
        {PRIORITY_CHOICES.map((c) => (
          <ComboboxItem key={c.value} value={c.value} onSelect={() => onPick(c.value)}>
            {c.label}
          </ComboboxItem>
        ))}
      </ComboboxGroup>
      <ComboboxGroup heading="At least">
        {PRIORITY_CHOICES.slice(1, 3).map((c) => (
          <ComboboxItem key={c.value} value={`at-least-${c.value}`} onSelect={() => onPick(c.value, ">=")}>
            {c.label} or higher
          </ComboboxItem>
        ))}
      </ComboboxGroup>
    </ComboboxList>
  )
}

/** From, In, Date and Task, for the filters not in the text yet. */
const AddFilters = memo(function AddFilterButtons({ from, place, date, task, edit }: {
  from: boolean
  place: boolean
  date: boolean
  task: boolean
  /** Writes a filter into the text as it is when picked. */
  edit: (change: (text: string) => string) => void
}) {
  return (
    <>
      {from ? (
        <FilterButton label="From" icon={<AtSign className="size-3.5" />} searched>
          <PeopleAndPlaces placeholder="Search people…" people me onPick={(token) => edit((text) => setModifier(text, "from", token))} />
        </FilterButton>
      ) : null}
      {place ? (
        <FilterButton label="In" icon={<Hash className="size-3.5" />} searched>
          <PeopleAndPlaces placeholder="Search channels, people, projects…" people places onPick={(token) => edit((text) => setModifier(text, "in", token))} />
        </FilterButton>
      ) : null}
      {date ? (
        <FilterButton label="Date" icon={<Calendar className="size-3.5" />}>
          <ComboboxList>
            {DATE_PRESETS.map((p) => (
              <ComboboxItem key={p.label} value={p.label} onSelect={() => edit((text) => replaceModifiers(text, DATE_FIELDS, p.field, p.value))}>
                {p.label}
              </ComboboxItem>
            ))}
          </ComboboxList>
        </FilterButton>
      ) : null}
      {task ? (
        <FilterButton label="Task" icon={<CheckCircle2 className="size-3.5" />} searched>
          {(close) => <TaskFields edit={edit} close={close} />}
        </FilterButton>
      ) : null}
    </>
  )
})

/**
 * A filter not set yet: a quiet chip with a plus, opening its picker (the
 * combobox: a popover, a sheet on a phone). A row chosen closes it.
 */
function FilterButton({ label, filter = label.toLowerCase(), icon, searched = false, children }: {
  label: string
  /** Its data-query-filter name; its label lower-cased unless said. */
  filter?: string
  icon: ReactNode
  /** Its rows come from a search of their own: the menu doesn't filter them again. */
  searched?: boolean
  /** The menu, or a function of what closes it (a menu of steps, whose last row closes it). */
  children: ReactNode | ((close: () => void) => ReactNode)
}) {
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  return (
    <Combobox open={open} onOpenChange={setOpen}>
      <ComboboxTrigger asChild>
        <button
          type="button"
          data-query-filter={filter}
          data-touch-target=""
          {...ix("chip")}
          className={cn("chip h-[26px] gap-1 px-2 text-xs text-ink-2 hover:text-foreground", open && "text-foreground")}
        >
          <Plus className="size-3 text-ink-3" aria-hidden />
          {icon}
          {label}
        </button>
      </ComboboxTrigger>
      <ComboboxContent label={label} align="start" command={searched ? { shouldFilter: false } : undefined}>
        {typeof children === "function" ? children(close) : children}
      </ComboboxContent>
    </Combobox>
  )
}

interface Option {
  key: string
  label: string
  hint?: string
  token: string
}

/**
 * People, and with places their channels, DMs, projects and teams, as they
 * may see them, each picked as the token it writes: @handle for a person (a
 * DM with them, in In), #name for a channel, a project's or team's name.
 */
function PeopleAndPlaces({ placeholder, people = false, places = false, projects: projectsOnly = false, me = false, onPick }: {
  placeholder: string
  people?: boolean
  places?: boolean
  /** Only the reader's projects (Task's Project). */
  projects?: boolean
  /** "Me" first, for From. */
  me?: boolean
  onPick: (token: string) => void
}) {
  const [query, setQuery] = useState("")
  const typed = useDebounce(query.trim(), 200)
  const [found, setFound] = useState<ChannelAndUserListInterfaceResp[]>([])
  const { makeRequest } = usePost()
  const projects = useFetch<{ data?: { user_projects?: ProjectInfoInterface[] } }>(places || projectsOnly ? GetEndpointUrl.GetUserProjectList : "", undefined, undefined, OWN_ERRORS)
  const teams = useFetch<TeamListResponseInterface>(places ? GetEndpointUrl.GetUserTeamList : "", undefined, undefined, OWN_ERRORS)

  useEffect(() => {
    if (!typed || !(people || places)) {
      setFound([])
      return
    }
    let alive = true
    void makeRequest<{ search_text: string }, ChannelAndUserListInterfaceResp[]>({
      apiEndpoint: PostEndpointUrl.SearchUserAndChannel,
      payload: { search_text: typed },
      showToast: false,
    }).then((res) => {
      if (alive) setFound(res ?? [])
    })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- searched again on the typed words only
  }, [typed])

  const options = useMemo(() => {
    const out: { heading: string; rows: Option[] }[] = []
    const words = typed.toLowerCase()
    if (me && (!words || "me".startsWith(words))) out.push({ heading: "", rows: [{ key: "me", label: "Me", token: "me" }] })
    if (people) {
      const rows = found
        .filter((r) => r.type === "user" && r.user_handle)
        .slice(0, 6)
        .map((r) => ({ key: `u-${r.user_uuid}`, label: r.user_name || `@${r.user_handle}`, hint: `@${r.user_handle}`, token: `@${r.user_handle}` }))
      if (rows.length) out.push({ heading: "People", rows })
    }
    const named = (list: { id: string; name: string }[], kind: string) =>
      list
        .filter((n) => n.name && (!words || n.name.toLowerCase().includes(words)))
        .slice(0, 5)
        .map((n) => ({ key: `${kind}-${n.id}`, label: n.name, token: n.name }))
    if (projectsOnly) {
      const rows = named((projects.data?.data?.user_projects ?? []).map((p) => ({ id: p.project_uuid, name: p.project_name })), "p")
      if (rows.length) out.push({ heading: "", rows })
    }
    if (places) {
      const channels = found
        .filter((r) => r.type === "channel" && r.channel_name)
        .slice(0, 6)
        .map((r) => ({ key: `c-${r.channel_uuid}`, label: `#${r.channel_name}`, token: `#${r.channel_name}` }))
      if (channels.length) out.push({ heading: "Channels", rows: channels })
      const projectRows = named((projects.data?.data?.user_projects ?? []).map((p) => ({ id: p.project_uuid, name: p.project_name })), "p")
      if (projectRows.length) out.push({ heading: "Projects", rows: projectRows })
      const teamRows = named((teams.data?.data ?? []).map((t) => ({ id: t.team_uuid, name: t.team_name })), "t")
      if (teamRows.length) out.push({ heading: "Teams", rows: teamRows })
    }
    return out
  }, [typed, found, me, people, places, projectsOnly, projects.data, teams.data])

  return (
    <>
      <ComboboxInput value={query} onValueChange={setQuery} placeholder={placeholder} />
      <ComboboxList>
        <ComboboxEmpty>{projectsOnly ? (projects.data ? "No project of yours by that name." : "Loading…") : typed ? "Nobody and nothing by that name." : "Type a name."}</ComboboxEmpty>
        {options.map((g) => (
          <ComboboxGroup key={g.heading || "first"} heading={g.heading || undefined}>
            {g.rows.map((o) => (
              <ComboboxItem key={o.key} value={o.key} onSelect={() => onPick(o.token)}>
                <span className="flex-1 truncate">{o.label}</span>
                {o.hint ? <span className="text-meta text-ink-3">{o.hint}</span> : null}
              </ComboboxItem>
            ))}
          </ComboboxGroup>
        ))}
      </ComboboxList>
    </>
  )
}
