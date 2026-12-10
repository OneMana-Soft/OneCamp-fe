"use client"

import * as React from 'react'
import { createPortal } from 'react-dom'
import { useRouter } from 'next/navigation'
import { getMarkRange, type Editor } from '@tiptap/core'
import type { Transaction } from '@tiptap/pm/state'
import { StepMap, type Mappable } from '@tiptap/pm/transform'
import { isSafeHref } from '@/lib/utils/safeHref'
import { useSheetMode } from '@/components/ui/overlayMode'
import { docKeymapOf } from '../../extensions/doc-keymap/storage'
import { LinkEditBlock } from './link-edit-block'
import { LinkPopoverBlock } from './link-popover-block'
import type { LinkSelectionEvent } from './linkSelection'

type Target = { from: number; to: number; href: string }

/** How long a pointer rests on a link before its bar shows (small-details L6), and the grace to reach the bar. */
const HOVER_MS = 300
const LEAVE_MS = 250

/** The link around a position, if there is one. */
function linkAt(editor: Editor, pos: number): Target | null {
  const type = editor.state.schema.marks.link
  if (!type) return null
  const $pos = editor.state.doc.resolve(Math.min(Math.max(pos, 0), editor.state.doc.content.size))
  const range = getMarkRange($pos, type)
  if (!range) return null
  const href = editor.state.doc.nodeAt(range.from)?.marks.find((m) => m.type === type)?.attrs.href
  return typeof href === 'string' && href ? { from: range.from, to: range.to, href } : null
}

/** The paste menu (smart-paste) is open over a link just pasted: it speaks for that link, so the bar waits. */
const pasteMenuOpen = (editor: Editor) =>
  !!editor.state.plugins.find((p) => String((p as unknown as { key: string }).key).startsWith('smartPaste$'))?.getState(editor.state)

/**
 * How a change moved the text. A co-editor's change in a shared doc comes as
 * ONE replace of the whole doc (y-prosemirror's sync plugin), which maps every
 * place inside it to the doc's ends, so the form closed on any co-editor's
 * change and lost what was typed in it (CODE-REVIEWER-889). Such a change is
 * mapped by what really changed: from where the two docs first differ to where
 * they last do.
 */
function mappingOf(tr: Transaction): Mappable {
  const was = tr.before.content
  let whole = false
  if (tr.mapping.maps.length === 1) tr.mapping.maps[0].forEach((from, to) => (whole = from === 0 && to === was.size))
  if (!whole) return tr.mapping
  const start = was.findDiffStart(tr.doc.content)
  if (start == null) return StepMap.empty
  let { a: endA, b: endB } = was.findDiffEnd(tr.doc.content)!
  // Text repeated around the change lets the ends run back past the start.
  const overlap = start - Math.min(endA, endB)
  if (overlap > 0) {
    endA += overlap
    endB += overlap
  }
  return new StepMap([start, endA - start, endB - start])
}

/**
 * A target where a change to the text put it: a co-editor typing above moves
 * it, and text typed at either end stays outside it. Null once its text is
 * gone. Unchanged (the same object) when the change didn't move it.
 */
export function mapTarget(t: Target | null, tr: Transaction): Target | null {
  if (!t || !tr.docChanged) return t
  const m = mappingOf(tr)
  if (t.from === t.to) {
    const at = m.map(t.from, -1)
    return at === t.from ? t : { ...t, from: at, to: at }
  }
  const from = m.map(t.from, 1)
  const to = m.map(t.to, -1)
  if (to <= from) return null
  return from === t.from && to === t.to ? t : { ...t, from, to }
}

/** The box the editor scrolls in: its nearest scrolling ancestor, or the window's. */
function scrollBoxOf(el: Element): DOMRect | { top: number; bottom: number } {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const { overflowY } = getComputedStyle(p)
    if (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') return p.getBoundingClientRect()
  }
  return { top: 0, bottom: window.innerHeight }
}

/**
 * Where the bar is drawn: in the dialog the text is in (the panel's sheet over
 * a narrow window, a dialog), as a part of it, else on the page. A modal's
 * page behind takes no pointer and gives the focus back to the modal, so on
 * the page the bar showed over the sheet and no press or key reached it. Not
 * in one that moves what's fixed inside it (a transform or will-change on it
 * or above it: a drawer, a popover's box): the bar's place is the screen's.
 */
function hostOf(el: HTMLElement): HTMLElement {
  const dialog = el.closest<HTMLElement>('[role="dialog"], [role="alertdialog"]')
  for (let p = dialog; p && p !== document.body; p = p.parentElement) {
    // A style a page doesn't draw reads "" (a test's page): no transform.
    const { transform, willChange } = getComputedStyle(p)
    if ((transform && transform !== 'none') || String(willChange).includes('transform')) return document.body
  }
  return dialog ?? document.body
}

/**
 * Under the link's line, or over it near the bottom of what's visible; nowhere
 * when it can't be measured. Its left keeps all of the bar's `width` (as drawn;
 * 0 before it is) 8 px inside the screen. Hidden, though kept (a form keeps
 * what was typed), while the link is scrolled out of the box the editor
 * scrolls in: it floated over the page's header and tab strip.
 */
function placeOf(editor: Editor, t: Target, width: number): React.CSSProperties | null {
  let a: { left: number; top: number }, b: { bottom: number }
  try {
    a = editor.view.coordsAtPos(t.from)
    b = editor.view.coordsAtPos(t.to)
  } catch {
    return null
  }
  // A link with no height was never laid out (an editor not drawn, or a test's
  // page with no layout): nothing says it is scrolled away, so it isn't hidden.
  const box = scrollBoxOf(editor.view.dom)
  const out = b.bottom > a.top && (b.bottom <= box.top || a.top >= box.bottom)
  const left = Math.max(8, Math.min(a.left, window.innerWidth - 8 - (width || 332)))
  const at: React.CSSProperties = b.bottom + 180 > window.innerHeight ? { position: 'fixed', left, bottom: window.innerHeight - a.top + 6 } : { position: 'fixed', left, top: b.bottom + 6 }
  return out ? { ...at, visibility: 'hidden' } : at
}

/**
 * The link bar, loaded the first time a link is met (link-bubble-menu.tsx):
 * - with the caret in a link, in text being edited (N48), and on ⌘K;
 * - after a pointer rests 300 ms on any link, for readers too (L6), who get
 *   Open and Copy only.
 * It opens the link (the app's own in the app), edits it in a form with Save
 * and Cancel, copies it, or removes it. Escape closes it and gives the text
 * the focus back. A selection is the selection bar's, so the bar waits.
 * On a phone the form is the house sheet (link-edit-block), not a card here.
 */
export default function LinkBar({ editor, hide, openEdit }: { editor: Editor; hide?: boolean; openEdit: { current: boolean | 'selection' } }) {
  const router = useRouter()
  const [caret, setCaret] = React.useState<Target | null>(null)
  const [hover, setHover] = React.useState<Target | null>(null)
  const [editing, setEditing] = React.useState<Target | null>(null)
  const [dismissed, setDismissed] = React.useState<string | null>(null)
  const [pasting, setPasting] = React.useState(false)
  const [, setTick] = React.useState(0)
  const timers = React.useRef<{ over?: number; leave?: number }>({})
  const inBar = React.useRef(false)
  // The phone rule (components/ui/overlayMode): the form is a sheet there.
  const sheet = useSheetMode()
  // The bar's width as drawn: it changes with the link, the form, and a
  // finger's 44 px items (app/phone.css F3c), so the clamp keeps all of it on
  // the screen. Read before paint, so a moved bar never shows where it was.
  const bar = React.useRef<HTMLDivElement>(null)
  const [width, setWidth] = React.useState(0)
  React.useLayoutEffect(() => {
    const w = bar.current?.offsetWidth ?? 0
    if (w && w !== width) setWidth(w)
  })

  const caretLink = React.useCallback((): Target | null => {
    const { selection } = editor.state
    return editor.isEditable && selection.empty ? linkAt(editor, selection.from) : null
  }, [editor])

  // The caret's link, as the selection moves or the text changes, and
  // whether the paste menu is open (it opens and closes with no change). The
  // link hovered and the one in the form move with the text (mapTarget): a
  // co-editor typing above an open form made Save write over their words.
  React.useEffect(() => {
    const update = (e?: { transaction: Transaction }) => {
      const t = caretLink()
      // Out of a link, an Escape is forgotten: the next visit shows the bar again.
      if (!t) setDismissed(null)
      setCaret((prev) => (prev && t && prev.from === t.from && prev.to === t.to && prev.href === t.href ? prev : t))
      setPasting(pasteMenuOpen(editor))
      if (e?.transaction.docChanged) {
        setHover((h) => mapTarget(h, e.transaction))
        setEditing((d) => mapTarget(d, e.transaction))
      }
    }
    update()
    editor.on('transaction', update)
    return () => {
      editor.off('transaction', update)
    }
  }, [editor, caretLink])

  // A pointer resting on a link (never a chip or a card: those are blocks of their own).
  React.useEffect(() => {
    const dom = editor.view.dom
    const linkEl = (e: Event) => {
      const a = (e.target as Element | null)?.closest?.('a[href]')
      return a && dom.contains(a) && !a.closest('[data-node-view-wrapper]') ? a : null
    }
    const over = (e: MouseEvent) => {
      const a = linkEl(e)
      if (!a) return
      window.clearTimeout(timers.current.leave)
      window.clearTimeout(timers.current.over)
      timers.current.over = window.setTimeout(() => {
        try {
          setHover(linkAt(editor, editor.view.posAtDOM(a, 0)))
        } catch {
          // Gone from the page meanwhile.
        }
      }, HOVER_MS)
    }
    const out = (e: MouseEvent) => {
      if (!linkEl(e)) return
      window.clearTimeout(timers.current.over)
      timers.current.leave = window.setTimeout(() => !inBar.current && setHover(null), LEAVE_MS)
    }
    dom.addEventListener('mouseover', over)
    dom.addEventListener('mouseout', out)
    const t = timers.current
    return () => {
      dom.removeEventListener('mouseover', over)
      dom.removeEventListener('mouseout', out)
      window.clearTimeout(t.over)
      window.clearTimeout(t.leave)
    }
  }, [editor])

  // A message box's ⌘⇧U (link/linkSelection, Slack's "Hyperlink selected text"): the form on the chosen text, or
  // at the caret, with no address yet; saving links it (save). Asked before the bar loaded: now.
  React.useEffect(() => {
    const onChosen = () => {
      const { from, to } = editor.state.selection
      setEditing({ from, to, href: '' })
    }
    if (openEdit.current === 'selection') {
      openEdit.current = false
      if (!hide && editor.isEditable) onChosen()
    }
    const onSelection = (e: Event) => {
      if (hide || !editor.isEditable) return
      e.preventDefault()
      onChosen()
    }
    const dom = editor.view.dom
    const LINK_SELECTION = 'onecamp:link-selection' satisfies LinkSelectionEvent
    dom.addEventListener(LINK_SELECTION, onSelection)
    return () => dom.removeEventListener(LINK_SELECTION, onSelection)
  }, [editor, hide, openEdit])

  // ⌘K on a link: its form (the doc keymap asks). The shell asked before the bar loaded: now.
  React.useEffect(() => {
    const keys = docKeymapOf(editor)
    const edit = () => {
      // The keymap's storage is every doc editor's (it loads lazily): only the focused one answers.
      if (hide || !editor.isEditable || !editor.view.hasFocus() || !editor.isActive('link')) return false
      const t = linkAt(editor, editor.state.selection.from)
      if (!t) return false
      setEditing(t)
      return true
    }
    if (openEdit.current) {
      openEdit.current = false
      edit()
    }
    if (!keys) return
    keys.editLink = edit
    return () => {
      if (keys.editLink === edit) keys.editLink = null
    }
  }, [editor, hide, openEdit])

  // Where the bar stands follows the page as it scrolls.
  React.useEffect(() => {
    if (!caret && !hover && !editing) return
    let frame = 0
    const move = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => setTick((n) => n + 1))
    }
    window.addEventListener('scroll', move, true)
    window.addEventListener('resize', move)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', move, true)
      window.removeEventListener('resize', move)
    }
  }, [caret, hover, editing])

  const close = React.useCallback(() => {
    const t = editing ?? hover ?? caret
    setEditing(null)
    setHover(null)
    if (t) setDismissed(`${t.from}:${t.to}`)
    if (editor.isEditable) editor.commands.focus()
  }, [editor, editing, hover, caret])

  const shown = editing ?? hover ?? (caret && dismissed !== `${caret.from}:${caret.to}` ? caret : null)
  if (hide || !shown || editor.isDestroyed || (pasting && !editing)) return null
  const size = editor.state.doc.content.size
  if (shown.to > size) return null

  const open = () => {
    if (!isSafeHref(shown.href)) return
    const internal = shown.href.startsWith('/') || (() => {
      try {
        return new URL(shown.href).origin === window.location.origin
      } catch {
        return false
      }
    })()
    if (internal) router.push(new URL(shown.href, window.location.origin).pathname + new URL(shown.href, window.location.origin).search)
    else window.open(shown.href, '_blank', 'noopener,noreferrer')
  }

  const save = (url: string, text?: string) => {
    if (!isSafeHref(url)) return
    editor
      .chain()
      .focus()
      .setTextSelection({ from: shown.from, to: shown.to })
      .insertContent({ type: 'text', text: text || url, marks: [{ type: 'link', attrs: { href: url } }] })
      .run()
    setEditing(null)
  }

  const remove = () => {
    editor.chain().focus().setTextSelection({ from: shown.from, to: shown.to }).unsetLink().setTextSelection(shown.to).run()
    setHover(null)
  }

  if (editing && sheet) {
    return (
      <LinkEditBlock
        sheet
        defaultUrl={shown.href}
        defaultText={editor.state.doc.textBetween(shown.from, shown.to, ' ')}
        onSave={save}
        onCancel={close}
      />
    )
  }

  // Its own width, never wider than the screen less 8 px each side: the link's address gives way (link-popover-block).
  const place = placeOf(editor, shown, width)
  if (!place) return null
  return createPortal(
    <div
      ref={bar}
      data-link-bar=""
      className="w-max max-w-[calc(100vw-16px)]"
      // A popover by THE LAYERS (app/globals.css): over a dialog, a drawer and
      // a phone's task sheet, which a raw 50 put it under, and under a toast.
      style={{ ...place, zIndex: 'var(--z-popover)' }}
      onMouseEnter={() => {
        inBar.current = true
        window.clearTimeout(timers.current.leave)
      }}
      onMouseLeave={() => {
        inBar.current = false
        if (!editing) timers.current.leave = window.setTimeout(() => setHover(null), LEAVE_MS)
      }}
    >
      {editing ? (
        <LinkEditBlock
          defaultUrl={shown.href}
          defaultText={editor.state.doc.textBetween(shown.from, shown.to, ' ')}
          onSave={save}
          onCancel={close}
          className="content-float w-80 max-w-full rounded-xl bg-pop p-3 text-ink shadow-e3"
        />
      ) : (
        <LinkPopoverBlock
          url={shown.href}
          onOpen={open}
          onEscape={close}
          onEdit={editor.isEditable ? () => setEditing(shown) : undefined}
          onClear={editor.isEditable ? remove : undefined}
        />
      )}
    </div>,
    hostOf(editor.view.dom),
  )
}
