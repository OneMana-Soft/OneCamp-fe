"use client"

// The AI's dialog in a table's formula editor (claude-sheets-03, gsheets-ai-01),
// code of its own: components/table/FormulaAssist draws the Write with AI and
// Fix with AI buttons in every column menu's formula editor, and asks for this
// file only when one of them is pressed, so a column menu's opening never
// carries the dialog, its sheet or its words. "write" asks in words for a
// formula; "fix" asks, at once and with no words needed, for the formula that
// can't be read to be fixed. The server checks the answer against the table's
// fields and previews it on the first rows (services/tableCalls assistFormula,
// which FormulaAssist calls for it as `ask`, so the call stays beside the check
// that AI is on), telling the model the fields' names and kinds only, never a
// row. The answer
// is offered, never saved: Use puts it in the box, and Save formula saves it as
// one typed. A dialog on a computer, a sheet with its actions pinned at the
// foot on a phone. Shut, it is gone with its state: an answer still on its way
// lands nowhere, and the next opening starts afresh.

import * as React from "react"
import { AlertTriangle } from "@/lib/icons"
import { Button } from "@/components/ui/button"
import { Spark } from "@/components/ui/graphics"
import { ResponsiveDialog } from "@/components/ui/responsive-dialog"
import { highlightFormula, previewWords, type FormulaAt } from "@/components/formula/FormulaEditor"
import type { FormulaWriter } from "@/lib/tables/formulaValue"
import { fieldKeyDown } from "@/lib/keys/ime"
import { apiErrorMessage } from "@/lib/utils/apiError"
import type { FormulaSuggestion } from "@/services/tableCalls"

export type AssistMode = "write" | "fix"

export interface FormulaAssistDialogProps {
  mode: AssistMode
  /** Asks the server's AI, with these words, about the formula in the box now. */
  ask: (words: string) => Promise<FormulaSuggestion>
  at: FormulaAt
  write: FormulaWriter
  onClose: () => void
}

const TITLE: Record<AssistMode, string> = { write: "Write a formula with AI", fix: "Fix this formula with AI" }

export function FormulaAssistDialog({ mode, ask: asking, at, write, onClose }: FormulaAssistDialogProps) {
  const [ask, setAsk] = React.useState("")
  // A fix is asked as the dialog opens: busy from its first frame.
  const [busy, setBusy] = React.useState(mode === "fix")
  const [answer, setAnswer] = React.useState<FormulaSuggestion | null>(null)
  const [failure, setFailure] = React.useState("")
  // An answer to an ask since replaced, or to a dialog since shut, is dropped.
  const latest = React.useRef(0)

  const send = (words: string) => {
    const mine = ++latest.current
    setBusy(true)
    setFailure("")
    setAnswer(null)
    asking(words.trim())
      .then((a) => {
        if (mine === latest.current) setAnswer(a)
      })
      .catch((e) => {
        if (mine === latest.current) setFailure(apiErrorMessage(e, mode === "fix" ? "The AI couldn't fix this formula just now." : "The AI couldn't write a formula just now."))
      })
      .finally(() => {
        if (mine === latest.current) setBusy(false)
      })
  }

  // A fix needs no words: the formula and why it can't be read are the ask,
  // sent as the dialog opens. Once: a development build's second run of the
  // effect on mount would otherwise ask the model twice.
  const fixAsked = React.useRef(false)
  React.useEffect(() => {
    if (mode !== "fix" || fixAsked.current) return
    fixAsked.current = true
    send("")
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const canSend = !busy && (mode === "fix" || ask.trim() !== "")

  return (
    <ResponsiveDialog
      title={TITLE[mode]}
      description="Checked against this table's fields and shown here first: nothing changes until you use it. The AI is told the fields' names and kinds, never the rows."
      onClose={onClose}
      footer={
        <>
          <Button type="button" variant="ghost" size="sm" onClick={onClose}>
            Cancel
          </Button>
          {answer ? (
            <>
              <Button type="button" variant="outline" size="sm" disabled={!canSend} onClick={() => send(ask)}>
                Ask again
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  at.apply(answer.formula)
                  onClose()
                }}
              >
                Use this formula
              </Button>
            </>
          ) : (
            <Button type="button" size="sm" disabled={!canSend} onClick={() => send(ask)}>
              {mode === "fix" ? "Fix formula" : "Write formula"}
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-3" data-formula-assist-dialog="">
        {mode === "fix" ? (
          <div className="space-y-1">
            <p className="whitespace-pre-wrap break-words rounded-lg bg-sunken px-2.5 py-2 font-mono text-ui-sm leading-[21px] text-ink-2">{highlightFormula(at.formula)}</p>
            {at.error ? (
              <p className="flex items-start gap-1.5 text-meta text-danger-ink">
                <AlertTriangle className="mt-px size-3.5 shrink-0" aria-hidden />
                <span>{at.error}</span>
              </p>
            ) : null}
          </div>
        ) : null}
        <label className="block space-y-1">
          <span className="text-meta font-medium text-ink-3">{mode === "fix" ? "Anything it should do differently? (optional)" : "What should it work out?"}</span>
          <textarea
            value={ask}
            onChange={(e) => setAsk(e.target.value)}
            onKeyDown={fieldKeyDown((e) => {
              // Enter asks; Shift+Enter starts a new line.
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault()
                if (canSend) send(ask)
              }
            })}
            rows={2}
            maxLength={1000}
            autoFocus={mode === "write"}
            placeholder={mode === "fix" ? "Round it to two places" : "Each row's share of the total price"}
            className="block w-full resize-none rounded-lg bg-raised px-2.5 py-2 text-ui-sm text-ink shadow-e1 outline-none placeholder:text-ink-3 focus-visible:focus-halo"
          />
        </label>
        <div aria-live="polite" data-formula-suggestion="">
          {busy ? (
            <p className="flex items-center gap-1.5 text-meta text-ink-3">
              <Spark size={12} className="animate-pulse text-agent" />
              {mode === "fix" ? "Fixing…" : "Writing…"}
            </p>
          ) : failure ? (
            <p className="flex items-start gap-1.5 text-meta text-danger-ink">
              <AlertTriangle className="mt-px size-3.5 shrink-0" aria-hidden />
              <span>{failure}</span>
            </p>
          ) : answer ? (
            <div className="space-y-1.5 rounded-lg bg-agent-muted/40 p-2 ring-1 ring-inset ring-line">
              <p className="whitespace-pre-wrap break-words rounded-md bg-raised px-2.5 py-2 font-mono text-ui-sm leading-[21px] text-ink-2 shadow-e1">{highlightFormula(answer.formula)}</p>
              {answer.why ? <p className="text-meta text-ink-2">{answer.why}</p> : null}
              <p className={answer.preview.error ? "text-meta text-danger-ink" : "text-meta text-ink-3"}>{previewWords(answer.preview, write)}</p>
            </div>
          ) : null}
        </div>
      </div>
    </ResponsiveDialog>
  )
}
