import { describe, expect, it } from "vitest"
import { reach } from "../../scripts/fluidity/reach.mjs"

// H-B size (claude-boards-02, WHITEBOARD-LEAD-194 23 Nov): the extract dialog (channel, chat, the recording embed, the
// palette and the board) lets a person set each draft's owner and date only when its caller opts in with `owners` (a
// board's themes). Imported statically, the owner and date editors (TaskAssigneePicker, DateProperty and the date picker
// under them) loaded with the dialog for every caller: its lazy group grew 12.3 -> 26.2 KB gz, and Turbopack re-cut other
// groups around it (+47 KB whole static). So the dialog reaches them only by import(), when owners are set.
describe("the extract dialog's own chunk", () => {
  it("reaches no owner or date editor statically: they load only when a caller sets owners", () => {
    const files = reach("components/ai/ExtractTasksDialog.tsx")
    expect(["components/task/taskAssigneePicker.tsx", "components/task/taskDateField.tsx"].filter((f) => files.has(f))).toEqual([])
  })
})
