import type { ReactElement } from "react"
import { afterEach, describe, expect, it } from "vitest"
import { cleanup, render } from "@testing-library/react"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { History } from "@/lib/icons"
import { History as CopiedHistory, Input as CopiedInput, Label as CopiedLabel } from "@/components/table/trash/versionFields"

// versionFields is a lazy copy of Input (with inputSizing), Label and the
// History icon, kept in the trash's chunk so the originals stay off the chunk
// groups the guest pages and the app's home share (MAIN 02:5x 3 Dec). Each copy
// must draw what its original draws: a change to an original that its copy
// misses goes red here.

afterEach(cleanup)

const html = (node: ReactElement) => {
  const { container, unmount } = render(node)
  const out = container.innerHTML
  unmount()
  return out
}

describe("the trash's copies of the field, its label and the History icon", () => {
  it("draws the field the original draws, at every height a caller can ask for", () => {
    const props = [
      // TableVersions' name field.
      { id: "v-name", value: "Before the launch", maxLength: 80, autoFocus: true, autoComplete: "off", onChange: () => {} },
      {},
      { type: "text", placeholder: "Name" },
      { className: "h-8" },
      { className: "!h-8 w-40" },
      { className: "md:h-9" },
      { className: "h-[30px] text-ui" },
      { dense: true },
      { dense: true, className: "h-10" },
      { disabled: true, "aria-invalid": true as const },
    ]
    for (const p of props) {
      const original = html(<Input {...p} />)
      expect(original).toContain("<input")
      expect(html(<CopiedInput {...p} />)).toBe(original)
    }
  })

  it("passes its ref to the field, as the original does", () => {
    let field: HTMLInputElement | null = null
    render(
      <CopiedInput
        ref={(el) => {
          field = el
        }}
        defaultValue="x"
      />
    )
    expect(field).toBeInstanceOf(HTMLInputElement)
  })

  it("draws the label the original draws", () => {
    for (const p of [{ htmlFor: "v-name" }, { htmlFor: "v-name", className: "text-meta" }, {}]) {
      const original = html(<Label {...p}>Name</Label>)
      expect(html(<CopiedLabel {...p}>Name</CopiedLabel>)).toBe(original)
    }
    expect(CopiedLabel.displayName).toBe(Label.displayName)
  })

  it("draws the History icon lib/icons hands out", () => {
    for (const p of [{}, { className: "size-4" }, { size: 28, strokeWidth: 1.5, "aria-hidden": true as const }]) {
      const original = html(<History {...p} />)
      expect(original).toContain("<svg")
      expect(html(<CopiedHistory {...p} />)).toBe(original)
    }
  })
})
