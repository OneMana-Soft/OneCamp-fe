import { describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import { join } from "node:path"

// Forward's optional note folds its formatting behind one button, as every
// message box does; the dialog showed all thirteen formatting icons.
describe("the forward dialog's note", () => {
  it("folds its formatting", () => {
    // The note is ForwardFields' (components/dialog/forwardFields), shared with the phone's forward page;
    // the dialog asks it to fold, and it hands that to its message box.
    const dialog = readFileSync(join(__dirname, "forwardMessage.tsx"), "utf8")
    const fields = readFileSync(join(__dirname, "forwardFields.tsx"), "utf8")
    expect(dialog).toMatch(/<ForwardFields\b[^>]*\btoggleToolbar\b/)
    expect(fields).toMatch(/editable=\{true\}[\s\S]{0,200}toggleToolbar=\{toggleToolbar\}/)
  })
})

// DESIGN-REVIEWER-1 (9 Dec, uxa1 #1): the dialog's grey footer stopped 30px
// above its bottom edge, with a strip of the dialog under it. A space-y-* on the
// content gives every child but the last (the corner close) a bottom margin from
// Tailwind's utilities layer, which beats the footer's bleed to the edge
// (app/styles/admin/feedback.css, .v3-dlg-footer); the grid's gap spaces the fields.
describe("the forward dialog's footer", () => {
  it("reaches the dialog's edge: its content takes no space-y", () => {
    const dialog = readFileSync(join(__dirname, "forwardMessage.tsx"), "utf8")
    const content = dialog.match(/<DialogContent\b[^>]*>/)?.[0] ?? ""
    expect(content).toContain("className=")
    expect(content).not.toMatch(/\bspace-y-/)
  })
})
