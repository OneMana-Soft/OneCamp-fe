import { describe, expect, it, vi } from "vitest"

import { cellClick, cellKeyDown, gridKeyDown, gridKeyUp, playHeld, pressHeld, typeHeld, type GridKey, type GridKeyHost } from "@/components/table/gridMoves"
import { waitsForLiveCells } from "@/lib/tables/gridKeyKinds"

// A selected cell's Space (cellKeyDown) and its keyup (gridKeyUp). Firefox
// clicks a button on Space's keyup whatever its keydown said, so a Space the
// grid took keeps its keyup, once; a Space it left (a checkbox's, which Space
// ticks) keeps neither.

/** A selected cell at rest: its read-only box, in a cell of this kind. */
function cellBox(kind: string): HTMLElement {
  const td = document.createElement("td")
  td.dataset.kind = kind
  const box = document.createElement("input")
  box.readOnly = true
  box.setAttribute("data-rest", "")
  box.dataset.cell = "0:1"
  td.append(box)
  return box
}

const host = (): GridKeyHost => ({
  rows: 3,
  cols: 3,
  rowId: (row) => `row-${row}`,
  focusCell: () => {},
  toggleRow: () => {},
  bringToLife: () => true,
  openRecord: () => true,
  setDay: () => false,
  disabled: () => false,
})

const spaceDown = (target: HTMLElement): GridKey => ({ key: " ", code: "Space", target, composing: false, preventDefault: vi.fn(), stopPropagation: vi.fn() })
const spaceUp = () => ({ key: " ", preventDefault: vi.fn() })

describe("a selected cell's Space and its keyup", () => {
  it("keeps the keyup of a Space that expanded the record, once", () => {
    const down = spaceDown(cellBox("text"))
    expect(cellKeyDown(down, host())).toBe(true)
    expect(down.preventDefault).toHaveBeenCalledOnce()
    const up = spaceUp()
    gridKeyUp(up)
    expect(up.preventDefault).toHaveBeenCalledOnce()
    const next = spaceUp()
    gridKeyUp(next)
    expect(next.preventDefault).not.toHaveBeenCalled()
  })

  it("forgets a Space it took whose keyup went to the record, so a checkbox's next Space ticks it (V-267)", () => {
    // The record it opens takes the focus, so this Space's keyup lands there, never on the grid.
    expect(cellKeyDown(spaceDown(cellBox("text")), host())).toBe(true)
    // Back on the grid, a checkbox's Space is its own...
    const tick = spaceDown(cellBox("checkbox"))
    expect(cellKeyDown(tick, host())).toBe(false)
    expect(tick.preventDefault).not.toHaveBeenCalled()
    // ...and so is its keyup.
    const up = spaceUp()
    gridKeyUp(up)
    expect(up.preventDefault).not.toHaveBeenCalled()
  })
})

// V-295 (main's 21:0x 1 Nov ruling): a selected cell (shut, at rest, or its
// box's whole text selected and unchanged, as a click or a move leaves it) is
// not being typed in. Enter and F2 open it, the caret at its text's end, as a
// sheet's do, and Space expands its record; Enter in a cell being typed in
// saves it, going down a row; the arrows go across from a selected cell.

/** A text cell of a grid's body at 1:1 holding text: its box at rest (read-only), shut (the cell holds the focus itself) or live, its whole text selected. */
function textCell(how: "rest" | "shut" | "live", { text = "Banner", type = "text" } = {}) {
  document.body.innerHTML = `<table><tbody><tr data-row="r1"><td data-field="item" data-kind="text"><div data-cell-box="" tabindex="-1"><input type="${type}" data-cell="1:1" aria-label="Item"></div></td></tr></tbody></table>`
  const box = document.querySelector<HTMLInputElement>("[data-cell]")!
  box.value = text
  if (how === "rest") {
    box.readOnly = true
    box.setAttribute("data-rest", "")
  }
  const focused = how === "shut" ? box.closest<HTMLElement>("[data-cell-box]")! : box
  focused.focus()
  if (how !== "shut" && box.selectionStart !== null) box.select()
  return { box, focused }
}

/** The grid: focusCell focuses a cell's box with all of it selected, as the grid's does, and bringToLife makes a box at rest live. */
const gridHost = () => ({
  ...host(),
  openRecord: vi.fn(() => true),
  focusCell: vi.fn((row: number, col: number) => {
    const el = document.querySelector<HTMLElement>(`[data-cell="${row}:${col}"]`)
    el?.focus()
    // A link cell's [data-cell] is a div, a select's a button: only a text box has text to select.
    if (el instanceof HTMLInputElement && el.selectionStart !== null) el.select()
  }),
  bringToLife: vi.fn((td: Element | null) => {
    const box = td?.querySelector("[data-rest]")
    if (!(box instanceof HTMLInputElement)) return false
    box.readOnly = false
    box.removeAttribute("data-rest")
    return true
  }),
})
const keyOn = (target: EventTarget, key: string, mods: Partial<GridKey> = {}): GridKey => ({ key, target, composing: false, preventDefault: vi.fn(), stopPropagation: vi.fn(), ...mods })
const boxAt = () => document.querySelector<HTMLInputElement>('[data-cell="1:1"]')!

describe("a selected cell's Enter, F2, Space and arrows (V-295)", () => {
  it.each(["rest", "shut", "live"] as const)("opens a cell selected %s on Enter or F2, the caret at its text's end", (how) => {
    for (const key of ["Enter", "F2"]) {
      const { focused } = textCell(how)
      const g = gridHost()
      const e = keyOn(focused, key)
      gridKeyDown(e, g)
      expect(g.focusCell).toHaveBeenCalledWith(1, 1)
      expect(g.focusCell).toHaveBeenCalledTimes(1)
      expect(document.activeElement).toBe(boxAt())
      expect(boxAt().readOnly).toBe(false)
      expect([boxAt().selectionStart, boxAt().selectionEnd]).toEqual([6, 6])
      expect(e.preventDefault).toHaveBeenCalled()
    }
  })

  it("saves a cell being typed in on Enter, going down a row: a caret in its text, its text changed, or no text", () => {
    const ways: ((box: HTMLInputElement) => void)[] = [
      (box) => box.setSelectionRange(2, 2),
      (box) => box.setAttribute("data-escape-own", ""),
      (box) => (box.value = ""),
    ]
    for (const way of ways) {
      const { box } = textCell("live")
      way(box)
      const g = gridHost()
      gridKeyDown(keyOn(box, "Enter"), g)
      expect(g.focusCell).toHaveBeenCalledWith(2, 1)
    }
  })

  it("goes up from a selected cell on Shift+Enter, as a sheet does", () => {
    for (const how of ["rest", "shut", "live"] as const) {
      const { focused } = textCell(how)
      const g = gridHost()
      gridKeyDown(keyOn(focused, "Enter", { shiftKey: true }), g)
      expect(g.focusCell).toHaveBeenCalledWith(0, 1)
    }
  })

  it("goes across from a cell its click selected, and moves the caret in one being typed in", () => {
    const { box } = textCell("live")
    const g = gridHost()
    gridKeyDown(keyOn(box, "ArrowRight"), g)
    expect(g.focusCell).toHaveBeenLastCalledWith(1, 2)
    box.select()
    gridKeyDown(keyOn(box, "ArrowLeft"), g)
    expect(g.focusCell).toHaveBeenLastCalledWith(1, 0)
    box.setSelectionRange(2, 2)
    const typing = keyOn(box, "ArrowRight")
    gridKeyDown(typing, g)
    expect(g.focusCell).toHaveBeenCalledTimes(2)
    expect(typing.preventDefault).not.toHaveBeenCalled()
  })

  it("goes on from a cell selected but shut on Tab, as a sheet's does, never into its own box; Shift+Tab goes back (CR-215 row 2513)", () => {
    const cells = [0, 1, 2].map((c) => `<td data-field="f${c}" data-kind="text"><div data-cell-box="" tabindex="-1"><input data-cell="1:${c}" value="v${c}"></div></td>`)
    document.body.innerHTML = `<table><tbody><tr data-row="r1">${cells.join("")}</tr></tbody></table>`
    const box = (c: number) => document.querySelector<HTMLInputElement>(`[data-cell="1:${c}"]`)!
    const shut = (c: number) => box(c).closest<HTMLElement>("[data-cell-box]")!
    const g = gridHost()
    for (const [mods, to] of [[{}, 2], [{ shiftKey: true }, 0]] as const) {
      shut(1).focus()
      const tab = keyOn(shut(1), "Tab", mods)
      gridKeyDown(tab, g)
      expect(document.activeElement).toBe(box(to))
      expect(tab.preventDefault).toHaveBeenCalled()
    }
    expect(g.bringToLife).not.toHaveBeenCalled()
  })

  it("expands the record from a cell its click selected on Space, and leaves the space to a cell being typed in", () => {
    const { box } = textCell("live")
    const g = gridHost()
    expect(cellKeyDown(spaceDown(box), g)).toBe(true)
    expect(g.openRecord).toHaveBeenCalledWith(1, 1)
    gridKeyUp(spaceUp())
    box.setSelectionRange(3, 3)
    expect(cellKeyDown(spaceDown(box), g)).toBe(false)
    expect(g.openRecord).toHaveBeenCalledTimes(1)
  })

  it("opens an email cell at rest on F2 without a throw, though its box has no caret to place", () => {
    const { box } = textCell("rest", { text: "sam@example.com", type: "email" })
    const g = gridHost()
    expect(() => gridKeyDown(keyOn(box, "F2"), g)).not.toThrow()
    expect(g.focusCell).toHaveBeenCalledWith(1, 1)
    expect(document.activeElement).toBe(boxAt())
  })
})

// V-1152: Tab walks the grid cell by cell, as Airtable's does: a cell's own chips
// (a link cell's links, its Unlink and its "+") are never a Tab's stop. They are a
// cell's inside: Enter or F2 goes in to the first, the arrows walk them (and on to
// the next cell at their ends), Escape comes back out to the cell.
describe("Tab across the grid, and a cell's chips (V-1152)", () => {
  /** Two rows of a text box, a link cell with one chip, a select's button and a link cell; a button before the grid and one after. */
  function chipRows() {
    const chips = (r: number, c: number) =>
      `<td data-field="f${c}" data-kind="button"><div data-cell="${r}:${c}" tabindex="-1"><span data-relation-chip=""><a href="/tasks/${r}${c}">Record ${r}${c}</a><button type="button" aria-label="Unlink Record ${r}${c}">x</button></span><button type="button" aria-label="Add a link">+</button></div></td>`
    const row = (r: number) =>
      `<tr data-row="r${r}"><td><button type="button" aria-label="Open row ${r + 1}">Open</button></td><td data-field="f0" data-kind="text"><div data-cell-box="" tabindex="-1"><input data-cell="${r}:0" value="Booth ${r}"></div></td>${chips(r, 1)}<td data-field="f2" data-kind="button"><button type="button" data-cell="${r}:2">To do</button></td>${chips(r, 3)}</tr>`
    document.body.innerHTML = `<button type="button" id="before">Filter</button><table><tbody>${row(0)}${row(1)}</tbody></table><button type="button" id="after">New row</button>`
    const at = (r: number, c: number) => document.querySelector<HTMLElement>(`[data-cell="${r}:${c}"]`)!
    const stops = (r: number, c: number) => [...at(r, c).querySelectorAll<HTMLElement>("a, button")]
    return { at, stops, g: { ...gridHost(), rows: 2, cols: 4 } }
  }
  const press = (target: HTMLElement, key: string, mods: Partial<GridKey> = {}, g: GridKeyHost) => {
    const e = keyOn(target, key, mods)
    gridKeyDown(e, g)
    return e
  }

  it("goes on cell by cell on Tab from a box, a link cell and a button, the row's end to the next row's start, and back on Shift+Tab, never into a cell's chips", () => {
    const { at, g } = chipRows()
    at(0, 0).focus()
    const walk: string[] = []
    for (let i = 0; i < 4; i++) {
      const tab = press(document.activeElement as HTMLElement, "Tab", {}, g)
      expect(tab.preventDefault).toHaveBeenCalled()
      walk.push((document.activeElement as HTMLElement).dataset.cell ?? "a chip")
    }
    for (let i = 0; i < 3; i++) {
      press(document.activeElement as HTMLElement, "Tab", { shiftKey: true }, g)
      walk.push((document.activeElement as HTMLElement).dataset.cell ?? "a chip")
    }
    expect(walk).toEqual(["0:1", "0:2", "0:3", "1:0", "0:3", "0:2", "0:1"])
  })

  it("goes on to the next cell on Tab from a chip, and from a box being typed in, which its blur saves as Enter's move does", () => {
    const { at, stops, g } = chipRows()
    stops(0, 1)[1].focus()
    press(stops(0, 1)[1], "Tab", {}, g)
    expect(document.activeElement).toBe(at(0, 2))
    const box = at(1, 0) as HTMLInputElement
    const blurs = vi.fn()
    box.addEventListener("blur", blurs)
    box.focus()
    box.setSelectionRange(2, 2)
    press(box, "Tab", {}, g)
    expect([document.activeElement, blurs.mock.calls.length]).toEqual([at(1, 1), 1])
    // A Tab with Ctrl, Alt or Meta is the browser's or the system's.
    for (const mod of ["ctrlKey", "altKey", "metaKey"] as const) expect(press(at(1, 1), "Tab", { [mod]: true }, g).preventDefault).not.toHaveBeenCalled()
  })

  it("lets the focus out of the grid from its last cell on Tab, past that cell's own chips, and from its first on Shift+Tab, past its row's Open row (no keyboard trap)", () => {
    const { at, stops, g } = chipRows()
    for (const from of [at(1, 3), stops(1, 3)[0], stops(1, 3)[2]]) {
      from.focus()
      const tab = press(from, "Tab", {}, g)
      expect([from.textContent, document.activeElement?.id]).toEqual([from.textContent, "after"])
      expect(tab.preventDefault).toHaveBeenCalled()
    }
    for (const from of [at(0, 0), at(0, 0).closest<HTMLElement>("[data-cell-box]")!]) {
      from.focus()
      press(from, "Tab", { shiftKey: true }, g)
      expect(document.activeElement?.id).toBe("before")
    }
  })

  it("goes into a cell's chips on Enter or F2, walks them on the arrows and on to the next cell at their ends, and comes back out to the cell on Escape", () => {
    const { at, stops, g } = chipRows()
    for (const key of ["Enter", "F2"]) {
      at(0, 1).focus()
      const into = press(at(0, 1), key, {}, g)
      expect(document.activeElement).toBe(stops(0, 1)[0])
      expect(into.preventDefault).toHaveBeenCalled()
    }
    expect(g.bringToLife).toHaveBeenCalledWith(at(0, 1).closest("td"))
    const seen: (string | null)[] = []
    for (let i = 0; i < 3; i++) {
      press(document.activeElement as HTMLElement, "ArrowRight", {}, g)
      seen.push((document.activeElement as HTMLElement).getAttribute("aria-label") ?? (document.activeElement as HTMLElement).dataset.cell ?? null)
    }
    expect(seen).toEqual(["Unlink Record 01", "Add a link", "0:2"])
    stops(0, 1)[1].focus()
    press(stops(0, 1)[1], "ArrowLeft", {}, g)
    expect(document.activeElement).toBe(stops(0, 1)[0])
    press(stops(0, 1)[0], "ArrowLeft", {}, g)
    expect(document.activeElement).toBe(at(0, 0))
    stops(0, 1)[2].focus()
    const out = press(stops(0, 1)[2], "Escape", {}, g)
    expect([document.activeElement, vi.mocked(out.preventDefault).mock.calls.length]).toEqual([at(0, 1), 1])
  })

  it("leaves Enter alone on a cell with nothing in it to go to, as a reader's link cell, whose chips are names", () => {
    const { at, g } = chipRows()
    at(0, 1).innerHTML = '<span data-relation-chip=""><span>Record 01</span></span>'
    at(0, 1).focus()
    const enter = press(at(0, 1), "Enter", {}, g)
    expect([document.activeElement, vi.mocked(enter.preventDefault).mock.calls.length]).toEqual([at(0, 1), 0])
    // Escape on the cell itself is not the chips' way out: it goes by.
    expect(press(at(0, 1), "Escape", {}, g).preventDefault).not.toHaveBeenCalled()
  })
})

// V-1368: Enter on a cell at rest that is itself a button (a select's, a
// multi-select's, a date's: every button kind, one rule) is the grid's, as its
// click is: the cell comes to life, its live button takes the focus and is
// clicked, so its picker opens, on that one Enter. The browser's own click went
// to the button at rest, which the live cell then took from under the focus.
// Before the live cells land, the grid holds it and plays it once they do.
describe("Enter on a cell at rest that is itself a button (V-1368)", () => {
  /** A select's cell (0:0) and a date's (0:1) at rest, each brought to life drawn anew (as React draws the live cell over it), its live button's click opening its picker. */
  function buttonRow() {
    const rest = (c: number, text: string) => `<button type="button" data-cell="0:${c}" data-rest="">${text}</button>`
    document.body.innerHTML = `<table><tbody><tr data-row="r0"><td data-field="stage" data-kind="button">${rest(0, "To do")}</td><td data-field="due" data-kind="button">${rest(1, "1 Dec")}</td></tr></tbody></table>`
    const opened: string[] = []
    const bringToLife = vi.fn((td: Element | null) => {
      const was = td?.querySelector<HTMLElement>("button[data-rest]")
      if (!was) return false
      const button = document.createElement("button")
      button.type = "button"
      button.dataset.cell = was.dataset.cell
      button.textContent = was.textContent
      button.addEventListener("click", () => opened.push(button.dataset.cell!))
      was.replaceWith(button)
      return true
    })
    const at = (c: number) => document.querySelector<HTMLElement>(`[data-cell="0:${c}"]`)!
    return { at, opened, table: document.querySelector("table")!, g: { ...gridHost(), rows: 1, cols: 2, bringToLife } }
  }
  /** Where the focus is (the live cell's button, the one at rest, or elsewhere) and which pickers opened. */
  const after = (at: (c: number) => HTMLElement, c: number, opened: string[]) => ({
    focus: document.activeElement === at(c) ? (at(c).hasAttribute("data-rest") ? "the cell at rest" : "the live cell") : (document.activeElement?.tagName ?? "nothing"),
    opened,
  })

  it("opens a select's or a date's cell at rest on one Enter, live: the key taken, the live button focused and its picker opened once", () => {
    for (const c of [0, 1]) {
      const { at, opened, g } = buttonRow()
      at(c).focus()
      const enter = keyOn(at(c), "Enter")
      gridKeyDown(enter, g)
      expect({ taken: vi.mocked(enter.preventDefault).mock.calls.length, ...after(at, c, opened) }).toEqual({ taken: 1, focus: "the live cell", opened: [`0:${c}`] })
    }
  })

  it("holds that Enter till the live cells land, then opens the cell's picker once, the focus in it (the held path)", () => {
    const { at, opened, table, g } = buttonRow()
    at(0).focus()
    const couldNot = vi.fn()
    expect(waitsForLiveCells({ key: "Enter" }, at(0))).toBe(true)
    playHeld([{ key: "Enter", from: at(0) }], table, g, couldNot)
    expect({ ...after(at, 0, opened), couldNot: couldNot.mock.calls.length }).toEqual({ focus: "the live cell", opened: ["0:0"], couldNot: 0 })
  })

  it("leaves Shift+Enter, a live button's own Enter and a control the grid disables as they were", () => {
    const shift = buttonRow()
    shift.at(0).focus()
    const up = keyOn(shift.at(0), "Enter", { shiftKey: true })
    gridKeyDown(up, shift.g)
    expect([vi.mocked(up.preventDefault).mock.calls.length, shift.g.bringToLife.mock.calls.length, waitsForLiveCells({ key: "Enter", shiftKey: true }, shift.at(0))]).toEqual([0, 0, false])
    const own = buttonRow()
    own.g.bringToLife(own.at(0).closest("td"))
    own.at(0).focus()
    const enter = keyOn(own.at(0), "Enter")
    gridKeyDown(enter, own.g)
    // Its own: the browser clicks it, which opens its picker.
    expect([vi.mocked(enter.preventDefault).mock.calls.length, own.opened, waitsForLiveCells({ key: "Enter" }, own.at(0))]).toEqual([0, [], false])
    const off = buttonRow()
    off.at(1).focus()
    const no = keyOn(off.at(1), "Enter")
    gridKeyDown(no, { ...off.g, disabled: () => true })
    expect([vi.mocked(no.preventDefault).mock.calls.length, off.opened]).toEqual([0, []])
  })
})

// CR-498 LOW-2: Tab passes a cell whose control takes no focus (a reader's
// checkbox, disabled) by the grid's own word for that cell, so a row the grid
// hasn't drawn yet is passed as a drawn one is, and a Tab never lands on a box
// that can't take it.
describe("Tab past a reader's checkbox, drawn or not (CR-498)", () => {
  /** A reader's three columns (a checkbox, a text box, a checkbox), only the rows in `drawn` in the page. */
  function readerRows(drawn: number[]) {
    const tick = (r: number, c: number) => `<td data-field="f${c}" data-kind="checkbox"><label><input type="checkbox" disabled data-cell="${r}:${c}" aria-label="Paid"></label></td>`
    const row = (r: number) =>
      `<tr data-row="r${r}">${tick(r, 0)}<td data-field="f1" data-kind="text"><input data-cell="${r}:1" readonly aria-label="Item"></td>${tick(r, 2)}</tr>`
    document.body.innerHTML = `<table><tbody>${drawn.map(row).join("")}</tbody></table>`
    const g = { ...gridHost(), rows: 3, cols: 3, disabled: (_row: number, col: number) => col !== 1 }
    return { at: (r: number, c: number) => document.querySelector<HTMLElement>(`[data-cell="${r}:${c}"]`)!, g }
  }

  it("goes on Tab from a box past its row's checkbox and the next row's to that row's box, and back so on Shift+Tab, the rows around drawn or not", () => {
    for (const drawn of [[0, 1, 2], [1]]) {
      const { at, g } = readerRows(drawn)
      const tab = keyOn(at(1, 1), "Tab")
      gridKeyDown(tab, g)
      gridKeyDown(keyOn(at(1, 1), "Tab", { shiftKey: true }), g)
      expect({ drawn, to: g.focusCell.mock.calls }).toEqual({
        drawn,
        to: [
          [2, 1],
          [0, 1],
        ],
      })
      expect(tab.preventDefault).toHaveBeenCalled()
    }
  })
})

// V-1648: a cell's own stops past it in its td (the unsaved mark) are the
// grid's Tab stops after that cell. From a mark, Tab goes on as from its cell:
// past a cell the grid skips, and out of the grid after the last (CR-695).
describe("Tab from a cell's mark (V-1648)", () => {
  /** One row of three text cells, a mark past each cell in `marked`; the grid skips `disabled`. */
  function markedRow(marked: number[], disabled: number[] = []) {
    const td = (c: number) =>
      `<td data-field="f${c}" data-kind="text"><input data-cell="0:${c}" aria-label="C${c}"${disabled.includes(c) ? " disabled" : ""}>${
        marked.includes(c) ? `<button type="button" aria-label="Retry saving C${c}"></button>` : ""
      }</td>`
    document.body.innerHTML = `<table><tbody><tr data-row="r0">${[0, 1, 2].map(td).join("")}</tr></tbody></table><button id="after">After</button>`
    const g = { ...gridHost(), rows: 1, cols: 3, disabled: (_row: number, col: number) => disabled.includes(col) }
    const press = (el: HTMLElement, key: string, mods: Partial<GridKey> = {}) => {
      el.focus()
      const k = keyOn(el, key, mods)
      gridKeyDown(k, g)
      return { took: vi.mocked(k.preventDefault).mock.calls.length > 0, at: document.activeElement }
    }
    return {
      g,
      press,
      cell: (c: number) => document.querySelector<HTMLElement>(`[data-cell="0:${c}"]`)!,
      mark: (c: number) => document.querySelector<HTMLElement>(`[aria-label="Retry saving C${c}"]`)!,
    }
  }

  it("passes a cell the grid skips on Tab from the mark before it, and Shift+Tab over it lands back on the mark", () => {
    const { g, press, cell, mark } = markedRow([0], [1])
    expect(press(mark(0), "Tab")).toEqual({ took: true, at: cell(2) })
    expect(g.focusCell).toHaveBeenLastCalledWith(0, 2)
    expect(press(cell(2), "Tab", { shiftKey: true })).toEqual({ took: true, at: mark(0) })
  })

  it("reaches the grid's last cell's mark on Tab, leaves the grid on the mark's Tab, and goes back to its cell on its Shift+Tab", () => {
    const { g, press, cell, mark } = markedRow([2])
    expect(press(cell(2), "Tab")).toEqual({ took: true, at: mark(2) })
    expect(press(mark(2), "Tab")).toEqual({ took: true, at: document.getElementById("after") })
    expect(g.focusCell).not.toHaveBeenCalled()
    expect(press(mark(2), "Tab", { shiftKey: true })).toEqual({ took: true, at: cell(2) })
  })
})

// V-474: keys typed at a box at rest before the live cells landed, held with
// its cell, then typed into its live box as the keys would have been.
describe("typeHeld", () => {
  /** A cell at rest in a table: its read-only box holding "Hall B", focused. */
  function restCell() {
    const table = document.createElement("table")
    table.innerHTML = '<tbody><tr data-row="r1"><td data-field="where"><input data-cell="1:1" data-rest="" readonly value="Hall B"></td><td data-field="notes"><input data-cell="1:2" data-rest="" readonly value="Print"></td></tr></tbody>'
    document.body.replaceChildren(table)
    const box = table.querySelector<HTMLInputElement>('[data-cell="1:1"]')!
    box.focus()
    // Brought to life: the same box, editable (as React draws the live cell over it).
    const bringToLife = vi.fn((td: Element | null) => {
      const b = td?.querySelector<HTMLInputElement>("input[data-rest]")
      if (!b) return false
      b.removeAttribute("data-rest")
      b.readOnly = false
      return true
    })
    return { table, box, bringToLife }
  }

  it("brings the cell to life on the first key, which replaces its text, and types the rest after it", () => {
    const { box, bringToLife } = restCell()
    const typed: string[] = []
    box.addEventListener("input", () => typed.push(box.value))
    for (const key of ["H", "a", "l", "l", " ", "C"]) expect(typeHeld(key, bringToLife)).toBe(true)
    expect(bringToLife).toHaveBeenCalledTimes(1)
    expect(box.value).toBe("Hall C")
    expect(box.hasAttribute("data-rest")).toBe(false)
    expect(document.activeElement).toBe(box)
    // React reads each as typing: an input event per key.
    expect(typed).toEqual(["H", "Ha", "Hal", "Hall", "Hall ", "Hall C"])
  })

  it("takes the selection or the character beside the caret on Backspace and Delete", () => {
    const { box, bringToLife } = restCell()
    expect(typeHeld("Backspace", bringToLife)).toBe(true)
    expect(box.value).toBe("")
    for (const key of ["a", "b", "c"]) typeHeld(key, bringToLife)
    typeHeld("Backspace", bringToLife)
    expect(box.value).toBe("ab")
    box.setSelectionRange(0, 0)
    typeHeld("Delete", bringToLife)
    expect(box.value).toBe("b")
  })

  it("types where the focus is now, as a held Enter or Tab left it (CR-214); nothing outside a cell, nor when it can't come to life", () => {
    const { table, bringToLife } = restCell()
    const notes = table.querySelector<HTMLInputElement>('[data-cell="1:2"]')!
    notes.focus()
    for (const key of ["I", "n", "k"]) expect(typeHeld(key, bringToLife)).toBe(true)
    expect(notes.value).toBe("Ink")
    expect(table.querySelector<HTMLInputElement>('[data-cell="1:1"]')!.value).toBe("Hall B")
    notes.blur()
    expect(typeHeld("H", bringToLife)).toBe(false)
    const { box } = restCell()
    expect(typeHeld("H", () => false)).toBe(false)
    expect(box.value).toBe("Hall B")
  })

  it("presses a key held after the typed ones on what holds the focus, as the key", () => {
    const { box } = restCell()
    const seen: string[] = []
    document.body.addEventListener("keydown", (e) => seen.push(`${e.key}${e.shiftKey ? "+shift" : ""}`))
    pressHeld(box, { key: "Enter", shiftKey: true })
    pressHeld(box, { key: "Tab" })
    expect(seen).toEqual(["Enter+shift", "Tab"])
  })

  it("plays a held click where it was made, and types each word where it was typed or where a held click took the focus (CR-214 row 2510)", () => {
    const { table, box, bringToLife } = restCell()
    const next = table.querySelector<HTMLInputElement>('[data-cell="1:2"]')!
    const g = { bringToLife } as unknown as GridKeyHost
    const couldNot = vi.fn()
    const word = (w: string, cell: string) => [...w].map((key) => ({ key, cell }))
    // A mouse's: the click waited, so the focus stayed and "Lan" was held as 1:1's.
    const click = { detail: 1, target: next, preventDefault() {}, stopPropagation() {} }
    playHeld([...word("Ink", "1:1"), { click }, ...word("Lan", "1:1")], table, g, couldNot)
    expect([box.value, next.value, couldNot.mock.calls.length]).toEqual(["Ink", "Lan", 0])
    // A finger's: its tap moved the focus at once, so each word was held with its own cell.
    const tapped = restCell()
    const other = tapped.table.querySelector<HTMLInputElement>('[data-cell="1:2"]')!
    other.focus()
    playHeld([...word("Ink", "1:1"), ...word("Lan", "1:2")], tapped.table, { bringToLife: tapped.bringToLife } as unknown as GridKeyHost, couldNot)
    expect([tapped.box.value, other.value, couldNot.mock.calls.length]).toEqual(["Ink", "Lan", 0])
  })

  it("types a word held after a move or a click with no word before it where that took the focus, never in the cell it left (CR-215 row 2513)", () => {
    const couldNot = vi.fn()
    // Each held as the grid holds it: with what held the focus then (`from`).
    const word = (w: string, cell: string, from: Element) => [...w].map((key) => ({ key, cell, from }))
    const three = () => {
      const c = restCell()
      c.table.querySelector("tr")!.insertAdjacentHTML("beforeend", '<td data-field="extra"><input data-cell="1:3" data-rest="" readonly value="Lanyards"></td>')
      const at = (id: string) => c.table.querySelector<HTMLInputElement>(`[data-cell="${id}"]`)!
      return { ...c, at }
    }
    const values = (c: ReturnType<typeof three>) => ["1:1", "1:2", "1:3"].map((id) => c.at(id).value)
    // A held ArrowRight: the focus stayed on 1:1 while it waited, so "Pr" was held as 1:1's.
    const moved = three()
    playHeld([{ key: "ArrowRight", from: moved.box }, ...word("Pr", "1:1", moved.box)], moved.table, gridHost(), couldNot)
    expect(values(moved)).toEqual(["Hall B", "Pr", "Lanyards"])
    // A held Tab moves on to the next cell (V-1152), before the word.
    const tabbed = three()
    playHeld([{ key: "Tab", from: tabbed.box }, ...word("Pr", "1:1", tabbed.box)], tabbed.table, gridHost(), couldNot)
    expect(values(tabbed)).toEqual(["Hall B", "Pr", "Lanyards"])
    // A held click on 1:3, the same.
    const clicked = three()
    const click = { detail: 1, target: clicked.at("1:3"), preventDefault() {}, stopPropagation() {} }
    playHeld([{ click, from: clicked.box }, ...word("Ox", "1:1", clicked.box)], clicked.table, gridHost(), couldNot)
    expect(values(clicked)).toEqual(["Hall B", "Print", "Ox"])
    // A finger's tap on 1:3 after the held move moved the focus itself: the word goes where it was typed.
    const tapped = three()
    tapped.at("1:3").focus()
    playHeld([{ key: "ArrowRight", from: tapped.box }, ...word("Ox", "1:3", tapped.at("1:3"))], tapped.table, gridHost(), couldNot)
    expect(values(tapped)).toEqual(["Hall B", "Print", "Ox"])
    // A tap on 1:2, which the replayed move then leaves for 1:3: the word stays in 1:2, where it was typed (CR-217).
    const left = three()
    left.at("1:2").focus()
    playHeld([{ key: "ArrowRight", from: left.box }, ...word("Ox", "1:2", left.at("1:2"))], left.table, { ...gridHost(), cols: 4 }, couldNot)
    expect(values(left)).toEqual(["Hall B", "Ox", "Lanyards"])
    expect(document.activeElement).toBe(left.at("1:2"))
    expect(couldNot).not.toHaveBeenCalled()
  })

  it("moves on a held Tab nothing took, as the browser's own: the box it leaves saves on its blur, the next box all selected; Shift+Tab goes back (CR-214 row 2508)", () => {
    const { table, box } = restCell()
    const next = table.querySelector<HTMLInputElement>('[data-cell="1:2"]')!
    const blurs = vi.fn()
    box.addEventListener("blur", blurs)
    pressHeld(box, { key: "Tab" })
    expect(document.activeElement).toBe(next)
    expect(blurs).toHaveBeenCalledTimes(1)
    expect([next.selectionStart, next.selectionEnd]).toEqual([0, "Print".length])
    pressHeld(next, { key: "Tab", shiftKey: true })
    expect(document.activeElement).toBe(box)
    // One a box took for itself stays, and so does one with Ctrl, Alt or Meta (the browser's or the system's).
    box.addEventListener("keydown", (e) => e.preventDefault(), { once: true })
    pressHeld(box, { key: "Tab" })
    for (const mod of ["ctrlKey", "altKey", "metaKey"] as const) pressHeld(box, { key: "Tab", [mod]: true })
    expect(document.activeElement).toBe(box)
  })
})

// V-1716: under a finger a cell's text box takes no tap until it has the focus (table.css), so a tap meets the cell's
// box. One made before the live cells landed was held (DataTableGrid's onRestClick) and played, or made after its
// press found them not in yet, and opened nothing: the cell stayed at rest, its text box read-only.
describe("a finger's tap on a cell's box at rest (V-1716)", () => {
  /** A text cell at rest in its box; brought to life, drawn anew, its live box's own click opens its text box (cellFaces' textMarkup). */
  function boxAtRest(extra = "") {
    const table = document.createElement("table")
    const box = (rest: boolean) => `<div data-cell-box="" tabindex="-1"><input data-cell="0:1"${rest ? ' data-rest="" readonly' : ""} value="1200">${extra}</div>`
    table.innerHTML = `<tbody><tr data-row="r1"><td data-field="cost">${box(true)}</td></tr></tbody>`
    document.body.replaceChildren(table)
    const td = table.querySelector("td")!
    const opened: string[] = []
    const bringToLife = vi.fn((cell: Element | null) => {
      if (cell !== td || !td.querySelector("[data-rest]")) return false
      td.innerHTML = box(false)
      const live = td.querySelector<HTMLElement>("[data-cell-box]")!
      live.addEventListener("click", (e) => {
        if (e.target !== live) return
        live.querySelector("input")!.focus()
        opened.push("0:1")
      })
      return true
    })
    return { table, td, box: td.querySelector<HTMLElement>("[data-cell-box]")!, bringToLife, opened }
  }
  const tap = (target: Element) => ({ detail: 1, target, preventDefault: vi.fn(), stopPropagation: vi.fn() })
  const input = () => document.querySelector<HTMLInputElement>('[data-cell="0:1"]')!

  it("held till the live cells land, brings its cell to life and opens its text box", () => {
    const { table, box, bringToLife, opened } = boxAtRest()
    const couldNot = vi.fn()
    playHeld([{ click: tap(box) }], table, { bringToLife } as unknown as GridKeyHost, couldNot)
    expect([bringToLife.mock.calls.length, opened, couldNot.mock.calls.length]).toEqual([1, ["0:1"], 0])
    expect(document.activeElement).toBe(input())
    expect(input().readOnly).toBe(false)
  })

  it("made once they are in, its press before them, the same", () => {
    const { box, bringToLife, opened } = boxAtRest()
    const e = tap(box)
    cellClick(e, bringToLife)
    expect([bringToLife.mock.calls.length, opened, e.preventDefault.mock.calls.length]).toEqual([1, ["0:1"], 1])
    expect(document.activeElement).toBe(input())
  })

  it("goes by on a live cell's box, which opens by its own click", () => {
    const { box, bringToLife } = boxAtRest()
    input().removeAttribute("data-rest")
    const e = tap(box)
    cellClick(e, bringToLife)
    expect([bringToLife.mock.calls.length, e.preventDefault.mock.calls.length]).toEqual([0, 0])
  })

  it("never takes a tap on a control of the box's own beside its text box", () => {
    const { table, td, bringToLife, opened } = boxAtRest('<button type="button" data-chip-remove="">Remove</button>')
    const e = tap(td.querySelector("button")!)
    playHeld([{ click: e }], table, { bringToLife } as unknown as GridKeyHost, vi.fn())
    expect([bringToLife.mock.calls.length, opened.length, e.preventDefault.mock.calls.length]).toEqual([0, 0, 0])
    expect(input().hasAttribute("data-rest")).toBe(true)
  })

  it("a checkbox's cell at rest, its held tap played, ticks it once", () => {
    const table = document.createElement("table")
    const box = (rest: boolean) => `<label><input type="checkbox" data-cell="0:2"${rest ? ' data-rest=""' : ""}></label>`
    table.innerHTML = `<tbody><tr data-row="r1"><td data-field="done">${box(true)}</td></tr></tbody>`
    document.body.replaceChildren(table)
    const td = table.querySelector("td")!
    const changes: boolean[] = []
    const bringToLife = vi.fn((cell: Element | null) => {
      if (cell !== td || !td.querySelector("[data-rest]")) return false
      td.innerHTML = box(false)
      const live = td.querySelector<HTMLInputElement>("input")!
      live.addEventListener("change", () => changes.push(live.checked))
      return true
    })
    playHeld([{ click: tap(td.querySelector("input")!) }], table, { bringToLife } as unknown as GridKeyHost, vi.fn())
    expect([bringToLife.mock.calls.length, changes]).toEqual([1, [true]])
  })
})
