import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"

// UX review A27: when the self profile failed, the phone's profile card stayed a skeleton for ever.
let self: { data?: unknown; isError?: unknown } = {}
const mutate = vi.fn()
vi.mock("@/hooks/useFetch", () => ({ useFetchOnlyOnce: () => ({ ...self, mutate }) }))
vi.mock("@/hooks/useUserAvatar", () => ({ useUserAvatar: () => ({ src: undefined }) }))
vi.mock("@/components/navigationBar/desktop/SettingsNav", () => ({ useSettingsPlaces: () => [] }))

import { PhoneProfileCard } from "./SettingsPhoneList"

afterEach(() => {
  cleanup()
  self = {}
  mutate.mockReset()
})

describe("the phone's profile card", () => {
  it("ends a failed read in a row that says so, with Try again", () => {
    self = { isError: new Error("500") }
    render(<PhoneProfileCard />)
    expect(screen.getByText(/Couldn't load your profile/)).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }))
    expect(mutate).toHaveBeenCalledTimes(1)
  })

  it("is a skeleton only while the read is out", () => {
    render(<PhoneProfileCard />)
    expect(screen.queryByText(/Couldn't load/)).toBeNull()
  })
})
