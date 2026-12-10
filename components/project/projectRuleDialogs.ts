// A project's rules and its SLA settings (linear-24 W2), the tools' two
// rule dialogs, in one lazy group: ProjectToolButtons loads both, and warms
// them, through this module alone. The SLA dialog's week editor reaches
// TimeField and date-fns' parse, which the rules dialog's group already does;
// as a group root of its own it gave those a new signature, and the task
// page's editor chunks re-paired around them (tiptap's EditorContent and
// y-prosemirror in three and four copies, w2/SIZE-L24W2H.txt). In the rules
// dialog's group no shared module's signature changes (app/slaLazy.test).
export { default as ProjectRulesDialog } from "@/components/work/rules/ProjectRulesDialog"
export { ProjectSlaDialog } from "@/components/project/ProjectSlaDialog"
// Triage's settings (linear-21 H3) write through the same policies call as the SLAs: the tools and the Triage tab
// open them through ProjectToolButtons' loader, never an import() of their own. The group draws them as
// TriageSheet (linear-21 H4): the settings with the project's people and the rules on arriving work beside them.
export { TriageSheet as TriageSettings } from "@/components/work/triage/TriageSheet"
// A table's automations (#83, rules83): the same dialog and builder on the table's rows. The table page loads them
// through this module too (components/table/lazyParts AutomationsPart). A group of their own reached the builder
// and the forms a second time and re-cut 94 routes' chunks (+94,013 gz whole, REGROUP 217: logs/rules83 at
// 1d96b4612); here only their own modules are new to the group. The page hands in what its core reads (optionsOf).
export { TableRulesDialog } from "@/components/table/rules/TableRulesDialog"
