// @vitest-environment node
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { sourceFiles } from "@/lib/testing/sourceFiles"

// A SHARED LINK'S CARD IS THE PRODUCT AS IT LOOKS NOW (UX-REVIEW 7 Dec A32).
// Every shared OneCamp and demo link previewed as the retired cream, brown and
// terracotta look, in the renderer's fallback face, saying "Self-hosted … on
// your server" for a OneCamp Cloud workspace too.
//
// It fails when a link preview (an opengraph-image or twitter-image under
// app/, other than a re-export of one) draws without the app's own font
// (ImageResponse's fonts), uses a colour of the retired palette, or claims
// where the workspace runs without asking the server (app/og/linkPreview).
// Its baseline is none.

/** The pre-v3 palette the cards were drawn in: cream ground, brown-black ink, taupe, beige hairline, the terracotta edge. */
const RETIRED = ["#FBFAF7", "#17150F", "#5F5A4E", "#E4E0D5", "#C24A0A"]

describe("every link preview", () => {
  const previews = sourceFiles(["app"], /\/(opengraph|twitter)-image\.(tsx|ts|jsx|js)$/)

  it("there are some", () => expect(previews).toContain("app/opengraph-image.tsx"))

  it("is drawn in Inter, in today's colours, and says where it runs only as the server says", () => {
    const offenders: string[] = []
    for (const file of previews) {
      const src = readFileSync(file, "utf8")
      // A re-export draws what it names: the source is checked.
      if (/export \{[^}]*\bdefault\b[^}]*\} from/.test(src) && !src.includes("ImageResponse")) continue
      if (!/fonts:\s*\[/.test(src)) offenders.push(`${file}: no fonts, so the renderer's fallback face`)
      for (const hex of RETIRED) if (src.toUpperCase().includes(hex)) offenders.push(`${file}: the retired ${hex}`)
      if (/self-hosted|on your server|onecamp cloud|run by onemana/i.test(src.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "")) && !src.includes("hostingOf"))
        offenders.push(`${file}: says where it runs without asking the server`)
    }
    expect(offenders).toEqual([])
  })
})
