import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { missed, verdict } from "../../fluidity/budgets.mjs"
import { JOIN_METRICS, checkJoin, joinMetrics } from "./joinBudget.mjs"

/**
 * The join's budget (zoom-10, A5): the harness's run file (join.mjs) held to
 * the join rows of scripts/fluidity/calls-budgets.json. Two rules hold from
 * day one because they hold on a busy machine too: the app's own room options
 * join on one peer connection in every run, and its median first remote
 * frame is a fraction of two connections' in the same run. The times are
 * printed against budgets from the quiet run of 1 Dec 2026 (p50 400 ms,
 * p95 500 ms), reported, not enforced.
 */
const ROOT = join(__dirname, "../../..")
const BUDGETS = JSON.parse(readFileSync(join(ROOT, "scripts/fluidity/calls-budgets.json"), "utf8"))

type Run = { run: number; firstFrameMs: number | null; peerConnections: number | null; error?: string }
const runs = (ms: (number | null)[], pcs: number | ((i: number) => number)): Run[] =>
  ms.map((m, i) => ({ run: i, firstFrameMs: m, peerConnections: typeof pcs === "function" ? pcs(i) : pcs }))

/** A run file: two connections at a median of 1,000 ms, the app's at `ratio` of that. */
function runFile({ ratio = 0.4, appPcs = () => 1, two = true, app = true }: { ratio?: number; appPcs?: (i: number) => number; two?: boolean; app?: boolean } = {}) {
  return {
    variants: {
      ...(two ? { two: { runs: runs([900, 1000, 1100, 1000, 1000], 2) } } : {}),
      ...(app ? { app: { runs: runs([0.9, 1, 1.1, 1, 1].map((k) => Math.round(1000 * ratio * k)), appPcs) } } : {}),
    },
  }
}
const verdicts = (file: unknown, budgets = BUDGETS) => Object.fromEntries((checkJoin(file, budgets) as Parameters<typeof verdict>[0][]).map((r) => [r.metric, verdict(r)]))

describe("the join's budgets in calls-budgets.json", () => {
  it("hold a row for every join metric, owned by A5: the times printed, the connection count and the ratio enforced", () => {
    expect(JOIN_METRICS.length).toBeGreaterThan(0)
    for (const m of JOIN_METRICS as string[]) {
      const b = BUDGETS.budgets[m]
      expect(b, m).toBeTruthy()
      expect(b.owner, m).toBe("A5")
      expect(typeof b.cpu1?.max, m).toBe("number")
    }
    expect(BUDGETS.budgets.joinFirstFrameP50Ms.enforce).toBe(false)
    expect(BUDGETS.budgets.joinFirstFrameP95Ms.enforce).toBe(false)
    expect(BUDGETS.budgets.joinRunsOffOnePc.enforce).not.toBe(false)
    expect(BUDGETS.budgets.joinOnePcRatio.enforce).not.toBe(false)
  })

  it("hold the times to the quiet run's budgets (1 Dec: p50 290.4 ms, p95 298.1 ms): p50 within 400 ms, p95 within 500 ms", () => {
    expect(BUDGETS.budgets.joinFirstFrameP50Ms.cpu1.max, "p50 max").toBeLessThanOrEqual(400)
    expect(BUDGETS.budgets.joinFirstFrameP95Ms.cpu1.max, "p95 max").toBeLessThanOrEqual(500)
  })
})

describe("the join's rule", () => {
  it("passes a run where the app joined on one connection every time", () => {
    const rows = checkJoin(runFile(), BUDGETS)
    expect(rows.length).toBe((JOIN_METRICS as string[]).length)
    expect(missed(rows)).toBe(0)
    expect(verdicts(runFile()).joinRunsOffOnePc).toBe("ok")
  })

  it("fails a run where the app joined on two connections once", () => {
    const file = runFile({ appPcs: (i) => (i === 2 ? 2 : 1) })
    expect(joinMetrics(file).joinRunsOffOnePc).toBe(1)
    expect(verdicts(file).joinRunsOffOnePc).toBe("MISSED")
    expect(missed(checkJoin(file, BUDGETS))).toBeGreaterThan(0)
  })

  it("holds the app's median to a fraction of two connections' in the same run: 0.55 passes, 0.65 fails", () => {
    expect(joinMetrics(runFile({ ratio: 0.55 })).joinOnePcRatio).toBeCloseTo(0.55, 2)
    expect(verdicts(runFile({ ratio: 0.55 })).joinOnePcRatio).toMatch(/^ok/)
    expect(verdicts(runFile({ ratio: 0.65 })).joinOnePcRatio).toBe("MISSED")
  })

  it("reads its limits from the budgets file, never its own copy", () => {
    const tighter = structuredClone(BUDGETS)
    tighter.budgets.joinOnePcRatio.cpu1.max = 0.5
    expect(verdicts(runFile({ ratio: 0.55 }), tighter).joinOnePcRatio).toBe("MISSED")
    const p50 = joinMetrics(runFile()).joinFirstFrameP50Ms
    const row = (checkJoin(runFile(), BUDGETS) as { metric: string; max: number; target: number | null }[]).find((r) => r.metric === "joinFirstFrameP50Ms")
    expect(p50).toBe(400)
    expect(row?.max).toBe(BUDGETS.budgets.joinFirstFrameP50Ms.cpu1.max)
    expect(row?.target).toBe(BUDGETS.budgets.joinFirstFrameP50Ms.cpu1.target)
  })

  it("fails as NOT MEASURED, with a reason, when a variant is missing or ran nothing", () => {
    const noTwo = runFile({ two: false })
    expect(verdicts(noTwo).joinOnePcRatio).toBe("NOT MEASURED")
    expect(joinMetrics(noTwo).reasons.join(" ")).toMatch(/two/)
    const noApp = runFile({ app: false })
    expect(verdicts(noApp).joinRunsOffOnePc).toBe("NOT MEASURED")
    expect(verdicts(noApp).joinOnePcRatio).toBe("NOT MEASURED")
    const empty = { variants: { two: { runs: [] }, app: { runs: [] } } }
    expect(verdicts(empty).joinRunsOffOnePc).toBe("NOT MEASURED")
    expect(missed(checkJoin(empty, BUDGETS))).toBe(2)
    expect(missed(checkJoin({}, BUDGETS))).toBe(2)
  })

  it("fails a run that never drew a frame, or never counted its connections, as NOT MEASURED", () => {
    const file = runFile()
    file.variants.app!.runs[1] = { run: 1, firstFrameMs: null, peerConnections: 1, error: "no remote frame in 20000 ms" }
    expect(verdicts(file).joinOnePcRatio).toBe("NOT MEASURED")
    expect(joinMetrics(file).reasons.join(" ")).toMatch(/no remote frame/)
    const lostTwo = runFile()
    lostTwo.variants.two!.runs[2] = { run: 2, firstFrameMs: null, peerConnections: 2, error: "could not establish pc connection" }
    expect(verdicts(lostTwo).joinOnePcRatio).toBe("NOT MEASURED")
    const uncounted = runFile()
    uncounted.variants.app!.runs[0] = { run: 0, firstFrameMs: 400, peerConnections: null }
    expect(verdicts(uncounted).joinRunsOffOnePc).toBe("NOT MEASURED")
  })

  it("refuses a budgets file without the join's rows", () => {
    expect(() => checkJoin(runFile(), { about: ["x"], budgets: {} })).toThrow(/joinRunsOffOnePc|join/)
  })
})
