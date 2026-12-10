"use client"

import * as React from "react"
import type { RecoveredEdits } from "@/hooks/useCollaborationProvider"
import { useConfirm } from "@/hooks/useConfirm"
import { cn } from "@/lib/utils/helpers/cn"

/**
 * Edits this tab made that the server never confirmed, kept when the tab had
 * to drop its copy of the doc because the doc changed underneath it (restored,
 * or rewritten, while the tab was away). Merging the two copies would have put
 * every block in twice, so the edits are offered here instead, to copy back by
 * hand. Non-blocking: the doc is live and editable above it.
 *
 * Nothing else keeps them (UX review A19): a copy the browser refuses says so
 * in the banner's own sentence, where the text then shows, selected, to copy
 * by hand (a toast in the screen's corner pointed "below" from far off,
 * DESIGN-REVIEWER-4), and Dismiss before any copy asks first. What it copied
 * and the text shown by hand are this recovery's: a newer one (the doc changed
 * again, collabSession's freshCopy) is not copied yet, and its Dismiss asks.
 *
 * On a phone the sentence takes the row and the buttons wrap under it, each
 * with a finger's reach (app/phone.css F3).
 *
 * Its own chunk (LazyRecoveredEditsBanner): a doc's first load never carries
 * it.
 */
export function RecoveredEditsBanner({ recovered, onDismiss, className }: { recovered: RecoveredEdits; onDismiss: (at: number) => void; className?: string }) {
  // The recovery (its time) each was for: a newer one starts uncopied.
  const [copiedAt, setCopiedAt] = React.useState<number | null>(null)
  const [byHandAt, setByHandAt] = React.useState<number | null>(null)
  const copied = copiedAt === recovered.at
  const byHand = byHandAt === recovered.at
  const confirm = useConfirm()
  // The text to copy by hand, selected and focused once as it shows, so the keyboard's copy takes it at once.
  const selected = React.useCallback((el: HTMLTextAreaElement | null) => {
    el?.focus()
    el?.select()
  }, [])
  const copy = async () => {
    try {
      if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
        await navigator.clipboard.write([
          new ClipboardItem({
            "text/html": new Blob([recovered.html], { type: "text/html" }),
            "text/plain": new Blob([recovered.text], { type: "text/plain" }),
          }),
        ])
      } else {
        await navigator.clipboard.writeText(recovered.text)
      }
      setCopiedAt(recovered.at)
    } catch {
      setCopiedAt(null)
      setByHandAt(recovered.at)
    }
  }
  // The yes drops what it asked about, this recovery (its `at`): edits that
  // joined it while the ask was open are a newer one, never offered, and stay
  // (collabSession's dismissRecovered, CODE-REVIEWER-895).
  const dismiss = () => {
    const at = recovered.at
    if (copied) onDismiss(at)
    else
      confirm({
        title: "Discard your recovered edits?",
        description: "They were never added to the doc, and nothing else keeps them. Copy them first to put them back.",
        confirmText: "Discard recovered edits",
        cancelText: "Keep them",
        destructive: true,
        onConfirm: () => onDismiss(at),
      })
  }
  const btn = "h-6 shrink-0 rounded-[6px] px-2 text-2xs font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
  return (
    <div
      role="status"
      aria-live="polite"
      data-recovered-edits=""
      className={cn("mx-5 my-2 flex flex-wrap items-center gap-3 rounded-[12px] bg-raised px-3.5 py-2 text-ui-sm text-ink shadow-e1", className)}
    >
      <span className="min-w-0 flex-[1_1_16rem]">
        This doc changed while you were away, so your unsaved edits weren&apos;t added to it.{" "}
        {byHand ? "Your browser didn't let us copy them. They're selected below: copy them from there." : "Copy them to put them back."}
      </span>
      <button type="button" data-touch-target="" onClick={copy} className={cn(btn, "bg-brand text-brand-foreground shadow-primary")}>
        {copied ? "Copied" : "Copy your edits"}
      </button>
      <button type="button" data-touch-target="" onClick={dismiss} className={cn(btn, "text-ink-3 hover:text-ink")}>
        Dismiss
      </button>
      {byHand && (
        <textarea
          readOnly
          aria-label="Your recovered edits"
          value={recovered.text}
          ref={selected}
          rows={4}
          data-recovered-text=""
          className="field-surface basis-full resize-none rounded-[8px] px-2.5 py-1.5 text-ui-sm text-ink outline-none focus-visible:outline-2 focus-visible:outline-brand"
        />
      )}
    </div>
  )
}
