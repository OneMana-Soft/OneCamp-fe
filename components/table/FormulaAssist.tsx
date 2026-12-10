"use client"

// The AI's help in a table's formula editor (claude-sheets-03, gsheets-ai-01):
// "Write with AI" asks in words for a formula; "Fix with AI", shown while the
// formula can't be read, asks for it to be fixed. The server checks the
// answer against the table's fields and previews it on the first rows
// (services/tableCalls assistFormula), telling the model the fields' names
// and kinds only, never a row. The answer is offered, never saved: Use puts
// it in the box, and Save formula saves it as one typed. A dialog on a
// computer, a sheet with its actions pinned at the foot on a phone.
// The table's editor draws it for a manager where AI is on
// (components/table/FormulaEditor); a task's editor never does.
// Every column menu's formula editor draws the two buttons, so this file is
// the buttons alone: the dialog, its sheet and its words are code of their
// own (components/table/FormulaAssistDialog), asked for by the press that
// opens it, never by a column menu's opening.

import * as React from "react"
import { AlertTriangle } from "@/lib/icons"
import { Spark } from "@/components/ui/graphics"
import type { FormulaAt } from "@/components/formula/FormulaEditor"
import type { FormulaWriter } from "@/lib/tables/formulaValue"
import { useAIAvailable } from "@/hooks/useClientConfig"
import { lazyPart } from "@/lib/lazy/lazyPart"
import { assistFormula } from "@/services/tableCalls"
import type { AssistMode, FormulaAssistDialogProps } from "@/components/table/FormulaAssistDialog"

const PILL =
  "inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-meta font-medium text-ink-2 transition-colors hover:bg-agent-muted hover:text-ink focus-visible:outline-none focus-visible:focus-halo"

/** Under the buttons while the dialog's code comes: a moment, the first time. */
function Opening() {
  return (
    <p className="flex items-center gap-1.5 text-meta text-ink-3" role="status">
      <Spark size={12} className="animate-pulse text-agent" />
      Opening…
    </p>
  )
}

/** Under the buttons when the dialog's code couldn't come (offline): says so, with a way to try again. */
function OpenFailed({ retry, onClose }: FormulaAssistDialogProps & { retry: () => void }) {
  return (
    <p className="flex flex-wrap items-center gap-1.5 text-meta text-danger-ink" role="alert">
      <AlertTriangle className="size-3.5 shrink-0" aria-hidden />
      The AI couldn&apos;t open just now.
      <button type="button" onClick={retry} className={PILL}>
        Try again
      </button>
      <button type="button" onClick={onClose} className={PILL}>
        Dismiss
      </button>
    </p>
  )
}

const Dialog = lazyPart<FormulaAssistDialogProps>(() => import("@/components/table/FormulaAssistDialog").then((m) => m.FormulaAssistDialog), {
  placeholder: Opening,
  failed: OpenFailed,
})

export function FormulaAssist({ tableId, fieldId, at, write }: { tableId: string; fieldId?: string; at: FormulaAt; write: FormulaWriter }) {
  // Only where AI is on: with it off, or on the edition without it, a click could only fail.
  const ai = useAIAvailable()
  const [mode, setMode] = React.useState<AssistMode | null>(null)
  const open = (m: AssistMode) => {
    // The dialog's code is asked for by the press itself, before React draws a thing.
    void Dialog.warm()
    setMode(m)
  }
  const close = React.useCallback(() => setMode(null), [])
  // What the dialog asks with: the server's AI, about the formula in the box as it is when asked.
  const ask = (words: string) => assistFormula(tableId, words, at.formula, fieldId)
  if (!ai) return null

  return (
    <>
      <div className="flex flex-wrap items-center gap-1" data-formula-assist="">
        <button type="button" onClick={() => open("write")} className={PILL}>
          <Spark size={12} className="text-agent" />
          Write with AI
        </button>
        {at.error ? (
          <button type="button" onClick={() => open("fix")} className={PILL}>
            <Spark size={12} className="text-agent" />
            Fix with AI
          </button>
        ) : null}
      </div>
      {mode ? <Dialog.Part mode={mode} ask={ask} at={at} write={write} onClose={close} /> : null}
    </>
  )
}
