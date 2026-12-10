"use client"

import { useState, type ReactNode } from "react"
import { ResponsiveDialog } from "@/components/ui/responsive-dialog"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { Skeleton } from "@/components/ui/skeleton"
import { ErrorState } from "@/components/ui/error-state"
import { EmptyState } from "@/components/ui/empty-state"
import { SegmentedControl } from "@/components/ui/segmentedControl"
import { Tile } from "@/components/ui/graphics/Tile"
import { RowMenu, StateWord } from "@/components/admin/connectParts"
import { WorkflowSentence } from "@/components/admin/workflowsParts"
import { AlarmClock, Bell, Bot, CalendarClock, Clock, History, LayoutTemplate, ListTodo, Pencil, Plus, Gauge, Repeat, Trash2, UserPlus, Workflow, Zap, type LucideIcon } from "@/lib/icons"
import type { CampHue } from "@/lib/campHue"
import { useToast } from "@/hooks/use-toast"
import { useConfirm } from "@/hooks/useConfirm"
import { apiErrorMessage } from "@/lib/utils/apiError"
import { relativeTime } from "@/lib/utils/relativeTime"
import { nextLabel } from "@/lib/checkins"
import { cn } from "@/lib/utils/helpers/cn"
import { draftFromRule, draftFromTemplate, draftProblem } from "@/lib/rules/draft"
import { ruleSentence, suggestedName, type RuleNames } from "@/lib/rules/sentence"
import type { Rule, RuleDraft, RuleTemplate } from "@/lib/rules/types"
import { RuleRuns } from "./RuleRuns"
import type { useRuleRuns } from "@/hooks/useRuleRuns"

/**
 * Rules are Projects': every ready-made rule sits on Projects' hue (design
 * v3.1: colour names an area), and its glyph tells it apart. Moves to
 * areaHue("projects") once that lands.
 */
const PROJECTS_HUE: CampHue = "moss"

// An edit's name follows the rule (suggestedName) until someone types one: a
// rule or a ready-made one comes named.
type View = { kind: "list" } | { kind: "templates" } | { kind: "edit"; id?: string; draft: RuleDraft; named: boolean } | { kind: "history"; ruleId?: string } | { kind: "extra" }

/** A ready-made rule's glyph: its time, else what it does first. */
function templateGlyph(t: RuleTemplate): LucideIcon {
  if (t.trigger_type === "schedule") return Clock
  if (t.trigger_type === "task_due_soon" || t.trigger_type === "task_overdue") return AlarmClock
  const a = t.actions[0]
  if (a?.type === "ask_agent") return Bot
  if (a?.type === "assign") return a.assign === "least_loaded" ? Gauge : a.assign === "round_robin" ? Repeat : UserPlus
  if (a?.type === "set_due") return CalendarClock
  if (a?.type === "notify") return Bell
  if (a?.type === "add_subtask") return ListTodo
  return Zap
}

function RuleRow({ rule, names, canManage, onToggle, onEdit, onHistory, onDelete }: {
  rule: Rule
  names: RuleNames
  canManage: boolean
  onToggle: (on: boolean) => void
  onEdit: () => void
  onHistory: () => void
  onDelete: () => void
}) {
  const parts = ruleSentence(draftFromRule(rule), names)
  return (
    <li data-rule-row={rule.id} className={cn("group flex items-start gap-3 rounded-xl bg-raised p-3 shadow-e1 transition-[box-shadow,opacity] duration-200", !rule.is_active && "opacity-80")}>
      <button type="button" onClick={canManage ? onEdit : onHistory} className="min-w-0 flex-1 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <span className="block truncate text-sm font-semibold text-ink">{rule.name}</span>
        <WorkflowSentence as="span" parts={parts} className="mt-1 text-xs" />
        <span className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-meta text-ink-3">
          {rule.paused_reason ? (
            <StateWord tone="warning">{rule.paused_reason}</StateWord>
          ) : rule.last_error ? (
            <StateWord tone="danger">Last run went wrong</StateWord>
          ) : (
            <StateWord tone={rule.is_active ? "success" : "neutral"}>{rule.is_active ? "On" : "Off"}</StateWord>
          )}
          <span className="tabular-nums">{rule.run_count.toLocaleString("en")} {rule.run_count === 1 ? "run" : "runs"}</span>
          {rule.last_run_at && <span className="tabular-nums">last {relativeTime(rule.last_run_at)}</span>}
          {rule.is_active && rule.next_run_at && <span className="tabular-nums" data-rule-next="">next {nextLabel(rule.next_run_at)}</span>}
        </span>
      </button>
      <div className="flex shrink-0 items-center gap-1">
        {canManage && <Switch checked={rule.is_active} onCheckedChange={onToggle} aria-label={`${rule.is_active ? "Turn off" : "Turn on"} ${rule.name}`} />}
        <RowMenu label={`More for ${rule.name}`} items={[
          ...(canManage ? [{ label: "Edit", icon: Pencil, onSelect: onEdit }] : []),
          { label: "History", icon: History, onSelect: onHistory },
          ...(canManage ? [{ label: "Delete", icon: Trash2, onSelect: onDelete, destructive: true, separated: true }] : []),
        ]} />
      </div>
    </li>
  )
}

/** The words a place's rules are said in: a project's "Rules", a table's "Automations". */
export interface RulesWords {
  /** The list's title, and the history's when it shows every rule. */
  title: string
  home: string
  description: string
  /** What failed to load, in "Couldn't load …". */
  subject: string
  emptyTitle: string
  /** The empty list, to someone who can't make rules, and to someone who can. */
  emptyReader: string
  emptyKeeper: string
  /** Why New rule is off at the cap. */
  cap: string
}

/**
 * One place's rules (package 9 R1; a table's, #83): work that runs itself.
 * Everyone who can open the place sees the rules and what they did; its
 * keepers make and change them (the server decides; this only hides). One
 * surface for the list, the ready-made rules, the builder and the history: a
 * dialog on a computer, a bottom sheet with its actions pinned on a phone
 * (ResponsiveDialog). A project's dialog and a table's are this one, each
 * handing in its rules, its words and its builder.
 */
export function RulesDialog({
  scope, onClose, rules, count, max, ready, isLoading, error, refresh, canManage, save, setActive, remove, names, blank, builder, runs, templates, extra, words,
}: {
  scope: "project" | "table"
  onClose: () => void
  /** The rules listed (a project's on arrival alone, say), and how many the place has, for its cap. */
  rules: Rule[]
  count: number
  max: number
  /** Whether the place's rules came back. */
  ready: boolean
  isLoading: boolean
  error: unknown
  refresh: () => unknown
  canManage: boolean
  save: (draft: RuleDraft, id?: string) => Promise<unknown>
  setActive: (id: string, on: boolean) => Promise<unknown>
  remove: (id: string) => Promise<unknown>
  names: RuleNames
  /** A new rule's starting point. */
  blank: () => RuleDraft
  /** The one builder (RuleBuilder), with the place's catalogue and choices. */
  builder: (edit: { draft: RuleDraft; onChange: (d: RuleDraft) => void; autoName: boolean; onNamed: (named: boolean) => void }) => ReactNode
  /** Where its runs are read (useRuleRuns), whether a run can be undone, and where a run's subject opens. */
  runs: { use: typeof useRuleRuns; url: string | undefined; canUndo: boolean; subjectHref?: (id: string) => string }
  /** The ready-made rules offered, if any. */
  templates?: RuleTemplate[]
  /** A tab of the place's own beside Rules and History (a project's Statuses). */
  extra?: { label: string; icon: LucideIcon; description: string; body: ReactNode }
  words: RulesWords
}) {
  const [view, setView] = useState<View>({ kind: "list" })
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState("")
  const { toast } = useToast()
  const confirm = useConfirm()

  const atCap = count >= max
  const ruleName = (id: string) => rules.find((r) => r.id === id)?.name ?? "A deleted rule"

  const startEdit = (draft: RuleDraft, id?: string) => {
    setProblem("")
    const named = !!draft.name.trim()
    setView({ kind: "edit", id, draft: named ? draft : { ...draft, name: suggestedName(draft, names) }, named })
  }
  // One edit's parts, each from the view as it is by then: typing a name
  // changes both the draft and whether it's named, in one event.
  const editing = (patch: { draft?: RuleDraft; named?: boolean }) => setView((v) => (v.kind === "edit" ? { ...v, ...patch } : v))
  const submit = async () => {
    if (view.kind !== "edit") return
    // A name cleared falls back to the one the rule suggests.
    const d = view.draft.name.trim() ? view.draft : { ...view.draft, name: suggestedName(view.draft, names) }
    const missing = draftProblem(d)
    if (missing) return setProblem(missing)
    setSaving(true)
    setProblem("")
    try {
      await save({ ...d, else_actions: (d.conditions.items ?? []).length ? d.else_actions : [] }, view.id)
      toast({ title: view.id ? "Rule saved" : "Rule made", description: d.is_active ? "It runs from now on, as you." : "It's off until you turn it on." })
      setView({ kind: "list" })
    } catch (e) {
      setProblem(apiErrorMessage(e))
    } finally {
      setSaving(false)
    }
  }
  const toggle = async (r: Rule, on: boolean) => {
    try {
      await setActive(r.id, on)
    } catch (e) {
      toast({ title: on ? "Couldn't turn it on" : "Couldn't turn it off", description: apiErrorMessage(e), variant: "destructive" })
    }
  }
  const del = (r: Rule) =>
    confirm({
      title: `Delete the rule “${r.name}”?`,
      description: "It stops running, and its history goes with it. What it already changed stays.",
      confirmText: "Delete rule",
      destructive: true,
      onConfirm: async () => {
        try {
          await remove(r.id)
          if (view.kind === "edit") setView({ kind: "list" })
        } catch (e) {
          toast({ title: "Couldn't delete it", description: apiErrorMessage(e), variant: "destructive" })
        }
      },
    })

  const tabs = (
    <SegmentedControl aria-label="Show" value={view.kind === "history" ? "history" : view.kind === "extra" ? "extra" : "rules"}
      onValueChange={(v) => setView(v === "history" ? { kind: "history" } : v === "extra" ? { kind: "extra" } : { kind: "list" })}
      options={[
        { value: "rules", label: words.home, icon: Workflow },
        ...(extra ? [{ value: "extra", label: extra.label, icon: extra.icon }] : []),
        { value: "history", label: "History", icon: History },
      ]} />
  )

  let title = words.title
  let description: string | undefined = words.description
  let body: ReactNode
  let footer: ReactNode = <Button type="button" variant="ghost" onClick={onClose}>Close</Button>

  if (error) {
    body = <ErrorState compact subject={words.subject} onRetry={() => void refresh()} />
  } else if (isLoading || !ready) {
    body = (
      <div role="status" aria-label="Loading rules" className="space-y-2">
        {[0, 1, 2].map((i) => <Skeleton key={i} className="h-[76px] w-full rounded-xl" />)}
      </div>
    )
  } else if (view.kind === "edit") {
    title = view.id ? "Edit rule" : "New rule"
    description = "It acts as you, so it can only do what you can."
    body = builder({ draft: view.draft, onChange: (draft) => editing({ draft }), autoName: !view.named, onNamed: (named) => editing({ named }) })
    // On a phone the primary is the full-width row; the switch and Back
    // share one row under it (the sheet stacks its footer bottom up).
    footer = (
      <>
        <div className="grid grid-cols-[1fr_auto] items-center gap-2 sm:contents">
          <div className="flex items-center gap-2 sm:mr-auto">
            <Switch id="rule-on" checked={view.draft.is_active} onCheckedChange={(on) => editing({ draft: { ...view.draft, is_active: on } })} aria-label="On when saved" />
            <label htmlFor="rule-on" className="text-xs text-ink-2">On when saved</label>
          </div>
          <Button type="button" variant="ghost" onClick={() => setView({ kind: "list" })} disabled={saving}>Back</Button>
        </div>
        <Button type="button" onClick={() => void submit()} busy={saving}>{saving ? "Saving…" : view.id ? "Save rule" : "Make rule"}</Button>
      </>
    )
  } else if (view.kind === "templates") {
    title = "Start from a ready-made rule"
    description = "Pick one, then change anything before it saves."
    body = (
      <ul className="grid gap-2 sm:grid-cols-2" aria-label="Ready-made rules">
        {(templates ?? []).map((t) => {
          const Glyph = templateGlyph(t)
          return (
            <li key={t.key}>
              <button type="button" data-rule-template={t.key} onClick={() => startEdit(draftFromTemplate(t))}
                className="flex h-full w-full items-start gap-3 rounded-xl bg-raised p-3 text-left shadow-e1 transition-[box-shadow,transform] duration-200 hover:-translate-y-px hover:shadow-e2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:hover:translate-y-0">
                <Tile hue={PROJECTS_HUE} size="lg" className={t.hue === "agent" ? "bg-agent-muted text-agent-ink" : undefined}><Glyph /></Tile>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-ink">{t.name}</span>
                  <span className="mt-0.5 block text-meta text-ink-3">{t.description}</span>
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    )
    footer = (
      <>
        <Button type="button" variant="ghost" onClick={() => setView({ kind: "list" })}>Back</Button>
        <Button type="button" variant="outline" onClick={() => startEdit(blank())}>Start from nothing</Button>
      </>
    )
  } else if (view.kind === "extra" && extra) {
    description = extra.description
    body = (
      <div className="space-y-3">
        {tabs}
        {extra.body}
      </div>
    )
  } else if (view.kind === "history") {
    title = view.ruleId ? `History: ${ruleName(view.ruleId)}` : words.home
    body = (
      <div className="space-y-3">
        {!view.ruleId && tabs}
        <RuleRuns useRuns={runs.use} url={runs.url} ruleId={view.ruleId} ruleName={ruleName} canUndo={runs.canUndo} subjectHref={runs.subjectHref} />
      </div>
    )
    footer = view.ruleId ? <Button type="button" variant="ghost" onClick={() => setView({ kind: "list" })}>Back</Button> : footer
  } else {
    body = (
      <div className="space-y-3">
        {tabs}
        {rules.length === 0 ? (
          <EmptyState icon={Workflow} hue="dusk" title={words.emptyTitle} description={canManage ? words.emptyKeeper : words.emptyReader} />
        ) : (
          <ul className="space-y-2" aria-label="Rules">
            {rules.map((r) => (
              <RuleRow key={r.id} rule={r} names={names} canManage={canManage}
                onToggle={(on) => void toggle(r, on)} onEdit={() => startEdit(draftFromRule(r), r.id)}
                onHistory={() => setView({ kind: "history", ruleId: r.id })} onDelete={() => del(r)} />
            ))}
          </ul>
        )}
      </div>
    )
    if (canManage) {
      footer = (
        <>
          <div className={cn("grid gap-2 sm:contents", templates ? "grid-cols-2" : "grid-cols-1")}>
            <Button type="button" variant="ghost" onClick={onClose}>Close</Button>
            {templates && (
              <Button type="button" variant="outline" className="gap-1.5" disabled={atCap} onClick={() => setView({ kind: "templates" })}>
                <LayoutTemplate className="size-4" /> Ready-made
              </Button>
            )}
          </div>
          <Button type="button" className="gap-1.5" disabled={atCap} onClick={() => startEdit(blank())} title={atCap ? words.cap : undefined}>
            <Plus className="size-4" /> New rule
          </Button>
        </>
      )
    }
  }

  return (
    <ResponsiveDialog title={title} description={description} onClose={onClose} wide focusSelf footer={
      <>
        {problem && view.kind === "edit" && <p role="alert" className="text-xs text-danger-ink sm:mr-auto sm:self-center">{problem}</p>}
        {footer}
      </>
    }>
      <div {...{ [`data-${scope}-rules`]: "" }} className="space-y-3">{body}</div>
    </ResponsiveDialog>
  )
}
