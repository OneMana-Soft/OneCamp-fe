// The tables area's rules slice (#83, rules83): a table's rules and their runs, read and kept from its
// Automations dialog's chunk (hooks/useTableRules), never the page's first screen. A slice of its own
// (services/endpoints/<area>.<slice>.ts, V-305): TablesGet and TablesPost load with every table route's first
// screen, and these only where they're used.
export enum TableRulesRoutes {
  /**
   * Append /{id}/rules: GET the table's rules, POST a new one; /{id}/rules/{rule} saves one, /active turns it
   * on or off, /delete deletes it; GET /{id}/rules/runs?rule=&before= is what they did, newest first.
   */
  TableRules = "/tables",
}
