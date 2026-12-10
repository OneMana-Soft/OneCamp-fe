import { describe, expect, it } from "vitest"
import { draftProblem } from "@/lib/rules/draft"
import { conditionText, ruleSentence, sentenceText, suggestedName, triggerText } from "@/lib/rules/sentence"
import { cellField, newCellCondition, newSetCells, rowBlankDraft, rowStepProblem, type RowCatalogue } from "@/lib/rules/rows"
import { ruleCatalogue } from "@/lib/tables/ruleCatalogue"
import { optionsOf, type TableField } from "@/services/tableService"
import { pinTestClock } from "@/lib/testing/testClock"

pinTestClock()

// A table's rules (#83, rules83): rows' triggers, cell conditions and set_cells, said and checked as the server reads them.
const cat: RowCatalogue = {
  fields: [
    { id: "s", name: "Stage", kind: "option", options: ["Lead", "Won"], settable: true },
    { id: "p", name: "Paid", kind: "checkbox", settable: true },
    { id: "f", name: "Total", kind: "text", settable: false },
  ],
}
const names = { field: (id: string) => cat.fields.find((f) => f.id === id)?.name }

describe("a table rule said", () => {
  it("names the row's trigger, its watched fields and how it was made", () => {
    expect(triggerText({ trigger_type: "row_created", trigger_config: {} })).toBe("a row is added")
    expect(triggerText({ trigger_type: "row_created", trigger_config: { source: "api" } })).toBe("a row is added through the API")
    expect(triggerText({ trigger_type: "row_changed", trigger_config: { fields: ["s", "p"] } }, names)).toBe("a row's Stage or Paid changes")
    expect(triggerText({ trigger_type: "row_changed", trigger_config: { fields: ["gone"] } }, names)).toBe("a row's a field changes")
  })

  it("says each of the six tests on a cell, a tick as ticked", () => {
    const say = (op: string, value?: string, id = "s") => conditionText({ field: cellField(id), op: op as never, value }, names)
    expect(say("is", "Won")).toBe("Stage is ‘Won’")
    expect(say("is_not", "Won")).toBe("Stage isn't ‘Won’")
    expect(say("contains", "W")).toBe("Stage says ‘W’")
    expect(say("not_contains", "W")).toBe("Stage doesn't say ‘W’")
    expect(say("is_empty")).toBe("Stage is empty")
    expect(say("is_set")).toBe("Stage isn't empty")
    expect(say("is", "true", "p")).toBe("Paid is ticked")
    expect(say("is_not", "true", "p")).toBe("Paid is not ticked")
  })

  it("says the cells a step sets, and names a new rule from it", () => {
    const d = { ...rowBlankDraft(cat), conditions: { match: "all" as const, items: [newCellCondition(cat, "p")] } }
    expect(sentenceText(ruleSentence(d, names))).toBe("When a row is added if Paid is ticked then set Stage to ‘Lead’")
    const two = { ...d, actions: [{ type: "set_cells" as const, cells: { s: "Won", p: false } }] }
    expect(sentenceText(ruleSentence(two, names))).toBe("When a row is added if Paid is ticked then set Stage and Paid")
    expect(suggestedName(two, names)).toBe("A row is added: set Stage and Paid")
  })
})

describe("a table rule checked before it saves", () => {
  it("starts on the first field a rule may write, never a worked-out one", () => {
    expect(newSetCells(cat)).toEqual({ type: "set_cells", cells: { s: "Lead" } })
    expect(newSetCells({ fields: [cat.fields[2]] })).toEqual({ type: "set_cells", cells: {} })
  })

  it("refuses a step that sets nothing, too much, or a number that isn't one, and a cell test without a value", () => {
    expect(rowStepProblem({ type: "set_cells", cells: {} })).toBe("Pick the cells the rule sets.")
    const many = Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`f${i}`, "x"]))
    expect(rowStepProblem({ type: "set_cells", cells: many })).toBe("A step sets at most 20 cells.")
    expect(rowStepProblem({ type: "set_cells", cells: { n: Number.NaN } })).toBe("Fill in each cell it sets.")
    const d = { ...rowBlankDraft(cat), name: "x" }
    expect(draftProblem(d)).toBe("")
    expect(draftProblem({ ...d, actions: [{ type: "set_cells", cells: {} }] })).toBe("Pick the cells the rule sets.")
    expect(draftProblem({ ...d, conditions: { items: [{ field: cellField("s"), op: "is", value: " " }] } })).toBe("Fill in each condition's value.")
    expect(draftProblem({ ...d, conditions: { items: [{ field: cellField("s"), op: "is_empty" }] } })).toBe("")
  })
})

describe("a table's fields as its rules offer them", () => {
  const f = (id: string, type: TableField["type"], position: number, over: Partial<TableField> = {}): TableField => ({ id, table_id: "t", name: id, type, config: "{}", position, ...over })
  it("tests what reads as text, sets only what's stored, and offers no link, person, file or deleted field", () => {
    const got = ruleCatalogue([
      f("b", "select", 2, { config: JSON.stringify({ options: [{ label: "One" }, { id: "x", label: "Two" }] }) }),
      f("a", "text", 1),
      f("c", "formula", 3),
      f("d", "person", 4),
      f("e", "relation", 5),
      f("g", "attachment", 6),
      f("h", "date", 7, { deleted_at: "2026-12-01T00:00:00Z" }),
      f("i", "multi_select", 8),
    ], optionsOf)
    expect(got.fields).toEqual([
      { id: "a", name: "a", kind: "text", settable: true },
      { id: "b", name: "b", kind: "option", settable: true, options: ["One", "Two"] },
      { id: "c", name: "c", kind: "text", settable: false },
      { id: "i", name: "i", kind: "options", settable: true, options: [] },
    ])
  })
})
