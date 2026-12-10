import { readFileSync } from "node:fs"
import ts from "typescript"

import { sourceFiles } from "@/lib/testing/sourceFiles"

// The settings rows the app draws (components/ui/settingsSection's SwitchRow
// and SettingRow), read from the source: for lib/settingsFields.test.ts, which
// holds the field index to them by their words, and lib/settingsFieldsGuard,
// which holds it to them by the id their control carries.

/** Rows in files no settings place shows: dialogs a card opens, a doc's publish panel, an event's form. */
export const NOT_A_PLACE: Record<string, string> = {
  "components/admin/ArchiveEditPolicyDialog.tsx": "a dialog Archive opens; its card is the hit",
  "components/admin/SlackImportPlanDialog.tsx": "the Slack import's plan, a dialog of one import",
  "components/guest/PublishSection.tsx": "a doc's own publish panel, not Settings",
  "components/calendar/form/eventForm.tsx": "an event's own form (All day), not Settings",
  "components/table/fields/KindSettings.tsx": "a table field's own settings, in its column's menu, not Settings",
  "components/livekit/YourRoom.tsx": "a member's own room, its page under Calls (/app/meet/room), not Settings",
}

export interface SettingRowInSource {
  kind: "SwitchRow" | "SettingRow"
  /** From the repo's root. */
  file: string
  /** The words it shows, when they are words. */
  label: string | null
  /** The id its control carries (a SwitchRow's `id`, a SettingRow's `controlId`), when it is words. */
  id: string | null
}

/** The file's own top-level `const NAME = "words"`, so a row's `label={LABEL}` reads as its words. */
function constWords(sf: ts.SourceFile): Map<string, string> {
  const out = new Map<string, string>()
  for (const statement of sf.statements) {
    if (!ts.isVariableStatement(statement) || !(statement.declarationList.flags & ts.NodeFlags.Const)) continue
    for (const d of statement.declarationList.declarations) {
      if (ts.isIdentifier(d.name) && d.initializer && (ts.isStringLiteral(d.initializer) || ts.isNoSubstitutionTemplateLiteral(d.initializer))) {
        out.set(d.name.text, d.initializer.text)
      }
    }
  }
  return out
}

/** Every SwitchRow and SettingRow under components/ and app/ (tests passed over), its label and its control's id when they are words. */
export function settingRows(): SettingRowInSource[] {
  const out: SettingRowInSource[] = []
  for (const file of sourceFiles(["components", "app"], /\.tsx$/)) {
    const text = readFileSync(file, "utf8")
    if (!/<(SwitchRow|SettingRow)\b/.test(text)) continue
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
    const consts = constWords(sf)
    const visit = (node: ts.Node) => {
      if ((ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) && ["SwitchRow", "SettingRow"].includes(node.tagName.getText(sf))) {
        const literal = (name: string) => {
          const a = node.attributes.properties.find((p): p is ts.JsxAttribute => ts.isJsxAttribute(p) && p.name.getText(sf) === name)
          const init = a?.initializer
          if (!init) return null
          if (ts.isStringLiteral(init)) return init.text
          const e = ts.isJsxExpression(init) ? init.expression : undefined
          if (e && ts.isIdentifier(e)) return consts.get(e.text) ?? null
          return e && (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) ? e.text : null
        }
        const kind = node.tagName.getText(sf) as SettingRowInSource["kind"]
        out.push({ kind, file, label: literal("label"), id: literal(kind === "SwitchRow" ? "id" : "controlId") })
      }
      ts.forEachChild(node, visit)
    }
    visit(sf)
  }
  return out
}
