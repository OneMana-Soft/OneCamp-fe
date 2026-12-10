"use client"

import { useMemo } from "react"
import { useTableRules } from "@/hooks/useTableRules"
import { useRuleRuns } from "@/hooks/useRuleRuns"
import { ruleCatalogue } from "@/lib/tables/ruleCatalogue"
import { rowBlankDraft } from "@/lib/rules/rows"
import type { RuleNames } from "@/lib/rules/sentence"
import type { FieldOption, TableField } from "@/services/tableService"
import { RuleBuilder } from "@/components/work/rules/RuleBuilder"
import { RulesDialog } from "@/components/work/rules/RulesDialog"

/** The most rules a table has (business/Workflow MaxRulesPerTable). */
const MAX_RULES = 50

/**
 * A table's automations (#83, rules83; airtable-09): the project's rules
 * dialog (RulesDialog) and its one builder on the table's rows. When a row is
 * added or changes, if its cells say so, set cells of it, as the rule's
 * owner. Everyone who opens the table sees the rules and what they did; its
 * owner and admins (the bundle's can_manage, which the server checks again on
 * every call) make, change, switch and delete them. It loads in the project's
 * rule dialogs' group (components/project/projectRuleDialogs, through
 * components/table/lazyParts AutomationsPart): the page hands it the table's
 * fields, whether the reader keeps it, and services/tableService's optionsOf,
 * so the group reaches none of the table's core.
 */
export function TableRulesDialog({ tableId, fields, optionsOf, canManage, onClose }: {
  tableId: string
  fields: TableField[]
  optionsOf: (f: TableField) => FieldOption[]
  canManage: boolean
  onClose: () => void
}) {
  const { rules, error, isLoading, save, setActive, remove, refresh, url } = useTableRules(tableId)
  const catalogue = useMemo(() => ruleCatalogue(fields, optionsOf), [fields, optionsOf])
  const names: RuleNames = useMemo(() => {
    const byField = new Map(catalogue.fields.map((f) => [f.id, f.name]))
    return { field: (id) => byField.get(id) }
  }, [catalogue])
  const list = rules ?? []
  // Opened by a link's ?rules=1 (the notice a paused rule's owner gets): closed, the address asks no more.
  // A null state, not the router's own: Next's replaceState skips a state it wrote (__NA), and then the page's
  // useSearchParams would still say rules=1 and keep the dialog open.
  const close = () => {
    const url = new URL(window.location.href)
    if (url.searchParams.has("rules")) {
      url.searchParams.delete("rules")
      window.history.replaceState(null, "", url)
    }
    onClose()
  }

  return (
    <RulesDialog
      scope="table"
      onClose={close}
      rules={list}
      count={list.length}
      max={MAX_RULES}
      ready={!!rules}
      isLoading={isLoading}
      error={error}
      refresh={refresh}
      canManage={canManage}
      save={save}
      setActive={setActive}
      remove={remove}
      names={names}
      blank={() => rowBlankDraft(catalogue)}
      builder={(edit) => <RuleBuilder {...edit} catalogue={catalogue} statuses={[]} people={[]} names={names} />}
      // A run is about a row: it opens in the table's record.
      runs={{ use: useRuleRuns, url, canUndo: false, subjectHref: (row) => `/app/tables/${tableId}?row=${encodeURIComponent(row)}` }}
      words={{
        title: "Automations",
        home: "Automations",
        description: "Rules that keep the table up to date: when a row is added or changes, and its cells say so, the table fills in the rest.",
        subject: "this table's automations",
        emptyTitle: "No automations yet",
        emptyReader: "The table's owner and admins make its automations. They'll show here, with what each did.",
        emptyKeeper: "Make one: when a row is added or changes, set its status, tick a box or stamp a date. They run on every plan, as you.",
        cap: `A table has at most ${MAX_RULES} rules`,
      }}
    />
  )
}
