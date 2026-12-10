"use client"

/**
 * Filter with AI (jira-13, linear-31; the AI edition only): the words in the
 * field become query text (POST /ai/query/from-words), written into the
 * field, where its filters show as chips the person reads and edits like any
 * other before the next search. The server builds the text as the reader: a
 * name they can't open never comes back, and words it couldn't turn into
 * filters stay as typed, which a toast says. Nothing is searched here.
 *
 * A part of the page's one lazy chunk (components/search/searchPageParts);
 * the page draws it only when the workspace's AI is on, so the edition
 * without AI shows nothing new. The text is read when pressed (textNow), so
 * a key doesn't redraw it (fluid-13).
 */
import * as React from "react"
import axiosInstance from "@/lib/axiosInstance"
import { Spark } from "@/components/ui/graphics/motifs"
import { Button } from "@/components/ui/button"
import { toast } from "@/hooks/use-toast"

/** Where words become query text (business/AI queryFromWords). */
export const AI_FILTER_PATH = "/ai/query/from-words"

/** The server's own words for a refusal (AI off, asked too often), else a plain line. */
function failure(e: unknown): string {
  const msg = (e as { response?: { data?: { msg?: unknown } } })?.response?.data?.msg
  return typeof msg === "string" && msg ? msg : "OneCamp AI couldn't be reached. Try again in a moment."
}

export function AIFilter({ runs, textNow, onText }: {
  /** The field holds enough to turn into filters. */
  runs: boolean
  textNow: () => string
  /** Writes the text into the field (the page's filter chips' own writer). */
  onText: (text: string) => void
}) {
  const [busy, setBusy] = React.useState(false)
  if (!runs) return null
  const onClick = async () => {
    if (busy) return
    const words = textNow().trim()
    setBusy(true)
    try {
      const res = await axiosInstance.post(AI_FILTER_PATH, { words }, { suppressErrorToast: true })
      const { text, used } = (res.data?.data ?? {}) as { text?: unknown; used?: unknown }
      // Typed on while it was asked: what is in the field now stays.
      if (textNow().trim() !== words) return
      if (used === true && typeof text === "string" && text.trim()) onText(text.trim())
      else toast({ title: "No filters in those words", description: "They're searched as you typed them." })
    } catch (e) {
      toast({ variant: "destructive", title: failure(e) })
    } finally {
      setBusy(false)
    }
  }
  return (
    <Button
      type="button"
      variant="ghost"
      size="xs"
      data-ai-filter=""
      // Its own action runs: Button's busy blocks a second press and turns in
      // the spark's place, as every busy Button does (app/interaction.css).
      busy={busy}
      onClick={() => void onClick()}
      aria-label="Filter with AI"
      title="Turn these words into filters"
      className="gap-1 text-ink-2"
    >
      <Spark size={14} className="text-agent" />
      {/* On a phone the sparkle alone: the row stays one line. */}
      <span className="max-sm:hidden">Filter with AI</span>
    </Button>
  )
}
