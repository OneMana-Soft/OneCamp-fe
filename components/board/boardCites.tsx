// The notes an AI answer names (Ask's "From" cites and "Checked" beside a decline, Write this up's rows): a leaf, React
// only, so a lazy chunk that shows them (boardWriteUp) never imports boardAIAsk and with it the board's shared core
// (Turbopack regroups it). The board's one chip rendering: every row of notes is drawn here.

/** A note an answer names, in the words it was sent with. */
type Note = { id: string; text: string }

/**
 * The notes an answer names, under a label ("From" its cites, or "Checked" beside a decline): a press selects one.
 * The words truncate in the span, never the chip: a chip that clips its overflow clips its finger's reach (phone.css F3).
 */
export function NoteChips({ label, notes, show }: { label: string; notes: readonly Note[]; show: (id: string) => void }) {
  if (!notes.length) return null
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5" data-touch-group="24" data-board-ai-notes={label}>
      <span className="text-2xs text-ink-3">{label}</span>
      {notes.map((c) => (
        <button
          key={c.id}
          type="button"
          data-touch-target=""
          data-board-cite=""
          onClick={() => show(c.id)}
          title="Select it on the board"
          className="inline-flex h-6 max-w-[12rem] items-center rounded-md bg-agent-muted px-2 text-2xs font-medium text-agent-ink hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        >
          <span className="truncate">{c.text}</span>
        </button>
      ))}
    </div>
  )
}
