import * as React from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"

import { Dialog, DialogContent, DialogTitle } from "./dialog"
import { Drawer, DrawerContent, DrawerTitle } from "./drawer"

// A dialog's or a sheet's own form drawn, in React's tree, inside another form:
// React carries the inner form's submit up that tree, through the portal, so it
// ran the outer form's onSubmit too (CODE-REVIEWER-894, 9 Dec: Custom repeat in
// New event's form, Add widget in the phone's filter sheet). The house dialog's
// and sheet's content stop a submit at their edge, and a caller's own onSubmit
// on the content still runs.
afterEach(cleanup)

function inner(sent: () => void) {
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        sent()
      }}
    >
      <button type="submit">Done</button>
    </form>
  )
}

describe("a form in a house overlay drawn inside another form", () => {
  it("a dialog's: its submit runs its own form and the content's onSubmit, never the form outside", () => {
    const outer = vi.fn((e: React.FormEvent) => e.preventDefault())
    const own = vi.fn()
    const content = vi.fn()
    render(
      <form onSubmit={outer}>
        <Dialog open>
          <DialogContent aria-describedby={undefined} onSubmit={content}>
            <DialogTitle>Repeat</DialogTitle>
            {inner(own)}
          </DialogContent>
        </Dialog>
      </form>,
    )
    fireEvent.click(screen.getByRole("button", { name: "Done" }))
    expect({ own: own.mock.calls.length, content: content.mock.calls.length, outer: outer.mock.calls.length }).toEqual({ own: 1, content: 1, outer: 0 })
  })

  it("a sheet's: its submit runs its own form, never the form outside", () => {
    const outer = vi.fn((e: React.FormEvent) => e.preventDefault())
    const own = vi.fn()
    render(
      <form onSubmit={outer}>
        <Drawer open>
          <DrawerContent aria-describedby={undefined} header={<DrawerTitle>Widget</DrawerTitle>}>
            {inner(own)}
          </DrawerContent>
        </Drawer>
      </form>,
    )
    fireEvent.click(screen.getByRole("button", { name: "Done" }))
    expect({ own: own.mock.calls.length, outer: outer.mock.calls.length }).toEqual({ own: 1, outer: 0 })
  })
})
