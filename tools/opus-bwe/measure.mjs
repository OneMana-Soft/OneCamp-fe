// What Studio sound costs and how late it plays, measured on this machine:
//
//   node tools/opus-bwe/measure.mjs <clip.wav> [--plain] [--runs 5]
//
// Runs the worklet's own code (its decimator, framing and FIFO, and the
// model through the same loader) over a 16-bit PCM clip raised to 48 kHz,
// in 128-sample quanta as an AudioWorklet gets them, with the SIMD build
// (or --plain, the fallback). Prints the real-time factor as points of a
// core (median of the runs: 100 = a whole core for this one microphone)
// and the lag from input to output by cross-correlation. Exits 1 if the
// model fails or the output is silent, so a timing wrapper can trust rc.
import { readFileSync, readdirSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const here = dirname(fileURLToPath(import.meta.url))
const dir = join(here, "../../vendor/opus-bwe@1.6.1")
const args = process.argv.slice(2)
const clip = args.find((a) => !a.startsWith("--") && !/^\d+$/.test(a))
const plain = args.includes("--plain")
const runs = Number(args[args.indexOf("--runs") + 1]) || 5
if (!clip) {
  console.error("usage: node tools/opus-bwe/measure.mjs <clip.wav> [--plain] [--runs 5]")
  process.exit(2)
}

const pick = (re) => {
  const f = readdirSync(dir).filter((n) => re.test(n))
  if (f.length !== 1) throw new Error(`want one ${re} in ${dir}, found ${f}`)
  return join(dir, f[0])
}
const { Framer, model, STUDIO_DELAY } = await import(pathToFileURL(pick(/^studio-worklet-[0-9a-f]{8}\.js$/)).href)
const wasm = readFileSync(pick(plain ? /^bwe-[0-9a-f]{8}\.wasm$/ : /^bwe-simd-[0-9a-f]{8}\.wasm$/))

/** Mono float samples and their rate from a 16-bit PCM WAV. */
function readWav(path) {
  const b = readFileSync(path)
  if (b.toString("ascii", 0, 4) !== "RIFF" || b.toString("ascii", 8, 12) !== "WAVE") throw new Error(`${path} is not a WAV`)
  let rate = 0
  let channels = 0
  for (let at = 12; at + 8 <= b.length; ) {
    const id = b.toString("ascii", at, at + 4)
    const size = b.readUInt32LE(at + 4)
    if (id === "fmt ") {
      if (b.readUInt16LE(at + 8) !== 1 || b.readUInt16LE(at + 22) !== 16) throw new Error(`${path}: want 16-bit PCM`)
      channels = b.readUInt16LE(at + 10)
      rate = b.readUInt32LE(at + 12)
    }
    if (id === "data") {
      const n = Math.floor(size / 2 / channels)
      const out = new Float32Array(n)
      for (let i = 0; i < n; i++) out[i] = b.readInt16LE(at + 8 + i * 2 * channels) / 32768
      return { rate, samples: out }
    }
    at += 8 + size + (size & 1)
  }
  throw new Error(`${path} has no data`)
}

/** To 48 kHz by linear interpolation (the clip is speech; a microphone's rate is the browser's). */
function to48k({ rate, samples }) {
  if (rate === 48000) return samples
  const n = Math.floor((samples.length * 48000) / rate)
  const out = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const x = (i * rate) / 48000
    const k = Math.floor(x)
    const f = x - k
    out[i] = (samples[k] ?? 0) * (1 - f) + (samples[k + 1] ?? 0) * f
  }
  return out
}

const input = to48k(readWav(clip))
const Q = 128
const quanta = Math.floor(input.length / Q)
const seconds = (quanta * Q) / 48000

function once() {
  const framer = new Framer(model(wasm))
  const out = new Float32Array(quanta * Q)
  const t0 = process.hrtime.bigint()
  for (let q = 0; q < quanta; q++) framer.process(input.subarray(q * Q, q * Q + Q), out.subarray(q * Q, q * Q + Q))
  const ms = Number(process.hrtime.bigint() - t0) / 1e6
  return { ms, out }
}

/** The lag (in samples) where the output best matches the input, within 40 ms. */
function lag(a, b) {
  let best = 0
  let at = 0
  for (let d = 0; d <= 1920; d++) {
    let s = 0
    for (let i = 0; i + d < b.length; i += 2) s += a[i] * b[i + d]
    if (s > best) [best, at] = [s, d]
  }
  return at
}

once() // warm: compile and first touches, as a call's first seconds would
const times = []
let last
for (let r = 0; r < runs; r++) {
  last = once()
  times.push(last.ms)
}
let peak = 0
for (const v of last.out) peak = Math.max(peak, Math.abs(v))
if (peak === 0) {
  console.error("FAIL the output is silent")
  process.exit(1)
}
times.sort((x, y) => x - y)
const median = times[Math.floor(times.length / 2)]
const d = lag(input, last.out)
const load = (await import("node:os")).loadavg()[0].toFixed(1)
console.log(`build ${plain ? "plain" : "simd"} clip ${seconds.toFixed(2)} s runs ${runs} ms ${times.map((t) => t.toFixed(1)).join(" ")}`)
console.log(`POINTS ${((median / 1000 / seconds) * 100).toFixed(2)} of a core (median of ${runs}, load ${load})`)
console.log(`LAG ${d} samples = ${((d / 48000) * 1000).toFixed(2)} ms (FIFO ${STUDIO_DELAY} = ${((STUDIO_DELAY / 48000) * 1000).toFixed(2)} ms)`)
