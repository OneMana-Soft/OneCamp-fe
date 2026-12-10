// The join, measured (zoom-10): the time from a joiner's token in hand to
// the first frame of the other person's camera on its screen, on the pinned
// LiveKit server (livekit.mjs) in headless Chromium with fake devices, for
// two variants of the joiner's room options:
//   two   the app's own options with two peer connections (Firefox's and
//         Safari's join, and every call's before one connection shipped)
//   app   the app's own options as a Chromium call builds them: callRoomOptions
//         with onePeerConnection's answer from the server (page.ts)
// Alice joins first and publishes; Bob joins with the variant and the time is
// his. Each run counts the RTCPeerConnections Bob's page created (an init
// script wraps the constructor) and records the engine's own word beside it.
// The run's JSON is held to its budgets by joinBudget.mjs.
//
//   RUNS=7 OUT=test-results/calls-join.json node scripts/calls/harness/join.mjs
import { createRequire } from "node:module"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import os from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { BUSY_LOAD, hostLoad } from "../../fluidity/lib.mjs"
import { joinMetrics, summarize } from "./joinBudget.mjs"
import { devToken, startLivekit } from "./livekit.mjs"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..")
const RUNS = Number(process.env.RUNS || 7)
const OUT = process.env.OUT || join(ROOT, "test-results/calls-join.json")
const FRAME_MS = Number(process.env.FRAME_MS || 20000)
const VARIANTS = ["two", "app"]
const FAKE_ARGS = ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required"]
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const pkgVersion = (name) => JSON.parse(readFileSync(join(ROOT, "node_modules", name, "package.json"), "utf8")).version
const host = () => ({ at: new Date().toISOString(), loadavg: os.loadavg().map((x) => Math.round(x * 100) / 100), load1: hostLoad(), uptimeS: Math.round(os.uptime()) })

/** The page's bundle: page.ts with the app's modules and livekit-client, by the esbuild vitest's vite already installs. */
async function bundle() {
  const fromVitest = createRequire(createRequire(join(ROOT, "package.json")).resolve("vitest/package.json"))
  const esbuild = createRequire(fromVitest.resolve("vite/package.json"))("esbuild")
  const out = await esbuild.build({
    entryPoints: [join(ROOT, "scripts/calls/harness/page.ts")],
    bundle: true, write: false, format: "iife", platform: "browser", target: "chrome120",
    tsconfig: join(ROOT, "tsconfig.json"), define: { "process.env.NODE_ENV": '"production"' }, logLevel: "error",
  })
  return out.outputFiles[0].text
}

/** Counts the RTCPeerConnections the page creates, before any of its scripts run. */
function countPeerConnections() {
  const Native = window.RTCPeerConnection
  let made = 0
  window.RTCPeerConnection = new Proxy(Native, { construct: (t, args, nt) => (made++, Reflect.construct(t, args, nt)) })
  window.__peerConnections = () => made
}

async function page(browser, lk, code) {
  const ctx = await browser.newContext()
  const p = await ctx.newPage()
  p.on("pageerror", (e) => console.log("pageerror", e.message.slice(0, 200)))
  await p.addInitScript(countPeerConnections)
  await p.goto(`${lk.http}/`)
  await p.addScriptTag({ content: code })
  return { ctx, p }
}

async function waitMark(p, keys, ms) {
  const until = Date.now() + ms
  for (;;) {
    const m = await p.evaluate(() => window.H.marks)
    const k = keys.find((x) => x in m)
    if (k || Date.now() > until) return k ? m[k] : null
    await sleep(25)
  }
}

async function measure(browsers, lk, code, variant, i) {
  const room = `join-${variant}-${i}-${Date.now()}`
  const grant = { room, roomJoin: true, canPublish: true, canSubscribe: true }
  const load1 = hostLoad()
  const A = await page(browsers[0], lk, code)
  const B = await page(browsers[1], lk, code)
  const row = { run: i, room, load1, firstFrameMs: null, decodedMs: null, connectMs: null, peerConnections: null, engineTwo: null, onePc: null, events: [] }
  try {
    await A.p.evaluate(([v, u]) => window.H.setup(v, u), [variant, lk.url])
    await A.p.evaluate(([u, t]) => window.H.join(u, t), [lk.url, devToken("alice", grant, { name: "Alice" })])
    if ((await waitMark(A.p, ["publishDone"], FRAME_MS)) === null) throw new Error(`the first person never published in ${FRAME_MS} ms`)
    row.onePc = await B.p.evaluate(([v, u]) => window.H.setup(v, u), [variant, lk.url])
    await B.p.evaluate(([u, t]) => window.H.join(u, t), [lk.url, devToken("bob", grant, { name: "Bob" })])
    const frame = await waitMark(B.p, ["frame_alice_camera", "decoded_alice_camera"], FRAME_MS)
    await sleep(300)
    const m = await B.p.evaluate(() => window.H.marks)
    const at = (k) => (k in m ? Math.round((m[k] - m.t0) * 10) / 10 : null)
    row.firstFrameMs = frame === null ? null : Math.round((frame - m.t0) * 10) / 10
    row.decodedMs = at("decoded_alice_camera")
    row.connectMs = at("connectResolved")
    row.peerConnections = await B.p.evaluate(() => window.__peerConnections())
    row.engineTwo = await B.p.evaluate(() => window.H.engineTwo())
    row.events = await B.p.evaluate(() => window.H.events)
    if (frame === null) row.error = `no remote frame in ${FRAME_MS} ms (${row.events.map((e) => e[0]).join(", ") || "no events"})`
  } catch (e) {
    row.error = String(e.message ?? e).slice(0, 300)
  } finally {
    for (const x of [A, B]) {
      await x.p.evaluate(() => window.H?.leave()).catch(() => undefined)
      await x.ctx.close().catch(() => undefined)
    }
  }
  return row
}

mkdirSync(dirname(OUT), { recursive: true })
const started = host()
const code = await bundle()
const lk = await startLivekit({ logFile: OUT.replace(/\.json$/, "") + ".livekit.log" })
const { chromium } = await import("@playwright/test")
const browsers = await Promise.all([chromium.launch({ args: FAKE_ARGS }), chromium.launch({ args: FAKE_ARGS })])
const variants = Object.fromEntries(VARIANTS.map((v) => [v, { runs: [] }]))
try {
  for (let i = 0; i < RUNS; i++) {
    // Alternate which variant goes first, so neither always meets a warmer machine.
    for (const v of i % 2 ? [...VARIANTS].reverse() : VARIANTS) {
      const row = await measure(browsers, lk, code, v, i)
      variants[v].runs.push(row)
      console.log(`${v} ${i}: first frame ${row.firstFrameMs ?? "-"} ms, ${row.peerConnections ?? "?"} peer connection(s), load ${row.load1}${row.error ? `, FAILED: ${row.error}` : ""}`)
      await sleep(300)
    }
  }
} finally {
  await Promise.all(browsers.map((b) => b.close()))
  await lk.stop()
}
for (const v of VARIANTS) Object.assign(variants[v], summarize(variants[v].runs))
const metrics = joinMetrics({ variants })
const result = {
  method: "join to the first frame of the other person's camera, from the joiner's token in hand: two headless Chromium with fake devices, one per person; the pinned LiveKit server --dev on 127.0.0.1 (scripts/calls/harness)",
  versions: { livekitClient: pkgVersion("livekit-client"), livekitServer: lk.version, playwright: pkgVersion("@playwright/test"), chromium: browsers[0].version() },
  runsPerVariant: RUNS, busyLoad: BUSY_LOAD, started, finished: host(), variants, metrics,
}
writeFileSync(OUT, JSON.stringify(result, null, 2))
console.log(`calls-join: two p50 ${variants.two.p50} p95 ${variants.two.p95}; app p50 ${variants.app.p50} p95 ${variants.app.p95}; ratio ${metrics.joinOnePcRatio}; load ${started.loadavg.join(" ")} -> ${result.finished.loadavg.join(" ")}`)
for (const r of metrics.reasons) console.log(`calls-join: ${r}`)
console.log(`calls-join: wrote ${OUT}`)
