import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

// V-1341: the board's Ask AI openers (the toolbar's and the phone's canvas menu) are held to components/ai's rule
// (aiEntryPointsGated.test.ts): a control that asks the AI renders only where AI is on. On a workspace with AI off,
// with no provider, or on the edition without it, an editor saw Ask AI and every call in its panel failed. They take
// the model picker's own gate (withAI is useFeature(FEATURE_AI); useAIAvailable is the same read), no new mechanism.
// e2e/boardAIAsk.spec.ts opens a board with AI off at 1280 and at 390 and finds no Ask AI.

const PAGE = "app/app/board/[board-id]/page.tsx"

describe("the board's Ask AI openers", () => {
  const src = readFileSync(PAGE, "utf8")
  const openers = [...src.matchAll(/<ClusterButton label="Ask AI"/g)]

  it("are the toolbar's and the phone menu's", () => {
    expect(openers).toHaveLength(2)
  })

  it("read AI's availability by the model picker's gate", () => {
    expect(src).toMatch(/import \{ useAIAvailable \} from "@\/hooks\/useClientConfig"/)
    expect(src).toMatch(/const (\w+) = useAIAvailable\(\);/)
  })

  it.each(openers.map((m, i) => [i + 1, m.index ?? 0]))("%s draws only where AI is on", (_, at) => {
    const gate = src.match(/const (\w+) = useAIAvailable\(\);/)?.[1] ?? "(none)"
    expect(src.slice(Math.max(0, at - 80), at)).toMatch(new RegExp(`\\{${gate} && \\(\\s*$`))
  })
})
