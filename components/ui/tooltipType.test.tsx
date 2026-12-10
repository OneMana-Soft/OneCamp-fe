import * as React from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"

import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import { Popover, PopoverTrigger } from "@/components/ui/popover"
import { Button } from "@/components/ui/button"

// A tooltip asChild around a Radix trigger asChild around a house Button (CODE-REVIEWER-894, 9 Dec): the
// tooltip's trigger handed Radix's Slot an explicit type: undefined, which Slot keeps over the popover
// trigger's own type="button", so the Button under both was its form's submit again.
afterEach(cleanup)

describe("a tooltip around a popover's trigger in a form", () => {
  it("keeps the type the popover's trigger gives its button, and never sends the form", () => {
    const sent = vi.fn((e: React.FormEvent) => e.preventDefault())
    render(
      <form onSubmit={sent}>
        <TooltipProvider>
          <Popover>
            <Tooltip>
              <TooltipTrigger asChild>
                <PopoverTrigger asChild>
                  <Button>Assign</Button>
                </PopoverTrigger>
              </TooltipTrigger>
              <TooltipContent>Assign</TooltipContent>
            </Tooltip>
          </Popover>
        </TooltipProvider>
      </form>,
    )
    const b = screen.getByRole("button", { name: "Assign" })
    const type = b.getAttribute("type")
    fireEvent.click(b)
    expect({ type, sent: sent.mock.calls.length }).toEqual({ type: "button", sent: 0 })
  })

  it("draws its own button as a button when it is not asChild", () => {
    const sent = vi.fn((e: React.FormEvent) => e.preventDefault())
    render(
      <form onSubmit={sent}>
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger>Help</TooltipTrigger>
            <TooltipContent>Help</TooltipContent>
          </Tooltip>
        </TooltipProvider>
      </form>,
    )
    const b = screen.getByRole("button", { name: "Help" })
    fireEvent.click(b)
    expect({ type: b.getAttribute("type"), sent: sent.mock.calls.length }).toEqual({ type: "button", sent: 0 })
  })
})
