import type { Editor } from "@tiptap/core"
import { TextSelection } from "@tiptap/pm/state"

// mediaLink comes with this key, not with the converter: the converter's chunks
// were cut for the doc's smart paste, whose parent always holds mediaLink (the
// links-media chunk), and a message box's parent does not. With it here the
// press loads those same chunks; without it each box's context cut its own copy
// of the converter's (slack-11: 3 new groups, 10 modules gained a copy). An
// import alone is dropped (the module has no side effects), so it is exported:
// text.ts loads this module whole, and so takes it in (applyMarkdownChunk.test).
export { mediaLinkOf } from "@/lib/codec/mediaLink"

/**
 * Slack's Ctrl/⌘+Shift+F ("Apply markdown formatting") in a message box
 * (blocks/text.ts slackKeys): the chosen text, or all of the box's with none
 * chosen, read as Markdown by the paste's converter (markdownBlocks, fetched
 * the first time) and put back formatted. Only plain text is read: text that
 * holds a mention, an emoji or a file is left as it is, as converting it would
 * lose them. False when there is nothing to read (the key, which loads this on
 * the press, has taken it by then unless the box is empty).
 */
export function applyMarkdown(editor: Editor): boolean {
  const { state } = editor
  const { selection } = state
  const [from, to] = selection.empty ? [0, state.doc.content.size] : [selection.from, selection.to]
  const literal = state.doc.textBetween(from, to, "\n")
  if (!editor.isEditable || !literal.trim()) return false
  let plain = true
  state.doc.nodesBetween(from, to, (n) => {
    if (n.isInline && !n.isText) plain = false
    return plain
  })
  if (!plain) return false
  const before = state.doc
  void import("./markdownBlocks")
    .then(({ blocksFromMarkdown }) => {
      // Typed into since the press: left as it is.
      if (editor.isDestroyed || editor.state.doc !== before) return
      const nodes = blocksFromMarkdown(literal).blocks.map((j) => editor.schema.nodeFromJSON(j))
      if (!nodes.length) return
      const $s = before.resolve(from)
      const $e = before.resolve(to)
      const a = $s.parent.isTextblock && $s.parentOffset === 0 ? $s.before() : from
      const b = $e.parent.isTextblock && $e.parentOffset === $e.parent.content.size ? $e.after() : to
      const tr = editor.state.tr.replaceWith(a, b, nodes)
      tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(tr.mapping.map(b, 1), tr.doc.content.size)), -1))
      editor.view.dispatch(tr.scrollIntoView())
    })
    .catch(() => {
      // A block the box can't hold (the converter reads a doc's), or no network: the text stays as it was.
    })
  return true
}
