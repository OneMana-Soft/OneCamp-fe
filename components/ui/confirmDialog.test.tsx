import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { useState } from "react"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { ConfirmAlertDialog, confirmIconFor } from "@/components/dialog/confirmAlertDialog"
import { CircleHelp, LogOut, Power, Trash2, UserMinus } from "@/lib/icons"

afterEach(cleanup)

/**
 * The confirm (design v3, admin §8 H3). A question that can lose something
 * must make the safe answer the easy one: focus starts on Cancel when the
 * action destroys, and on the action only when it doesn't. The action that
 * destroys is the one solid danger button in the app. And a confirm whose
 * action talks to the server stays open until the server answers, with the
 * failure said inside the dialog, where the person is looking, not in a
 * toast that disappears.
 */
describe("the confirm dialog", () => {
  it("focuses Cancel on a destructive confirm", () => {
    render(<ConfirmAlertDialog open onOpenChange={() => {}} title="Delete #design?" description="Its messages go too." confirmText="Delete channel" destructive />)
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Cancel" }))
  })

  it("focuses the action on a safe one", () => {
    render(<ConfirmAlertDialog open onOpenChange={() => {}} title="Publish the update?" description="Everyone sees it." confirmText="Publish" />)
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Publish" }))
  })

  it("draws a destructive action danger-solid, with a danger tile", () => {
    const { baseElement } = render(<ConfirmAlertDialog open onOpenChange={() => {}} title="Deactivate Marcus Webb?" description="He can't sign in." confirmText="Deactivate" destructive />)
    expect(screen.getByRole("button", { name: "Deactivate" }).className).toMatch(/\bbtn-danger-solid\b/)
    expect(baseElement.querySelector('[data-confirm-tile="danger"]')).not.toBeNull()
  })

  it("sits at the small width, r16 and e4, and keeps its footer off the sunken strip", () => {
    render(<ConfirmAlertDialog open onOpenChange={() => {}} title="Archive the project?" description="It leaves the sidebar." confirmText="Archive project" />)
    const dialog = screen.getByRole("alertdialog")
    expect(dialog.className).toMatch(/max-w-\[400px\]/)
    expect(dialog.className).toMatch(/rounded-\[16px\]/)
    expect(dialog.className).toMatch(/\bshadow-e4\b/)
    expect(dialog.className).not.toMatch(/(^|\s)border(\s|$)/)
    const footer = screen.getByRole("button", { name: "Cancel" }).parentElement!
    expect(footer.className).not.toMatch(/bg-sunken|v3-dlg-footer/)
  })

  it("closes at once when the action returns nothing, as it always has", () => {
    const onOpenChange = vi.fn()
    const onConfirm = vi.fn()
    render(<ConfirmAlertDialog open onOpenChange={onOpenChange} title="Leave without saving?" description="Your changes go." confirmText="Leave without saving" destructive onConfirm={onConfirm} />)
    fireEvent.click(screen.getByRole("button", { name: "Leave without saving" }))
    expect(onConfirm).toHaveBeenCalledOnce()
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it("stays open and busy while the server answers, then closes", async () => {
    let finish: () => void = () => {}
    const onOpenChange = vi.fn()
    render(<ConfirmAlertDialog open onOpenChange={onOpenChange} title="Revoke this token?" description="Scripts using it stop." confirmText="Revoke token" destructive onConfirm={() => new Promise<void>((r) => (finish = r))} />)
    const action = screen.getByRole("button", { name: "Revoke token" })
    await act(async () => fireEvent.click(action))
    expect(onOpenChange).not.toHaveBeenCalled()
    expect(action).toHaveAttribute("aria-busy", "true")
    // The label stays (transparent) so the button keeps its width.
    expect(action.textContent).toContain("Revoke token")
    // Escape doesn't close it mid-request.
    fireEvent.keyDown(screen.getByRole("alertdialog"), { key: "Escape" })
    expect(onOpenChange).not.toHaveBeenCalled()
    await act(async () => finish())
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it("shows the server's reason inside the dialog when the action fails, and stays open", async () => {
    const onOpenChange = vi.fn()
    render(<ConfirmAlertDialog open onOpenChange={onOpenChange} title="Delete webhook?" description="Deliveries stop." confirmText="Delete webhook" destructive onConfirm={() => Promise.reject({ response: { data: { msg: "The webhook is in use by a workflow." } } })} />)
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Delete webhook" })))
    const alert = screen.getByRole("alert")
    expect(alert).toHaveTextContent("The webhook is in use by a workflow.")
    expect(screen.getByRole("alertdialog")).toContainElement(alert)
    expect(onOpenChange).not.toHaveBeenCalled()
    expect(screen.getByRole("button", { name: "Delete webhook" })).not.toHaveAttribute("aria-busy")
  })

  it("defaults the button to Confirm, never Continue", () => {
    render(<ConfirmAlertDialog open onOpenChange={() => {}} title="Send the invoice?" description="The client gets an email." />)
    expect(screen.getByRole("button", { name: "Confirm" })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Continue" })).toBeNull()
  })
})

describe("the tile's default glyph", () => {
  it("reads it from what the confirm does", () => {
    expect(confirmIconFor({ title: "Stop Release Captain?", confirmText: "Stop agent", destructive: true })).toBe(Power)
    expect(confirmIconFor({ title: "Deactivate Marcus Webb?", confirmText: "Deactivate", destructive: true })).toBe(UserMinus)
    expect(confirmIconFor({ title: "Remove Ada from the team?", confirmText: "Remove member", destructive: true })).toBe(UserMinus)
    expect(confirmIconFor({ title: "Leave without saving?", confirmText: "Leave without saving", destructive: true })).toBe(LogOut)
    expect(confirmIconFor({ title: "Delete #design?", confirmText: "Delete channel", destructive: true })).toBe(Trash2)
    expect(confirmIconFor({ title: "Publish?", confirmText: "Go ahead" })).toBe(CircleHelp)
  })
})

/**
 * A confirm closing (CR-887). The shell's confirms are drawn through their exit now (components/ui/keptOverlay),
 * and Radix keeps the content while it fades, with focus still on the pressed action. app/overlay.css takes a
 * closing dialog's pointer presses away, not the keyboard's: a second Enter or Space, or a held Enter's repeat,
 * clicked the action again, and the delete ran twice. jsdom runs no animations, so the exit here is one that never
 * reports its end (closingLayerEscape.test.tsx): a confirm still fading out, as in a browser.
 */
describe("a confirm on its way out", () => {
  beforeEach(() => {
    const real = window.getComputedStyle.bind(window)
    vi.spyOn(window, "getComputedStyle").mockImplementation((el: Element, pseudo?: string | null) => {
      const style = real(el, pseudo)
      if (!(el instanceof HTMLElement) || el.getAttribute("role") !== "alertdialog") return style
      return new Proxy(style, {
        get(target, prop) {
          if (prop === "animationName") return el.getAttribute("data-state") === "closed" ? "exit" : "enter"
          const value = Reflect.get(target, prop)
          return typeof value === "function" ? value.bind(target) : value
        },
      })
    })
  })
  afterEach(() => vi.restoreAllMocks())

  function Confirm({ onConfirm, requireText }: { onConfirm: () => unknown; requireText?: string }) {
    const [open, setOpen] = useState(true)
    return <ConfirmAlertDialog open={open} onOpenChange={setOpen} title="Delete the webhook?" description="Its deliveries stop." confirmText="Delete webhook" destructive onConfirm={onConfirm} requireText={requireText} />
  }

  // Enter or Space on a focused button is its click.
  it("confirms nothing on a second press of its action while it fades", async () => {
    const onConfirm = vi.fn()
    render(<Confirm onConfirm={onConfirm} />)
    const action = screen.getByRole("button", { name: "Delete webhook" })
    await act(async () => fireEvent.click(action))
    expect(onConfirm).toHaveBeenCalledOnce()
    const dialog = screen.getByRole("alertdialog", { hidden: true })
    expect(dialog.getAttribute("data-state"), "still drawn, closing").toBe("closed")
    await act(async () => fireEvent.click(action))
    expect(onConfirm).toHaveBeenCalledOnce()
  })

  it("confirms nothing on a second press once a server's answer has closed it", async () => {
    const onConfirm = vi.fn(async () => {})
    render(<Confirm onConfirm={onConfirm} />)
    const action = screen.getByRole("button", { name: "Delete webhook" })
    await act(async () => fireEvent.click(action))
    expect(screen.getByRole("alertdialog", { hidden: true }).getAttribute("data-state")).toBe("closed")
    await act(async () => fireEvent.click(action))
    expect(onConfirm).toHaveBeenCalledOnce()
  })

  it("confirms nothing on a second Enter in its typed phrase while it fades", async () => {
    const onConfirm = vi.fn()
    render(<Confirm onConfirm={onConfirm} requireText="acme" />)
    const field = screen.getByRole("textbox")
    fireEvent.change(field, { target: { value: "acme" } })
    await act(async () => fireEvent.keyDown(field, { key: "Enter" }))
    expect(onConfirm).toHaveBeenCalledOnce()
    expect(screen.getByRole("alertdialog", { hidden: true }).getAttribute("data-state")).toBe("closed")
    await act(async () => fireEvent.keyDown(field, { key: "Enter" }))
    expect(onConfirm).toHaveBeenCalledOnce()
  })
})
