import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

/**
 * The join is held in CI (zoom-10): a job, calls-join, starts the pinned
 * LiveKit server, measures the join in Chromium with the app's own room
 * options and with two connections (scripts/calls/harness/join.mjs), then
 * holds the run to the join's budgets (joinBudget.mjs). Without it nothing
 * fails when a change (a livekit-client upgrade, the server probe, the room
 * options) loses the one-connection join.
 */
const ROOT = join(__dirname, "../../..")
const CI = readFileSync(join(ROOT, ".github/workflows/ci.yml"), "utf8")

/** A job's block of the workflow: its key's line to the next job's, or the end. */
function jobBlock(text: string, name: string): string {
  const lines = text.split("\n")
  const start = lines.findIndex((l) => l === `  ${name}:`)
  if (start < 0) return ""
  const end = lines.findIndex((l, i) => i > start && /^ {2}[A-Za-z0-9_-]+:\s*$/.test(l))
  return lines.slice(start, end < 0 ? undefined : end).join("\n")
}

describe("the calls-join job in ci.yml", () => {
  const job = jobBlock(CI, "calls-join")

  it("is there, on the pinned Ubuntu, with a timeout", () => {
    expect(job).not.toBe("")
    expect(job).toMatch(/\n {4}runs-on: ubuntu-24\.04\n/)
    expect(job).toMatch(/\n {4}timeout-minutes: \d+\n/)
  })

  it("installs the lockfile's packages and Playwright's Chromium", () => {
    expect(job).toMatch(/pnpm install --frozen-lockfile/)
    expect(job).toMatch(/playwright install --with-deps chromium|playwright install-deps chromium/)
  })

  it("measures five runs of each variant, then holds the run to the budgets", () => {
    const measure = job.indexOf("scripts/calls/harness/join.mjs")
    const check = job.indexOf("scripts/calls/harness/joinBudget.mjs")
    expect(measure).toBeGreaterThan(0)
    expect(check).toBeGreaterThan(measure)
    expect(job).toMatch(/RUNS: "5"/)
  })

  it("keeps the run's JSON as the job's artifact, a failed run's too", () => {
    expect(job).toMatch(/uses: actions\/upload-artifact@v4/)
    expect(job).toMatch(/if: always\(\)/)
    expect(job).toMatch(/calls-join\.json/)
  })

  it("names scripts that exist", () => {
    for (const f of ["scripts/calls/harness/join.mjs", "scripts/calls/harness/joinBudget.mjs", "scripts/calls/harness/livekit.mjs"]) {
      expect(existsSync(join(ROOT, f)), f).toBe(true)
    }
  })
})

/**
 * One pnpm everywhere (891b6f027 pinned it in package.json's packageManager):
 * pnpm/action-setup@v4 stops a job at its first step when the workflow names
 * a version too ("Multiple versions of pnpm specified"), so every job reads
 * the version from package.json alone.
 */
describe("the workflow's pnpm", () => {
  it("comes from package.json's packageManager, never a version in ci.yml", () => {
    const { packageManager } = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"))
    expect(packageManager).toMatch(/^pnpm@\d+\.\d+\.\d+$/)
    const setups = CI.split(/\n(?= {6}- )/).filter((step) => step.includes("uses: pnpm/action-setup@"))
    expect(setups.length).toBeGreaterThan(0)
    for (const step of setups) expect(step).not.toMatch(/\n\s+version:/)
  })
})

/**
 * The green room's fluidity budgets (calls-budgets.json, scenario
 * calls-fixtures: renders and bytes enforced, times printed) are held in CI
 * too, on the bundle lint-build-unit already builds, against the fixtures
 * (fakeApp.mjs answers the API inside the browser). Before, only a hand run
 * of scripts/fluidity/run.mjs ever measured them.
 */
describe("the calls-fluidity job in ci.yml", () => {
  const job = jobBlock(CI, "calls-fluidity")

  it("is there, on the pinned Ubuntu, with a timeout, after the build job", () => {
    expect(job).not.toBe("")
    expect(job).toMatch(/\n {4}runs-on: ubuntu-24\.04\n/)
    expect(job).toMatch(/\n {4}timeout-minutes: \d+\n/)
    expect(job).toMatch(/\n {4}needs: lint-build-unit\n/)
  })

  it("starts the build job's own bundle and never builds a second", () => {
    expect(job).toMatch(/uses: actions\/download-artifact@v4\n\s+with:\n\s+name: next-build\n/)
    expect(job).not.toMatch(/pnpm build|next build/)
    expect(job).toMatch(/pnpm start -p 3171/)
    expect(job).toMatch(/never answered/)
  })

  it("runs the calls-fixtures scenario through the fluidity runner, which exits 1 on an enforced miss", () => {
    expect(job).toMatch(/node scripts\/fluidity\/run\.mjs --base http:\/\/localhost:3171 --only calls-fixtures/)
    const { scenarios } = JSON.parse(readFileSync(join(ROOT, "scripts/fluidity/scenarios.json"), "utf8"))
    expect(scenarios["calls-fixtures"]?.budgets).toBe("calls-budgets.json")
  })

  it("keeps the run's rows as the job's artifact, a failed run's too", () => {
    expect(job).toMatch(/uses: actions\/upload-artifact@v4/)
    expect(job).toMatch(/if: always\(\)/)
    expect(job).toMatch(/test-results\/fluidity/)
  })
})
