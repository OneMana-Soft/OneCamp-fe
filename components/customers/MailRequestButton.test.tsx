import { fireEvent, render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

// Mail's "Add as a request" (linear-25): a member's button, fetched once a conversation is open; the request's source
// names the mail by its owner (the person adding it) and its link opens it in their Mail.

const h = vi.hoisted(() => ({ me: null as string | null, dispatch: vi.fn() }))
vi.mock("@/hooks/useIsMember", () => ({ useMemberId: () => h.me, useIsMember: () => !!h.me }))
vi.mock("react-redux", async (actual) => ({ ...(await actual<typeof import("react-redux")>()), useDispatch: () => h.dispatch }))

import MailRequestButton from "@/components/customers/MailRequestButton"

describe("Mail's Add as a request", () => {
  beforeEach(() => {
    h.dispatch.mockReset()
  })

  it("opens the dialog with the mail's words and its owner's way back", () => {
    h.me = "U1"
    const quote = vi.fn(() => "We need SSO")
    render(<MailRequestButton thread="th 1" quote={quote} />)
    // The words are read when it's pressed, not on every draw.
    expect(quote).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole("button", { name: "Add as a request" }))
    expect(h.dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: { key: "customerRequest", data: { quote: "We need SSO", source: { kind: "mail", id: "u1:th 1", link: "/app/mail?thread=th%201" } } },
      }),
    )
  })

  it("is nothing for a guest, a bot, or before the profile is read", () => {
    h.me = null
    const { container } = render(<MailRequestButton thread="th 1" quote={() => "x"} />)
    expect(container.innerHTML).toBe("")
  })
})
