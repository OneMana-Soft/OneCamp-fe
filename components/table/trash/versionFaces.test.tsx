import { readFileSync } from "node:fs"
import type { ReactElement } from "react"
import { afterEach, describe, expect, it } from "vitest"
import { cleanup, render } from "@testing-library/react"
import { Faces } from "@/components/ui/graphics/Faces"
import { IdentityMark } from "@/components/ui/graphics/IdentityMark"
import { AvatarMark, Faces as CopiedFaces } from "@/components/table/trash/versionFaces"

// versionFaces is a lazy copy of Faces and what it reaches (IdentityMark's
// avatar, getNameInitials, avatarSeed of a name), kept in the trash's chunk so
// the originals stay off the app layout's chunk groups (MAIN 02:5x 3 Dec). The
// copy must draw what the original draws: a change to the original that the
// copy misses goes red here. The original draws through ui/avatar.tsx
// (Avatar, AvatarFallback); the copy writes those two spans out itself (MAIN
// 19:3x), so the avatar's own classes and attributes are compared here too.

afterEach(cleanup)

const html = (node: ReactElement) => {
  const { container, unmount } = render(node)
  const out = container.innerHTML
  unmount()
  return out
}

const people = (...names: string[]) => names.map((name, i) => ({ user_uuid: `u-${i}`, name }))

describe("the trash's copy of Faces", () => {
  const cases: Array<{ people: { user_uuid: string; name: string }[]; size?: number; max?: number }> = [
    // The version's author, as TableVersions draws them: 28px, two initials.
    { people: people("Asha Rao"), size: 28 },
    { people: people("  Bo  "), size: 28 },
    { people: people("Mary Anne de la Cruz"), size: 32 },
    // Below 24px, one initial.
    { people: people("Sam Rivera"), size: 20 },
    { people: people("Sam Rivera") },
    // A name that is no name: no initials, the same hue either way.
    { people: people(""), size: 28 },
    { people: people("   "), size: 28 },
    { people: people("émile zola", "李 小龍", "o'neil-smith x"), size: 28 },
    // Up to max of them, overlapping.
    { people: people("Asha Rao", "Bo Li", "Cy Twombly", "Di Vo"), size: 24 },
    { people: people("Asha Rao", "Bo Li", "Cy Twombly", "Di Vo"), size: 24, max: 2 },
  ]

  it("draws what the original draws, for every person and size", () => {
    for (const c of cases) {
      const original = html(<Faces {...c} />)
      expect(original).not.toBe("")
      expect(html(<CopiedFaces {...c} />)).toBe(original)
    }
  })

  it("draws nothing for nobody, as the original does", () => {
    expect(html(<CopiedFaces people={[]} size={28} />)).toBe(html(<Faces people={[]} size={28} />))
    expect(html(<CopiedFaces people={[]} />)).toBe("")
  })

  it("keeps the ring and the name's tooltip the version's author shows", () => {
    const { container } = render(<CopiedFaces people={people("Asha Rao")} size={28} />)
    const face = container.querySelector("span[title]")!
    expect(face.getAttribute("title")).toBe("Asha Rao")
    expect(face.className).toContain("ring-2")
    expect(container.textContent).toBe("AR")
  })

  it("draws IdentityMark's avatar, through ui/avatar's spans, exactly", () => {
    // Every hue a key can land on, across the 24px line where the initials go
    // from one to two.
    const keys = ["Asha Rao", "Bo", "", "émile zola", "李 小龍", ...Array.from({ length: 24 }, (_, i) => `person ${i}`)]
    for (const id of keys) {
      for (const size of [16, 20, 23, 24, 28, 32, 40]) {
        const original = html(<IdentityMark variant="avatar" size={size} id={id} label={id} />)
        expect(original).toContain("data-hue=")
        expect(html(<AvatarMark variant="avatar" size={size} id={id} label={id} />)).toBe(original)
      }
    }
  })

  // Lazy chunks never import the shared core (MAIN 19:3x): a module the app
  // layout's chunks hold that the trash's lazy group newly reaches re-keys its
  // bucket and re-cuts the layout on every route. That was ui/avatar (W2G2).
  // A new import here is one the trash's group already reaches, or it's copied.
  it("imports only what the trash's lazy group already reaches", () => {
    const src = readFileSync("components/table/trash/versionFaces.tsx", "utf8")
    const imports = [...src.matchAll(/^import\s[^"]*"([^"]+)"/gm)].map((m) => m[1])
    expect(imports).toEqual(["react", "@/lib/campHue", "@/components/ui/graphics/hues"])
  })
})
