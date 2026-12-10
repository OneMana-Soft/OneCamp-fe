import { readFileSync } from "node:fs"
import { join } from "node:path"

import { act, cleanup, render } from "@testing-library/react"
import i18n from "i18next"
import { afterEach, describe, expect, it, vi } from "vitest"

import { useTranslation } from "./index"

// PROJ-DIET-1 (7 Dec 2026): react-i18next was about 3 KB of gzip on every
// route that reads the words (a project's page, My tasks, a task), for the one
// hook the app calls. The app's useTranslation is this module's own now, on
// the one i18n: the words a reader draws, and again after a switch of
// language, with no react-i18next under it.

function Words({ drawn }: { drawn?: () => void }) {
  const { t } = useTranslation()
  drawn?.()
  return <p>{t("medium")}</p>
}

afterEach(async () => {
  cleanup()
  vi.restoreAllMocks()
  await act(() => i18n.changeLanguage("en"))
})

describe("useTranslation", () => {
  it("draws a word in the reader's language", () => {
    const { container } = render(<Words />)
    expect(container.textContent).toBe("Medium")
  })

  it("draws it again after a switch of language, and back", async () => {
    i18n.addResourceBundle("de", "translation", { medium: "Mittel" }, true, true)
    const { container } = render(<Words />)
    await act(() => i18n.changeLanguage("de"))
    expect(container.textContent).toBe("Mittel")
    await act(() => i18n.changeLanguage("en"))
    expect(container.textContent).toBe("Medium")
  })

  it("makes no t of its own: a draw reads the one i18n", () => {
    const fixedT = vi.spyOn(i18n, "getFixedT")
    const drawn = vi.fn()
    const { rerender } = render(<Words drawn={drawn} />)
    rerender(<Words drawn={drawn} />)
    expect(drawn).toHaveBeenCalledTimes(2)
    expect(fixedT).not.toHaveBeenCalled()
  })

  it("is the module's own, with react-i18next nowhere under it", () => {
    const source = readFileSync(join(__dirname, "index.ts"), "utf8")
    expect(source).not.toMatch(/react-i18next/)
    expect(source).toMatch(/export const useTranslation = /)
  })
})
