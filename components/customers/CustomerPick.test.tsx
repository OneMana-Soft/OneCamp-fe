import * as React from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"

// Which customer asked (linear-25): the one picker for the task panel's form and the "Add as a request" dialog. Its
// list is read when it first opens, never before; a name it doesn't know is offered as a new customer, whose domain is
// asked for under it; an add sends a listed customer's id, or the new one's name and domain.

const { listCustomers } = vi.hoisted(() => ({ listCustomers: vi.fn() }))
vi.mock("@/lib/customers/requests", async (actual) => ({ ...(await actual<typeof import("@/lib/customers/requests")>()), listCustomers }))

import { CustomerPick, customerOf, type PickedCustomer } from "@/components/customers/CustomerPick"

afterEach(() => {
  cleanup()
  listCustomers.mockReset()
})

const ACME = { id: "r1", name: "Acme", domain: "acme.com", tier: "Enterprise" }
const GLOBEX = { id: "r2", name: "Globex" }

function Picker({ onPick = () => {} }: { onPick?: (c: PickedCustomer) => void }) {
  const [value, setValue] = React.useState<PickedCustomer | null>(null)
  const [domain, setDomain] = React.useState("")
  return (
    <>
      <CustomerPick
        value={value}
        onChange={(c) => {
          setValue(c)
          onPick(c)
        }}
        domain={domain}
        onDomainChange={setDomain}
      />
      <output data-testid="sent">{value ? JSON.stringify(customerOf(value, domain)) : ""}</output>
    </>
  )
}

const open = async () => {
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Customer" })))
}

describe("the customer picker", () => {
  it("reads the workspace's customers when it first opens, not before, and picks one by its id", async () => {
    listCustomers.mockResolvedValue([ACME, GLOBEX])
    const onPick = vi.fn()
    render(<Picker onPick={onPick} />)
    expect(screen.getByText("Which customer asked?")).toBeTruthy()
    expect(listCustomers).not.toHaveBeenCalled()
    await open()
    expect(listCustomers).toHaveBeenCalledTimes(1)
    const acme = await screen.findByRole("option", { name: /Acme/ })
    // A listed customer shows its domain beside its name.
    expect(acme.textContent).toContain("acme.com")
    await act(async () => fireEvent.click(acme))
    expect(onPick).toHaveBeenCalledWith(ACME)
    expect(screen.getByRole("button", { name: "Customer" }).textContent).toBe("Acme")
    expect(JSON.parse(screen.getByTestId("sent").textContent!)).toEqual({ customerID: "r1" })
    // No domain is asked for a listed customer.
    expect(screen.queryByLabelText("Their domain")).toBeNull()
  })

  it("offers a name it doesn't know as a new customer, asks its domain, and sends both", async () => {
    listCustomers.mockResolvedValue([ACME])
    render(<Picker />)
    await open()
    await screen.findByRole("option", { name: /Acme/ })
    fireEvent.change(screen.getByPlaceholderText("Find or add a customer"), { target: { value: "  Initech " } })
    const add = await screen.findByRole("option", { name: /Add “Initech” as a customer/ })
    await act(async () => fireEvent.click(add))
    fireEvent.change(screen.getByLabelText("Their domain"), { target: { value: " initech.com " } })
    expect(JSON.parse(screen.getByTestId("sent").textContent!)).toEqual({ newCustomer: { name: "Initech", domain: "initech.com" } })
  })

  it("never offers a listed name again as new, whatever its case", async () => {
    listCustomers.mockResolvedValue([ACME])
    render(<Picker />)
    await open()
    await screen.findByRole("option", { name: /Acme/ })
    fireEvent.change(screen.getByPlaceholderText("Find or add a customer"), { target: { value: "acme" } })
    expect(screen.queryByRole("option", { name: /as a customer/ })).toBeNull()
  })

  it("sends no domain for a new customer when none is typed", () => {
    expect(customerOf({ name: "Hooli", isNew: true }, "  ")).toEqual({ newCustomer: { name: "Hooli", domain: undefined } })
    expect(customerOf(ACME, "ignored.com")).toEqual({ customerID: "r1" })
  })
})

// UX review A27 (CODE-REVIEWER-888 item 6): a failed read set the list to none, so the picker said "No customer by that
// name." and offered every typed name as a new customer, a duplicate of one that was there; it never read again.
describe("the customer picker on a failed read", () => {
  it("says the failure with Try again, offers no new customer while unread, and reads again", async () => {
    listCustomers.mockRejectedValueOnce(new Error("500")).mockResolvedValue([ACME])
    render(<Picker />)
    await open()
    expect(await screen.findByText("Couldn't load the customers")).toBeTruthy()
    expect(screen.queryByText("No customer by that name.")).toBeNull()
    fireEvent.change(screen.getByPlaceholderText("Find or add a customer"), { target: { value: "Acme" } })
    expect(screen.queryByRole("option", { name: /as a customer/ })).toBeNull()
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Try again" })))
    expect(listCustomers).toHaveBeenCalledTimes(2)
    expect(await screen.findByRole("option", { name: /Acme/ })).toBeTruthy()
    expect(screen.queryByText("Couldn't load the customers")).toBeNull()
    expect(screen.queryByRole("option", { name: /as a customer/ })).toBeNull()
  })
})
