"use client"

import { useMemo } from "react"
import { BadgeCheck } from "@/lib/icons"
import { useFetch } from "@/hooks/useFetch"
import { useProjectRules, useRuleRuns } from "@/hooks/useProjectRules"
import { useProjectStatuses } from "@/hooks/useProjectStatuses"
import { GetEndpointUrl } from "@/services/endPoints"
import { useProjectForms } from "@/hooks/useProjectForms"
import { displayNameOf } from "@/lib/personName"
import { ARRIVES, BLANK_DRAFT, arrivalDraft } from "@/lib/rules/draft"
import type { RuleNames } from "@/lib/rules/sentence"
import type { Rule } from "@/lib/rules/types"
import type { ProjectInfoRawInterface } from "@/types/project"
import type { UserProfileDataInterface } from "@/types/user"
import { listOf } from "@/lib/utils/listOf"
import { RuleBuilder, type Person } from "./RuleBuilder"
import { RulesDialog } from "./RulesDialog"
import { StatusRulesPanel } from "@/components/work/approvals/StatusRulesPanel"

/**
 * A project's rules (package 9 R1): work that runs itself. Every member sees
 * the rules and what they did; the project's admins make and change them.
 * The one rules dialog (RulesDialog, which a table's automations share) on
 * the project's rules, people, statuses and forms, with its ready-made rules
 * and its Statuses tab.
 */
/**
 * A project's rules. With arrival (linear-21 H4, opened from the triage settings) it is the same
 * dialog on the rules about work arriving in triage: those alone listed, and a new one starts on
 * task_arrived (none of the ready-made rules hear it). The cap stays the project's.
 */
export function ProjectRulesDialog({ projectId, onClose, arrival = false }: { projectId: string; onClose: () => void; arrival?: boolean }) {
  const { payload, error, isLoading, save, setActive, remove, refresh, url } = useProjectRules(projectId)
  const { options: statuses } = useProjectStatuses(projectId)
  const members = useFetch<ProjectInfoRawInterface>(`${GetEndpointUrl.GetProjectMembers}/${projectId}`, undefined, { revalidateOnFocus: false })

  // The project's people, then its AI teammates: a rule may give one work,
  // which starts it, but never tells one or reads one in a condition.
  const people: Person[] = useMemo(() => {
    const seen = new Set<string>()
    const all = (members.data?.data?.project_members ?? []).filter((u) => u.user_uuid && !seen.has(u.user_uuid) && seen.add(u.user_uuid))
    const person = (u: (typeof all)[number]) => ({ id: u.user_uuid, name: displayNameOf(u) || "A member", agent: !!u.is_bot || undefined })
    return [...all.filter((u) => !u.is_bot).map(person), ...all.filter((u) => u.is_bot).map(person)]
  }, [members.data])
  // The workspace's AI teammates a rule may ask, besides OneCamp AI: asked for
  // only where the build has AI.
  const teammates = useFetch<{ data: UserProfileDataInterface[] }>(payload?.agents ? GetEndpointUrl.GetDMableAITargets : "", undefined, { revalidateOnFocus: false })
  const agentChoices: Person[] = useMemo(
    () => (teammates.data?.data ?? []).filter((u) => u.user_uuid).map((u) => ({ id: u.user_uuid, name: displayNameOf(u) || "An agent", agent: true })),
    [teammates.data],
  )
  // The project's forms, which a rule can run on (package 9 R4): those that
  // make tasks, as a form that adds table rows has no task to run on (R4b).
  const { forms } = useProjectForms(projectId)
  const taskForms = useMemo(() => forms.filter((f) => !f.target_table), [forms])
  const names: RuleNames = useMemo(() => {
    const byStatus = new Map(statuses.map((s) => [s.value, s.label]))
    const byPerson = new Map(people.map((p) => [p.id, p.name]))
    const byAgent = new Map(agentChoices.map((g) => [g.id, g.name]))
    const byForm = new Map(forms.map((f) => [f.id, f.title]))
    return { status: (v) => byStatus.get(v), person: (id) => byPerson.get(id), agent: (id) => byAgent.get(id) ?? byPerson.get(id), form: (id) => byForm.get(id) }
  }, [statuses, people, agentChoices, forms])

  const all = listOf<Rule>(payload?.rules)
  const canManage = !!payload?.can_manage

  return (
    <RulesDialog
      scope="project"
      onClose={onClose}
      rules={arrival ? all.filter((r) => r.trigger_type === ARRIVES) : all}
      count={all.length}
      max={payload?.max ?? 50}
      ready={!!payload}
      isLoading={isLoading}
      error={error}
      refresh={refresh}
      canManage={canManage}
      save={save}
      setActive={setActive}
      remove={remove}
      names={names}
      blank={() => (arrival ? arrivalDraft() : { ...BLANK_DRAFT })}
      builder={(edit) => (
        <RuleBuilder {...edit} statuses={statuses} people={people} names={names} agents={!!payload?.agents} agentChoices={agentChoices} forms={taskForms} />
      )}
      runs={{ use: useRuleRuns, url, canUndo: true }}
      templates={arrival ? undefined : payload?.templates}
      extra={{
        label: "Statuses",
        icon: BadgeCheck,
        description: "What moving a task into each status takes: who may, what it must have, who approves. It holds on the board, the list, the API and in rules.",
        body: <StatusRulesPanel projectId={projectId} statuses={statuses} people={people.filter((p) => !p.agent)} />,
      }}
      words={{
        title: arrival ? "Rules on arrival" : "Rules",
        home: "Rules",
        description: arrival
          ? "What comes to wait in triage is decided as it arrives: by the door it came in by, accepted into a status or declined with a reason."
          : "Work that runs itself: when something happens to a task, a form is sent, on a schedule or as a due date nears, the project does the next step.",
        subject: "this project's rules",
        emptyTitle: arrival ? "No rules on arrival yet" : "No rules yet",
        emptyReader: "The project's admins make its rules. They'll show here.",
        emptyKeeper: arrival
          ? "Decide work as it arrives: by the door it came in by, accept it into a status or decline it with a reason, and give it to whoever is on duty."
          : "Start from a ready-made rule: share work out, set dates, tell people. They run on every plan, as often as you need.",
        cap: "A project has at most 50 rules",
      }}
    />
  )
}

// The project toolbar loads it as a chunk of its own.
export default ProjectRulesDialog
