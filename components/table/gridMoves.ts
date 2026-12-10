/**
 * The grid's moves, off the table's first load (tables V-148): the keys that go
 * between cells, what a click does with a cell's text (V-295), and a column's
 * edge dragged to a new width. They come with the live cells' chunk (gridCells
 * re-exports them); until it lands, the grid (DataTableGrid) holds the keys
 * that move (gridKeyKinds' waitsForLiveCells) and presses them again in order,
 * makes a click on a cell at rest again, and follows a drag's pointer, handing
 * each on here once it does.
 */

import { isMacLike } from "@/lib/keys/chord"
import { pressTab, tabStopsIn } from "@/lib/keys/tabOrder"
import { nextCell, swallowsAtEdge } from "@/lib/tables/gridKeys"
import { cellOf, kindAt, opensAtRest, pressedAtRest, type KeyInput } from "@/lib/tables/gridKeyKinds"
import { tableCellCommand } from "@/lib/tables/tableKeys"
import { localDay } from "@/lib/utils/timeZone"

/** A key on the grid: a keyboard event's, or one held while the chunk came (its prevent and stop then do nothing). */
export interface GridKey extends KeyInput {
  code?: string
  target: EventTarget | null
  /** In an input method's word, which is its box's. */
  composing: boolean
  preventDefault(): void
  stopPropagation(): void
}

/** What the keys move: the grid's size and rows, its focus, its rows' selection and its live cell. */
export interface GridKeyHost {
  rows: number
  cols: number
  rowId(row: number): string | undefined
  focusCell(row: number, col: number): void
  toggleRow(id: string): void
  bringToLife(td: Element | null): boolean
  /** Opens the row's record from this cell (Space); false when the grid opens none. */
  openRecord(row: number, col: number): boolean
  /** Saves the day in a date cell (⌘;); false for a cell of another kind, or for a reader who may only view the table. */
  setDay(row: number, col: number, day: string): boolean
  /** Whether the cell's own control is disabled, so takes no focus (cellFaces' controlDisabled: a reader's checkbox), its row drawn or not. */
  disabled(row: number, col: number): boolean
}

// Firefox clicks a button on Space's keyup whatever its keydown said, so a Space taken keeps its keyup (gridKeyUp).
let spaceTaken = false

/** A cell's text box: its input, or its text area. */
type TextBox = HTMLInputElement | HTMLTextAreaElement
const isBox = (el: unknown): el is TextBox => el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement

/** A text box's selection, start and end (one place for a caret); null for a control without one, as a checkbox or an email box. */
function selectionOf(el: unknown): [number, number] | null {
  if (!isBox(el)) return null
  const { selectionStart: start, selectionEnd: end } = el
  return start === null || end === null ? null : [start, end]
}

/** Puts a text box's caret at the end of its text; a box with no caret to place (an email box) keeps its selection. */
function caretAtEnd(el: Element | null): void {
  if (isBox(el) && el.selectionStart !== null) el.setSelectionRange(el.value.length, el.value.length)
}

/** Into a cell the keys opened: a text box's caret to its text's end, or a cell's first chip (V-1152). */
function goIn(el: Element | null): void {
  const first = el && !isBox(el) ? tabStopsIn(el)[0] : undefined
  if (first) first.focus()
  else caretAtEnd(el)
}

/**
 * Whether a cell reads as selected, not typed in, as a sheet's selected cell
 * (V-295): shut (it holds the focus itself), at rest, or its text box's whole
 * text selected and unchanged, as a click or a move between cells leaves it.
 * Enter and F2 open it, the caret at its text's end; Space expands its
 * record; the arrows go across from it; a key typed replaces its text.
 */
function selectedCell(el: Element): boolean {
  if (el.hasAttribute("data-cell-box") || el.hasAttribute("data-rest")) return true
  const s = selectionOf(el)
  return !!s && !el.hasAttribute("data-escape-own") && s[0] === 0 && s[1] > 0 && s[1] === (el as TextBox).value.length
}

/** The grid's cell an element sits in. */
const tdOf = (el: unknown) => (el instanceof Element ? el.closest<HTMLElement>("tbody td[data-field]") : null)

/**
 * A cell's own Tab stops past it in its td, outside it: the mark of an edit
 * the server asked to have again (UnsavedMark), which the browser's Tab
 * reached after its cell. The grid's Tab stops on them too (V-1648).
 */
function stopsPast(cell: Element | null | undefined): HTMLElement[] {
  const td = tdOf(cell)
  if (!cell || !td) return []
  return tabStopsIn(td).filter((el) => !cell.contains(el) && !!(cell.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING))
}

/**
 * The last press, a mouse's or a pen's (cellPress): whether it landed in the
 * cell being typed in. Null after a finger's, whose tap a touch screen selects
 * as it does. One before the live cells landed went unseen: a mouse's, on a
 * cell not typed in.
 */
let press: { typedIn: boolean } | null = { typedIn: false }
/** Where a click's press put the caret in a cell's text box, by the cell: a double-click's second press puts it back (cellMouseDown). */
let pressedAt: { cell: string; at: [number, number] } | null = null

/** A press on the grid (its pointerdown), as the focus is before the press moves it: what its click does with a cell's text (cellClick). */
export function cellPress(e: { pointerType: string; target: EventTarget | null }): void {
  const focused = document.activeElement
  const typedIn = !!focused && !!tdOf(focused) && tdOf(focused) === tdOf(e.target) && !selectedCell(focused)
  press = e.pointerType === "touch" ? null : { typedIn }
}

/**
 * A press's mousedown on the grid: a double-click's second press puts the
 * caret back where its first put it, to type there, where a browser would
 * select a word (V-295). In a cell being typed in, it selects the word.
 */
export function cellMouseDown(e: { detail: number; target: EventTarget | null; preventDefault(): void }): void {
  const at = pressedAt
  pressedAt = null
  if (e.detail !== 2 || !at || !isBox(e.target) || e.target.dataset.cell !== at.cell) return
  e.preventDefault()
  e.target.setSelectionRange(...at.at)
}

/**
 * A click on the grid, once the live cells are in (DataTableGrid's
 * onClickCapture). A mouse's or a pen's selects its cell, the whole text, so
 * a key typed replaces it, as a sheet's click does (V-295); a drag's
 * selection stays, and in the cell being typed in the caret stays where the
 * press put it. A cell at rest comes to life by its click, its live box
 * taking the focus, and the click is made again on that box, which opens a
 * picker's.
 */
export function cellClick(
  e: { detail: number; target: EventTarget | null; preventDefault(): void; stopPropagation(): void },
  bringToLife: (td: Element | null) => boolean,
): void {
  const target = e.target
  const td = tdOf(target)
  const root = td?.firstElementChild
  if (!(target instanceof HTMLElement) || !td || !root) return
  // Its press, a mouse's or a pen's: a click the keys or a script made has none.
  const p = e.detail === 1 ? press : null
  if (!pressedAtRest(target)) {
    if (p && isBox(target)) takeText(target, selectionOf(target), p.typedIn)
    return
  }
  const path = placeIn(root, target)
  // The caret, or a drag's selection, the press put in the box at rest.
  const pressed = e.detail > 0 ? selectionOf(target) : null
  e.preventDefault()
  e.stopPropagation()
  if (!bringToLife(td)) return
  const same = path && follow(td.firstElementChild, path)
  if (!(same instanceof HTMLElement)) return
  same.focus()
  if (isBox(same)) {
    if (p) takeText(same, pressed, p.typedIn)
    else if (pressed) same.setSelectionRange(...pressed)
    else same.select()
  }
  same.click()
}

/**
 * What a click does with a cell's text box after its press: pressed is the
 * press's caret, or a drag's selection, or null for a box without one. A
 * cell being typed in keeps the caret, and its double-click selects a word.
 */
function takeText(box: TextBox, pressed: [number, number] | null, typedIn: boolean): void {
  const caret = !typedIn && pressed && pressed[0] === pressed[1] ? pressed : null
  const cell = box.dataset.cell
  pressedAt = caret && cell ? { cell, at: caret } : null
  if (!typedIn && (caret || !pressed)) box.select()
  else if (pressed) box.setSelectionRange(...pressed)
}

/** Where el sits under root, as the index of each element on the way down. */
function placeIn(root: Element, el: Element): number[] | null {
  const path: number[] = []
  for (let n: Element | null = el; n !== root; n = n.parentElement) {
    if (!n?.parentElement) return null
    path.unshift(Array.prototype.indexOf.call(n.parentElement.children, n))
  }
  return path
}

/** The element at path under root: a live cell's markup is its resting cell's, place for place. */
function follow(root: Element | null, path: number[]): Element | null {
  let n: Element | null = root
  for (const i of path) n = n?.children[i] ?? null
  return n
}

/**
 * A selected cell's keys (the key table's cell rows, tableKeys), ahead of
 * the keys between cells: Space expands its record, unless the cell is typed
 * in or a checkbox, which Space ticks; ⌘; sets a date to today.
 */
export function cellKeyDown(e: GridKey, g: GridKeyHost): boolean {
  // A Space taken before whose keyup went elsewhere (to the record it opened) is done with (V-267).
  spaceTaken = false
  const target = e.target
  if (!(target instanceof HTMLElement) || e.composing) return false
  const { key, code, metaKey = false, ctrlKey = false, altKey = false, shiftKey = false } = e
  const command = tableCellCommand({ key, code, metaKey, ctrlKey, altKey, shiftKey }, isMacLike())
  const at = command ? cellOf(target)?.dataset.cell : undefined
  if (!at) return false
  const [row, col] = at.split(":").map(Number)
  if (command === "expandRecord") {
    // A cell its click selected isn't typed in, as one the keys reached isn't (selectedCell).
    const typing = isBox(target) && !target.readOnly && !selectedCell(target)
    if (typing || kindAt(target) === "checkbox" || !g.openRecord(row, col)) return false
    spaceTaken = true
  } else if (!g.setDay(row, col, localDay())) return false
  e.preventDefault()
  e.stopPropagation()
  return true
}

/** A key's release on the grid: a Space that cellKeyDown took keeps its keyup. */
export function gridKeyUp(e: { key: string; preventDefault(): void }): void {
  if (e.key !== " " || !spaceTaken) return
  spaceTaken = false
  e.preventDefault()
}

/**
 * A key typed at a cell's box at rest before this chunk landed (V-474), held
 * (DataTableGrid): it goes into the live box of the cell the focus is in now,
 * as the key would have, so a word typed after a held Enter or Tab lands where
 * that key took the focus (CR-214). The first key in a cell brings it to life,
 * everything selected for it to replace; a character goes in over the
 * selection, Backspace and Delete take it (or the character beside the caret),
 * through the editor's own command so the box's undo keeps it, else by the
 * value and an input event, which React reads as typing. `at` (an element in
 * the cell) types into another cell than the focus's. False when that is no
 * cell with a text box, or the cell can't come to life.
 */
export function typeHeld(key: string, bringToLife: (td: Element | null) => boolean, at: Element | null = document.activeElement): boolean {
  const td = at?.closest("tbody td[data-field]") ?? null
  const boxOf = () => td?.querySelector<HTMLInputElement | HTMLTextAreaElement>("input[data-cell], textarea[data-cell]") ?? null
  let box = boxOf()
  const woke = !!box?.hasAttribute("data-rest")
  if (woke) box = bringToLife(td) ? boxOf() : null
  if (!box || box.hasAttribute("data-rest")) return false
  if (woke || document.activeElement !== box) {
    box.focus()
    box.select()
  }
  const command = key === "Backspace" ? "delete" : key === "Delete" ? "forwardDelete" : "insertText"
  const text = command === "insertText" ? key : ""
  if (typeof document.execCommand === "function" && document.execCommand(command, false, text)) return true
  let from = box.selectionStart ?? box.value.length
  let to = box.selectionEnd ?? from
  if (from === to && command === "delete") from = Math.max(0, from - 1)
  if (from === to && command === "forwardDelete") to = Math.min(box.value.length, to + 1)
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(box), "value")?.set?.call(box, box.value.slice(0, from) + text + box.value.slice(to))
  // An email box has no caret to set (it throws): its text goes in all the same.
  try {
    box.setSelectionRange(from + text.length, from + text.length)
  } catch {}
  box.dispatchEvent(new Event("input", { bubbles: true }))
  return true
}

/**
 * A held key nothing took: a key made in code gets no browser default, so a
 * Tab (Shift+Tab) moves on as the browser's own would (pressTab), and the box
 * it leaves saves on its blur (CR-214).
 */
function freeKey(target: Element, k: KeyInput): void {
  if (k.key === "Tab" && !k.altKey && !k.ctrlKey && !k.metaKey && target instanceof HTMLElement) pressTab(target, k.shiftKey)
}

/**
 * A key held after typed ones (typeHeld): pressed on what holds the focus, as
 * the key itself, so a live box's own keys come first (its Enter saves) and
 * the grid's after, as they would have; then as the browser's (freeKey).
 */
export function pressHeld(target: Element, k: KeyInput): void {
  const { key, shiftKey, altKey, ctrlKey, metaKey } = k
  if (target.dispatchEvent(new KeyboardEvent("keydown", { key, shiftKey, altKey, ctrlKey, metaKey, bubbles: true, cancelable: true }))) freeKey(target, k)
}

/**
 * What the grid held while this chunk came: a key (with the cell it was typed
 * at, when it types), or a click on a cell at rest; each with what held the
 * focus then (`from`).
 */
export type Held = ((KeyInput & { cell?: string }) | { click: Parameters<typeof cellClick>[0] }) & { from?: Element | null }

/**
 * Plays what the grid held, in the order it came (V-474): a click (or a tap)
 * where it was made (cellClick), so a word typed after it goes into the cell
 * it opened (CR-214 row 2510); a typed key into the cell it was typed at, or,
 * when the focus never left where it was at the latest held move or click,
 * where that took the focus (typeHeld; CR-215 row 2513); a key after typed
 * ones on what holds the focus (pressHeld); one before them through the
 * grid's keys, then as the browser's (freeKey: a Tab they leave moves on).
 * It stops once the focus has left the grid's table, and a typed key with
 * nowhere to go says so.
 */
export function playHeld(held: Held[], table: Element | null, g: GridKeyHost, couldNot: (what: string) => void): void {
  let typed = false
  // The latest held move or click: a key typed from where the focus was then waited for it (a finger's tap moves the focus itself).
  let after: Held | undefined
  for (const k of held) {
    if ("click" in k) {
      cellClick(k.click, g.bringToLife)
      after = k
      continue
    }
    const target = document.activeElement
    const out = !target || !table?.contains(target)
    if (k.cell) {
      const at = after && k.from === after.from ? target : (table?.querySelector(`[data-cell="${k.cell}"]`) ?? null)
      if (out || !typeHeld(k.key, g.bringToLife, at)) return couldNot("type in the cell")
      typed = true
      continue
    }
    after = k
    if (out) return
    else if (typed) pressHeld(target, k)
    else {
      let took = false
      gridKeyDown({ ...k, target, composing: false, preventDefault: () => void (took = true), stopPropagation() {} }, g)
      if (!took) freeKey(target, k)
    }
  }
}

/**
 * The keys between cells, from a cell's box, a shut cell (which holds the
 * focus itself) or a chip in a cell: Shift+Space selects the row; Enter or F2
 * opens a selected cell (selectedCell), the caret at its text's end, or goes
 * into a cell's chips; Enter opens a button's picker from a cell at rest
 * (V-1368), and a typed key opens a shut cell; the arrows, Tab and
 * Shift+Tab, and Enter in a cell being typed in, go to the next cell (gridKeys'
 * nextCell), Tab from the grid's last cell out of it. A cell's own stops past
 * it (stopsPast: the unsaved mark) are Tab's stops on the way (V-1648).
 */
export function gridKeyDown(e: GridKey, g: GridKeyHost): void {
  const target = e.target
  if (!(target instanceof HTMLElement) || e.composing) return
  // A cell selected but shut holds the focus itself, its text box inside (TextCell).
  const shut = target.hasAttribute("data-cell-box")
  const tab = e.key === "Tab" && !e.ctrlKey && !e.metaKey && !e.altKey
  // A cell's own stop past it (stopsPast: the unsaved mark) keeps its keys
  // but Tab, which goes on from it as from its cell, and Shift+Tab, back to
  // the stop before it or to its cell (V-1648).
  const owner = cellOf(target) ? null : tdOf(target)?.querySelector<HTMLElement>("[data-cell]")
  const cell = cellOf(target) ?? (tab ? owner : null)
  const at = cell?.dataset.cell
  if (!cell || !at) return
  const [row, col] = at.split(":").map(Number)
  if (owner) {
    const stops = stopsPast(owner)
    if (!stops.includes(target)) return
    const to = stops[stops.indexOf(target) + (e.shiftKey ? -1 : 1)]
    if (to || e.shiftKey) {
      e.preventDefault()
      e.stopPropagation()
      if (to) to.focus()
      else g.focusCell(row, col)
      return
    }
  }
  // Shift+Space selects the focused cell's row.
  if (e.key === " " && e.shiftKey) {
    const id = g.rowId(row)
    if (id) {
      e.preventDefault()
      g.toggleRow(id)
    }
    return
  }
  const kind = kindAt(target)
  // A shut cell, or a text or number cell's box selected: not typed in.
  const selected = shut || ((kind === "text" || kind === "number") && isBox(target) && selectedCell(target))
  const plain = !e.ctrlKey && !e.metaKey && !e.altKey
  // A cell's chips (a link cell's links, its Unlink, its "+") are its inside,
  // never a Tab's stop (V-1152): the arrows walk them, on to the next cell at
  // their ends (nextCell, below), and Escape comes back out to the cell, but
  // not from an open picker's "+", whose Escape is its picker's.
  const inside = cell !== target && cell.contains(target)
  if (inside && plain && e.key === "Escape" && target.getAttribute("aria-expanded") !== "true") {
    e.preventDefault()
    e.stopPropagation()
    g.focusCell(row, col)
    return
  }
  if (inside && plain && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
    const chips = tabStopsIn(cell)
    const next = chips.includes(target) ? chips[chips.indexOf(target) + (e.key === "ArrowRight" ? 1 : -1)] : undefined
    if (next) {
      e.preventDefault()
      e.stopPropagation()
      next.focus()
      return
    }
  }
  // Enter on a cell at rest that is itself a button (a select, a
  // multi-select, a date: opensAtRest) is a click on it, made as a click on a
  // cell at rest is made again (cellClick): the cell comes to life, its live
  // button takes the focus and is clicked, so its picker, or a date's
  // calendar, opens on that one Enter (V-1368). The browser's own click went
  // to the button at rest, under the focus. Not a control the grid disables;
  // a live button's Enter stays its own.
  if (opensAtRest(e, target) && !g.disabled(row, col)) {
    cellClick({ detail: 0, target, preventDefault: () => e.preventDefault(), stopPropagation: () => e.stopPropagation() }, g.bringToLife)
    return
  }
  // Enter or F2 opens a selected cell to type in, the caret at its text's
  // end, as a sheet's do (V-295; Shift+Enter goes up from it), and goes into
  // a cell holding chips, to the first (V-1152): one at rest comes to life
  // first, its chips with it. A button holds none (above). A typed key opens
  // a shut cell to replace what's there (the key goes on to the box, and to
  // nothing else), as focusCell selects all of it.
  const holds = () =>
    cell === target && !isBox(target) && !(target instanceof HTMLButtonElement) && (target.hasAttribute("data-rest") || tabStopsIn(target).length > 0)
  const opens = plain && (e.key === "F2" || (e.key === "Enter" && !e.shiftKey)) && (selected || holds())
  if (opens || (shut && plain && e.key.length === 1)) {
    e.stopPropagation()
    if (opens) e.preventDefault()
    g.bringToLife(tdOf(target))
    g.focusCell(row, col)
    if (opens) goIn(document.activeElement)
    return
  }
  let atStart = true
  let atEnd = true
  let lines: { first: boolean; last: boolean } | undefined
  // A selected box (one at rest is read-only, all of it selected) has no
  // caret to move through, so the arrows go to the next cell from it.
  if (isBox(target) && (kind === "text" || kind === "number") && !selected) {
    const s = target.selectionStart ?? 0
    const end = target.selectionEnd ?? 0
    atStart = s === 0 && end === 0
    atEnd = s === target.value.length && end === target.value.length
    if (target instanceof HTMLTextAreaElement) lines = { first: !target.value.slice(0, s).includes("\n"), last: !target.value.slice(end).includes("\n") }
  }
  // Tab from a cell stops on its own stops past it first (stopsPast), and
  // Shift+Tab into a cell on its last, as the browser's Tab did (V-1648). Not
  // from a box holding a new value (data-escape-own, as selectedCell reads
  // it): its blur sends that value, and the save takes the mark away, so Tab
  // goes on to the next cell, as it did before the mark was a stop (CR-695).
  const past = tab && !e.shiftKey && !owner && !target.hasAttribute("data-escape-own") ? stopsPast(cell)[0] : undefined
  if (past) {
    e.preventDefault()
    e.stopPropagation()
    past.focus()
    return
  }
  const size = { rows: g.rows, cols: g.cols }
  let to = nextCell(e, { row, col }, size, { kind, atStart, atEnd, lines })
  // Tab passes a cell whose control takes no focus, as the browser's does: a
  // reader's checkbox, disabled. The grid says which, not the page, which has
  // no box yet in a row not drawn (CR-498).
  while (to && e.key === "Tab" && g.disabled(to.row, to.col)) to = nextCell(e, to, size, { kind })
  if (to) {
    e.preventDefault()
    e.stopPropagation()
    const into = tab && e.shiftKey ? stopsPast(target.closest("table")?.querySelector(`[data-cell="${to.row}:${to.col}"]`)).at(-1) : undefined
    if (into) into.focus()
    else g.focusCell(to.row, to.col)
  } else if (plain && e.key === "Tab") {
    // From the grid's last cell (its first, going back), the focus goes out
    // of the grid (no keyboard trap), as the browser's Tab goes from the
    // cell's row as a whole: from its last element, so never into the cell's
    // own chips, and back from its start, so never onto the row's Open row.
    e.preventDefault()
    e.stopPropagation()
    const row = tdOf(target)?.closest("tr") ?? target
    let last: Element = row
    while (!e.shiftKey && last.lastElementChild) last = last.lastElementChild
    pressTab(target, e.shiftKey, last)
  } else if (swallowsAtEdge(e, kind)) {
    e.preventDefault()
    e.stopPropagation()
  }
}

/** A column's edge, pressed: the grid's table, the rule that follows the edge, the column's place, and where its width goes. */
export interface ColumnDrag {
  table: HTMLElement
  rule: HTMLElement
  index: number
  /** Where the press was. */
  startX: number
  done(width: number): void
}

/** How narrow and how wide a column is dragged. */
export const COLUMN_PX = { min: 80, max: 640 } as const

/**
 * Drags a column's edge from where the pointer is (`x`): the column and the
 * rule follow the pointer from the press, and the width is kept as the button
 * comes up. A press already ended (while the chunk came) keeps its last place.
 */
export function columnDrag(d: ColumnDrag, x: number, ended: boolean): void {
  const col = d.table.querySelectorAll("col")[d.index + 1] as HTMLTableColElement | undefined
  const th = d.table.querySelector<HTMLElement>(`thead th[data-col-index="${d.index}"]`)
  if (!col || !th) return
  const startW = th.offsetWidth
  const left = th.offsetLeft
  let w = startW
  const to = (clientX: number) => {
    w = Math.max(COLUMN_PX.min, Math.min(COLUMN_PX.max, startW + clientX - d.startX))
    col.style.width = `${w}px`
    d.rule.style.transform = `translateX(${left + w - 1}px)`
  }
  const move = (ev: PointerEvent) => to(ev.clientX)
  const up = () => {
    window.removeEventListener("pointermove", move)
    window.removeEventListener("pointerup", up)
    d.rule.dataset.resizing = "false"
    d.rule.dataset.on = "false"
    d.done(Math.round(w))
  }
  d.rule.dataset.resizing = "true"
  d.rule.style.height = `${d.table.offsetHeight}px`
  if (x !== d.startX) to(x)
  if (ended) return up()
  window.addEventListener("pointermove", move)
  window.addEventListener("pointerup", up)
}
