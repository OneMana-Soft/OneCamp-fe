// The join's budget (zoom-10, A5): a run of join.mjs held to the join rows of
// scripts/fluidity/calls-budgets.json, by budgets.mjs's one checker. The rule:
//   joinRunsOffOnePc     the app's runs that didn't join on one peer
//                        connection: none, in every run (enforced)
//   joinOnePcRatio       the app's median first frame over two connections'
//                        median in the same run (enforced: it holds on a busy
//                        machine, where the times don't)
//   joinFirstFrameP50Ms  the app's median and 95th percentile first frame,
//   joinFirstFrameP95Ms  printed against budgets from the quiet run of 1 Dec
//                        2026 (p50 400 ms, p95 500 ms; reported, not enforced)
// A metric the run can't give (a variant missing, a run with no frame or no
// count) is null, with a reason, and an enforced one fails as NOT MEASURED.
//
//   node scripts/calls/harness/joinBudget.mjs [run.json] [budgets.json]
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { check, missed, printChecks, readBudgets } from "../../fluidity/budgets.mjs"
import { median, quantile } from "../../fluidity/lib.mjs"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..")
export const BUDGETS_FILE = join(ROOT, "scripts/fluidity/calls-budgets.json")
export const JOIN_METRICS = ["joinFirstFrameP50Ms", "joinFirstFrameP95Ms", "joinRunsOffOnePc", "joinOnePcRatio"]

/**
 * A variant's runs in numbers: how many, how many drew a frame, the median
 * and 95th percentile first frame of those that did.
 * @param {{ firstFrameMs: number | null }[]} runs
 */
export function summarize(runs) {
  const ms = runs.map((r) => r.firstFrameMs).filter((x) => typeof x === "number")
  return { n: runs.length, drawn: ms.length, p50: median(ms), p95: quantile(ms, 0.95) }
}

/**
 * The join's metrics from a run file, null where the run can't give one, and
 * the reasons why.
 * @param {any} file
 * @returns {{ joinFirstFrameP50Ms: number | null, joinFirstFrameP95Ms: number | null, joinRunsOffOnePc: number | null, joinOnePcRatio: number | null, reasons: string[] }}
 */
export function joinMetrics(file) {
  const reasons = []
  const runsOf = (v) => {
    const runs = file?.variants?.[v]?.runs
    if (!Array.isArray(runs) || runs.length === 0) {
      reasons.push(`the "${v}" variant has no runs`)
      return null
    }
    const failed = runs.filter((r) => typeof r.firstFrameMs !== "number")
    for (const r of failed) reasons.push(`"${v}" run ${r.run}: ${r.error ?? "no first frame"}`)
    return { runs, all: failed.length === 0, ...summarize(runs) }
  }
  const two = runsOf("two")
  const app = runsOf("app")
  let off = null
  if (app) {
    const uncounted = app.runs.filter((r) => typeof r.peerConnections !== "number")
    for (const r of uncounted) reasons.push(`"app" run ${r.run}: its peer connections weren't counted`)
    if (!uncounted.length) off = app.runs.filter((r) => r.peerConnections !== 1).length
  }
  const ratio = two?.all && app?.all && two.p50 > 0 ? Math.round((app.p50 / two.p50) * 1000) / 1000 : null
  return {
    joinFirstFrameP50Ms: app?.all ? app.p50 : null,
    joinFirstFrameP95Ms: app?.all ? app.p95 : null,
    joinRunsOffOnePc: off,
    joinOnePcRatio: ratio,
    reasons,
  }
}

/**
 * The join's rows of `budgets` checked against the run file: one row per
 * join metric. Throws when the budgets file lacks one of them.
 * @param {any} file
 * @param {import("../../fluidity/budgets.mjs").BudgetsFile} budgets
 */
export function checkJoin(file, budgets) {
  const lacking = JOIN_METRICS.filter((m) => !budgets?.budgets?.[m])
  if (lacking.length) throw new Error(`the budgets file has no join budget for ${lacking.join(", ")}`)
  const only = { ...budgets, budgets: Object.fromEntries(JOIN_METRICS.map((m) => [m, budgets.budgets[m]])) }
  return check(only, joinMetrics(file), { cpu: 1 })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const runFile = process.argv[2] || join(ROOT, "test-results/calls-join.json")
  let file
  try {
    file = JSON.parse(readFileSync(runFile, "utf8"))
  } catch (e) {
    console.error(`calls-join: can't read the run ${runFile}: ${e.message}`)
    process.exit(1)
  }
  const rows = checkJoin(file, readBudgets(process.argv[3] || BUDGETS_FILE))
  const v = file.versions ?? {}
  printChecks(rows, `calls-join: livekit-client ${v.livekitClient ?? "?"}, server ${v.livekitServer ?? "?"}, ${file.runsPerVariant ?? "?"} run(s) a variant, load ${file.started?.loadavg?.join(" ") ?? "?"}`)
  for (const r of joinMetrics(file).reasons) console.log(`  why: ${r}`)
  const n = missed(rows)
  console.log(n ? `calls-join: ${n} budget(s) MISSED` : "calls-join: every enforced budget held")
  process.exit(n ? 1 : 0)
}
