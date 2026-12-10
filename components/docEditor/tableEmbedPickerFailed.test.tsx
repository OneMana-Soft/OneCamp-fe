import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"

// UX review A27: a failed read of the tables said "You don't have any tables yet." to someone with tables.
let fetched: { data?: unknown; isLoading: boolean; isError?: unknown } = { isLoading: false }
const mutate = vi.fn()
vi.mock("@/hooks/useFetch", () => ({ useFetch: () => ({ ...fetched, mutate }) }))

import { TableEmbedPickerDialog } from "./TableEmbedPickerDialog"

afterEach(() => {
  cleanup()
  fetched = { isLoading: false }
  mutate.mockReset()
})

const open = () => render(<TableEmbedPickerDialog open onOpenChange={() => {}} onSelectExisting={() => {}} onCreateNew={() => {}} />)

describe("Insert a table, when the tables can't be read", () => {
  it("says it couldn't load them, with Try again, never 'You don't have any tables yet.'", () => {
    fetched = { isLoading: false, isError: new Error("500") }
    open()
    expect(screen.getByText("Couldn't load your tables")).toBeTruthy()
    expect(screen.queryByText("You don't have any tables yet.")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }))
    expect(mutate).toHaveBeenCalledTimes(1)
  })

  it("still says a reader with no tables has none", () => {
    fetched = { isLoading: false, data: { data: [] } }
    open()
    expect(screen.getByText("You don't have any tables yet.")).toBeTruthy()
  })
})
