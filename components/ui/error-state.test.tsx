import { beforeEach, describe, expect, it, vi } from "vitest"
import { render, screen, fireEvent, cleanup } from "@testing-library/react"
import type * as React from "react"
import { ErrorRow } from "./error-row"
import { ErrorState } from "./error-state"

/**
 * The component is small; what matters is the sentence it says and that it is a
 * way out rather than a dead end.
 *
 * The bug it exists for: SWR leaves `data` undefined on failure, so
 * `items.length === 0` is true and the page renders its empty state. Five
 * surfaces were telling users their work did not exist when a request had merely
 * failed — "No tables yet", "You haven't created any posts yet". So the copy has
 * to do two jobs: attribute the failure to the request, and explicitly rule out
 * the frightening reading.
 */
describe("ErrorState", () => {
  // vitest runs without globals here, so testing-library's auto-cleanup is never
  // registered and renders otherwise accumulate across tests.
  beforeEach(cleanup)

  it("blames the request, not the user's data", () => {
    render(<ErrorState subject="your tables" />)
    expect(screen.getByText("Couldn't load your tables")).toBeTruthy()
  })

  it("says nothing has been lost, which is the question the user actually has", () => {
    render(<ErrorState subject="your boards" />)
    // The distressing reading of a blank list is "my work is gone". Leaving that
    // unaddressed is what made the empty state alarming in the first place.
    expect(screen.getByText(/Nothing has been lost/i)).toBeTruthy()
  })

  it("offers a retry, so the surface is not a dead end", () => {
    const retry = vi.fn()
    render(<ErrorState subject="templates" onRetry={retry} />)
    fireEvent.click(screen.getByRole("button", { name: /try again/i }))
    expect(retry).toHaveBeenCalledTimes(1)
  })

  // New task's Status and Type menus are drawn inside its form: Try again was the form's
  // submit button, so a press sent the form (its empty title took the focus and the menu
  // closed; with a title typed, it would have made the task).
  it("reads again inside a form and never sends the form", () => {
    for (const draw of [
      (retry: () => void) => <ErrorState subject="this project's statuses" onRetry={retry} />,
      (retry: () => void) => <ErrorState compact subject="this project's types" onRetry={retry} />,
      (retry: () => void) => <ErrorRow subject="who knows about this" onRetry={retry} />,
    ]) {
      const retry = vi.fn()
      const sent = vi.fn((e: React.FormEvent) => e.preventDefault())
      render(<form onSubmit={sent}>{draw(retry)}</form>)
      fireEvent.click(screen.getByRole("button", { name: /try again/i }))
      expect(retry).toHaveBeenCalledTimes(1)
      expect(sent).not.toHaveBeenCalled()
      cleanup()
    }
  })

  it("cannot be double-fired while a retry is in flight", () => {
    const retry = vi.fn()
    render(<ErrorState subject="templates" onRetry={retry} retrying />)
    const btn = screen.getByRole("button", { name: /retrying/i })
    fireEvent.click(btn)
    expect(retry).not.toHaveBeenCalled()
    expect(btn.hasAttribute("disabled")).toBe(true)
  })

  it("renders without a retry when there is genuinely nothing to retry", () => {
    render(<ErrorState subject="this channel" />)
    expect(screen.queryByRole("button")).toBeNull()
  })

  it("does not shout — a failed list fetch is usually a blip, not an alarm", () => {
    const { container } = render(<ErrorState subject="x" />)
    // A full destructive-tinted panel for something a retry fixes teaches people
    // to distrust the surface. The icon carries the meaning.
    expect(container.innerHTML).not.toMatch(/bg-destructive(?!\/0)/)
  })

  // One error mark (critic integration, 12 Oct): the full-size state drew a
  // lone grey alert icon while the crash screens and the compact form drew the
  // error spot. Every failure draws the spot now, at an empty state's 64px.
  it("draws the error spot, not a bare icon, at the size of an empty state's spot", () => {
    const { container } = render(<ErrorState subject="this channel's messages" onRetry={() => {}} />)
    const spot = container.querySelector("[data-empty-illustration]")
    expect(spot?.querySelector("svg")).toBeTruthy()
    expect(spot?.className).toContain("[&>svg]:size-16")
    expect(container.querySelector("[data-empty-icon]")).toBeNull()
  })

  // Inside a section, under its title: the admin sections each drew their own
  // failure (a red banner, an amber one, a line of text, none with Try again).
  it("draws a compact form with the error spot for a failure inside a section", () => {
    const { container } = render(<ErrorState compact subject="the installation's health" onRetry={() => {}} />)
    const root = container.firstElementChild as HTMLElement
    expect(root.className).toContain("py-6")
    expect(root.querySelector("[data-empty-illustration] svg")).toBeTruthy()
    expect(root.querySelector("[data-empty-icon]")).toBeNull()
    expect(screen.getByRole("button", { name: /try again/i })).toBeTruthy()
  })

  it("says the server's own reason in place of the guess about the connection", () => {
    render(<ErrorState subject="the AI settings" detail="You don't have permission to do that." />)
    expect(screen.getByText("You don't have permission to do that.")).toBeTruthy()
    expect(screen.queryByText(/connection problem/i)).toBeNull()
  })

  // V-131: while an error state is up, the request's toast stays quiet
  // (useSaysLoadFailure), so the state itself must reach a screen reader: once,
  // as an alert that says what failed and why, in both sizes.
  it("is announced, once, as an alert that says what failed and why", () => {
    for (const compact of [false, true]) {
      render(<ErrorState compact={compact} subject="the trash" detail="You don't have permission to do that." onRetry={() => {}} />)
      const alerts = screen.getAllByRole("alert")
      expect(alerts).toHaveLength(1)
      expect(alerts[0].textContent).toContain("Couldn't load the trash")
      expect(alerts[0].textContent).toContain("You don't have permission to do that.")
      cleanup()
    }
  })
})
