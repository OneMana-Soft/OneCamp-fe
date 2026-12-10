import * as React from "react"
import * as DialogPrimitive from "@radix-ui/react-dialog"
import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"

import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from "./alert-dialog"
import { Dialog, DialogContent, DialogTitle } from "./dialog"
import { Drawer, DrawerContent, DrawerTitle } from "./drawer"
import { Popover, PopoverAnchor, PopoverContent } from "./popover"
import { Sheet, SheetContent, SheetTitle } from "./sheet"
import { stayUnderLayers, useReturnFocus } from "./returnFocus"
import { installPointerEvent } from "@/lib/testing/pointerEvent"

// The late tap (UX review 7 Dec, A20; MAIN CR 4930). A confirm (an
// alertdialog, the shell's, so in a React tree of its own) asked over a sheet
// or a dialog: on a phone Radix waits for the click to tell a tap outside, and
// at 390 by touch that click came once the confirm had answered and gone, so
// the sheet under it took the tap on the confirm's button as one outside and
// closed too. Keep the time closed Find a better time's sheet, and Cancel
// closed the Share sheet (both caught by a 390 e2e). Every overlay passes
// useReturnFocus, which now keeps it under a layer above.

installPointerEvent()
afterEach(cleanup)

const FINGER = { button: 0, pointerType: "touch", pointerId: 7, isPrimary: true }

/** A finger's tap, as a phone's browser sends it: down, up, then the click. */
function tap(el: Element) {
  fireEvent.pointerDown(el, FINGER)
  fireEvent.pointerUp(el, FINGER)
  fireEvent.click(el, { detail: 1 })
}

/** Radix listens for a press outside a layer from a task after it opens. */
const settle = () => act(() => new Promise<void>((done) => setTimeout(done, 0)))

/** The shell's confirm, in a root of its own, taken off the page as it answers (components/ui/UnifiedUIManager). */
function Confirm({ onAnswer, answer }: { onAnswer: (yes: boolean) => void; answer: React.MutableRefObject<(yes: boolean) => void> }) {
  const [open, setOpen] = React.useState(true)
  answer.current = (yes) => {
    onAnswer(yes)
    setOpen(false)
  }
  return open ? (
    <AlertDialog open>
      <AlertDialogContent>
        <AlertDialogTitle>Stop billing this project?</AlertDialogTitle>
        <AlertDialogDescription>Its rates are cleared.</AlertDialogDescription>
        <AlertDialogCancel onClick={() => answer.current(false)}>Keep billing</AlertDialogCancel>
        <AlertDialogAction onClick={() => answer.current(true)}>Stop billing</AlertDialogAction>
      </AlertDialogContent>
    </AlertDialog>
  ) : null
}

/** The confirm, asked over what is open; `byFinger` answers it as a phone did. */
async function askOver() {
  const onAnswer = vi.fn()
  const answer: React.MutableRefObject<(yes: boolean) => void> = { current: () => {} }
  render(<Confirm onAnswer={onAnswer} answer={answer} />, { container: document.body.appendChild(document.createElement("div")) })
  await screen.findByRole("alertdialog", { name: "Stop billing this project?" })
  await settle()
  /** The finger goes down and up on the button, the confirm answers and goes, and the click Radix waits for lands after. */
  const byFinger = async (button: string, yes: boolean) => {
    const el = screen.getByRole("button", { name: button })
    fireEvent.pointerDown(el, FINGER)
    fireEvent.pointerUp(el, FINGER)
    await act(async () => answer.current(yes))
    fireEvent.click(document.body, { detail: 1 })
  }
  return { onAnswer, byFinger }
}

/** A sheet built by hand from Radix's parts (a channel's details), with the overlays' shared props. */
function HandBuilt({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const back = useReturnFocus()
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay data-scrim="" />
        <DialogPrimitive.Content aria-describedby={undefined} {...back}>
          <DialogPrimitive.Title>Rates</DialogPrimitive.Title>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}

type Under = (p: { open: boolean; onOpenChange: (o: boolean) => void }) => React.ReactElement

const UNDER: Array<[string, Under]> = [
  [
    "a dialog",
    (p) => (
      <Dialog {...p}>
        <DialogContent aria-describedby={undefined}>
          <DialogTitle>Rates</DialogTitle>
        </DialogContent>
      </Dialog>
    ),
  ],
  [
    "a sheet",
    (p) => (
      <Sheet {...p}>
        <SheetContent aria-describedby={undefined}>
          <SheetTitle>Rates</SheetTitle>
        </SheetContent>
      </Sheet>
    ),
  ],
  [
    "a phone's drawer",
    (p) => (
      <Drawer {...p}>
        <DrawerContent aria-describedby={undefined} header={<DrawerTitle>Rates</DrawerTitle>}>
          <p>Hourly</p>
        </DrawerContent>
      </Drawer>
    ),
  ],
  ["a sheet built by hand", (p) => <HandBuilt {...p} />],
]

function Opened({ Shape, onClose }: { Shape: Under; onClose: () => void }) {
  const [open, setOpen] = React.useState(true)
  return (
    <Shape
      open={open}
      onOpenChange={(o) => {
        if (!o) onClose()
        setOpen(o)
      }}
    />
  )
}

describe.each(UNDER)("a confirm asked over %s, answered by a finger", (_, Shape) => {
  it.each([["Keep billing", false], ["Stop billing", true]] as const)("%s leaves what it was asked over open", async (button, yes) => {
    const onClose = vi.fn()
    render(<Opened Shape={Shape} onClose={onClose} />)
    const under = await screen.findByRole("dialog", { name: "Rates" })
    await settle()
    const { onAnswer, byFinger } = await askOver()
    await byFinger(button, yes)
    expect(onAnswer).toHaveBeenCalledWith(yes)
    await settle()
    expect(screen.queryByRole("alertdialog")).toBeNull()
    expect(onClose).not.toHaveBeenCalled()
    expect(under).toHaveAttribute("data-state", "open")
  })

  // A focus moved into a layer above is not one outside (MAIN, 9 Dec): the confirm's first focus, Radix's own on
  // Cancel as a destructive ask keeps it, leaves what it was asked over open. The rule already held it (a modal's
  // onFocusOutside is prevented, and stayUnderLayers sees the focus inside [role$=dialog]): this pins it.
  it("its first focus, on Cancel, leaves what it was asked over open", async () => {
    const onClose = vi.fn()
    render(<Opened Shape={Shape} onClose={onClose} />)
    const under = await screen.findByRole("dialog", { name: "Rates" })
    await settle()
    await askOver()
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Keep billing" })))
    await settle()
    expect(onClose).not.toHaveBeenCalled()
    expect(under).toHaveAttribute("data-state", "open")
  })

  it("still closes on a tap outside every layer", async () => {
    const onClose = vi.fn()
    render(<Opened Shape={Shape} onClose={onClose} />)
    await screen.findByRole("dialog", { name: "Rates" })
    await settle()
    tap(document.body)
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
  })
})

/**
 * A layer above that is not a confirm (CODE-REVIEWER-891, 3): a plain dialog the shell's manager draws (`isOpen &&`,
 * gone at once with no exit, as the confirm was), or a popover, each in a root of its own, closed by a finger on its
 * own button: the click Radix waits for lands once it has gone.
 */
function Above({ kind, close }: { kind: "dialog" | "popover"; close: React.MutableRefObject<() => void> }) {
  const [open, setOpen] = React.useState(true)
  close.current = () => setOpen(false)
  if (!open) return null
  return kind == "dialog" ? (
    <Dialog open>
      <DialogContent aria-describedby={undefined}>
        <DialogTitle>Add people</DialogTitle>
        <button type="button">Done</button>
      </DialogContent>
    </Dialog>
  ) : (
    <Popover open>
      <PopoverAnchor />
      <PopoverContent aria-label="Add people">
        <button type="button">Done</button>
      </PopoverContent>
    </Popover>
  )
}

describe.each(UNDER)("a layer above %s that is not a confirm, closed by a finger", (_, Shape) => {
  it.each(["dialog", "popover"] as const)("a %s leaves what it was drawn over open", async (kind) => {
    const onClose = vi.fn()
    render(<Opened Shape={Shape} onClose={onClose} />)
    const under = await screen.findByRole("dialog", { name: "Rates" })
    await settle()
    const close: React.MutableRefObject<() => void> = { current: () => {} }
    render(<Above kind={kind} close={close} />, { container: document.body.appendChild(document.createElement("div")) })
    const done = await screen.findByRole("button", { name: "Done" })
    await settle()
    fireEvent.pointerDown(done, FINGER)
    fireEvent.pointerUp(done, FINGER)
    await act(async () => close.current())
    fireEvent.click(document.body, { detail: 1 })
    await settle()
    expect(screen.queryByRole("button", { name: "Done" })).toBeNull()
    expect(onClose).not.toHaveBeenCalled()
    expect(under).toHaveAttribute("data-state", "open")
  })
})

describe("an overlay's own onInteractOutside, passed through stayUnderLayers", () => {
  it("hears a tap outside, and not one in the layer above", async () => {
    const own = vi.fn((e: Event) => e.preventDefault())
    const onOpenChange = vi.fn()
    render(
      <Dialog open onOpenChange={onOpenChange}>
        <DialogContent aria-describedby={undefined} onInteractOutside={stayUnderLayers(own)}>
          <DialogTitle>Rates</DialogTitle>
        </DialogContent>
      </Dialog>,
    )
    await screen.findByRole("dialog", { name: "Rates" })
    await settle()
    const { byFinger } = await askOver()
    await byFinger("Keep billing", false)
    await settle()
    expect(own).not.toHaveBeenCalled()
    tap(document.body)
    await waitFor(() => expect(own).toHaveBeenCalledTimes(1))
    // Its preventDefault still keeps the dialog open.
    expect(onOpenChange).not.toHaveBeenCalled()
  })
})

/**
 * A POPOVER A CONFIRM IS ASKED FROM STAYS UNDER IT (DR-4 / CR-893, 9 Dec 2026). The Display menu's Delete view asked
 * over a popover that had closed: the confirm took the focus, which the popover read as one outside, so Cancel landed
 * on the bare list. Popovers stay outside stayUnderLayers (a press in a dialog under a popover closes it, below), but
 * a confirm is above whatever is open when it asks, so a focus or a press in one never closes a popover
 * (components/ui/popover). A caller's own onInteractOutside still hears every other.
 */
function Display({ onClose, own }: { onClose: () => void; own?: (e: Event) => void }) {
  const [open, setOpen] = React.useState(true)
  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        if (!o) onClose()
        setOpen(o)
      }}
    >
      <PopoverAnchor />
      <PopoverContent aria-label="Display" onInteractOutside={own}>
        <button type="button">Delete view</button>
      </PopoverContent>
    </Popover>
  )
}

/** A popover opened in a dialog, as a field's picker is: the dialog is under it. */
function InDialog({ onClose }: { onClose: () => void }) {
  const [shown, setShown] = React.useState(false)
  return (
    <Dialog open>
      <DialogContent aria-describedby={undefined}>
        <DialogTitle>Rates</DialogTitle>
        <button type="button" onClick={() => setShown(true)}>
          Hourly
        </button>
        {shown && <Display onClose={onClose} />}
      </DialogContent>
    </Dialog>
  )
}

describe("a confirm asked from a popover (the Display menu's Delete view)", () => {
  it("its first focus leaves the popover open, and so does each answer by a finger", async () => {
    for (const [button, yes] of [["Keep billing", false], ["Stop billing", true]] as const) {
      const onClose = vi.fn()
      render(<Display onClose={onClose} />)
      const popover = await screen.findByRole("dialog", { name: "Display" })
      await settle()
      const { byFinger } = await askOver()
      await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Keep billing" })))
      await settle()
      expect(onClose, button).not.toHaveBeenCalled()
      await byFinger(button, yes)
      await settle()
      expect(onClose, button).not.toHaveBeenCalled()
      expect(popover).toHaveAttribute("data-state", "open")
      cleanup()
    }
  })

  it("answered by the mouse, leaves it open", async () => {
    const onClose = vi.fn()
    render(<Display onClose={onClose} />)
    await screen.findByRole("dialog", { name: "Display" })
    await settle()
    await askOver()
    const keep = screen.getByRole("button", { name: "Keep billing" })
    fireEvent.pointerDown(keep, { button: 0, pointerType: "mouse" })
    fireEvent.click(keep)
    await settle()
    expect(screen.queryByRole("alertdialog")).toBeNull()
    expect(onClose).not.toHaveBeenCalled()
  })

  it("still closes on a press outside, a press in a dialog under it, and a focus that leaves; its own onInteractOutside hears those", async () => {
    const own = vi.fn()
    const onClose = vi.fn()
    render(<Display onClose={onClose} own={own} />)
    await screen.findByRole("dialog", { name: "Display" })
    await settle()
    tap(document.body)
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
    expect(own).toHaveBeenCalledTimes(1)
    cleanup()
    const underClose = vi.fn()
    render(<InDialog onClose={underClose} />)
    await screen.findByRole("dialog", { name: "Rates" })
    await settle()
    fireEvent.click(screen.getByRole("button", { name: "Hourly" }))
    // The dialog's modal hides what is outside it from the reader, the popover's portal too.
    await screen.findByRole("dialog", { name: "Display", hidden: true })
    await settle()
    fireEvent.pointerDown(screen.getByRole("button", { name: "Hourly", hidden: true }), { button: 0, pointerType: "mouse" })
    await waitFor(() => expect(underClose).toHaveBeenCalledTimes(1))
    cleanup()
    const leftClose = vi.fn()
    const elsewhere = document.body.appendChild(document.createElement("button"))
    render(<Display onClose={leftClose} />)
    await screen.findByRole("dialog", { name: "Display" })
    await settle()
    act(() => elsewhere.focus())
    await waitFor(() => expect(leftClose).toHaveBeenCalledTimes(1))
    elsewhere.remove()
  })
})
