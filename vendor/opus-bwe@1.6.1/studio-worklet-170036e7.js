// Studio sound's AudioWorklet (OneCamp, lib/calls/processors/studio.ts): Opus's
// bandwidth extension (libopus 1.6.1 osce_bwe, bwe-*.wasm beside this file,
// built by tools/opus-bwe/build.sh) between a narrowband microphone and the
// call. The call's sound is 48 kHz; the model takes 10 ms at 16 kHz (160
// samples) and gives back the same 10 ms at 48 kHz (480). So: a 3:1 low-pass
// decimator, a 160-sample frame, the model, and a FIFO played a fixed
// STUDIO_DELAY later, the least that never runs dry in 128-sample quanta
// (480 - gcd(480, 128)). If the model can't start or throws, the microphone
// passes straight through and the page is told ({ failed }), so the call
// keeps its sound. Served under a name carrying its sha256: the server tells
// browsers to keep it for good.

export const STUDIO_DELAY = 448
const IN = 160
const OUT = 480

/** A windowed-sinc low-pass (Blackman, 47 taps, 7.4 kHz at 48 kHz), for taking every third sample. */
const TAPS = (() => {
  const n = 47
  const fc = 7400 / 48000
  const h = new Float32Array(n)
  let sum = 0
  for (let i = 0; i < n; i++) {
    const m = i - (n - 1) / 2
    const sinc = m === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * m) / (Math.PI * m)
    const w = 0.42 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)) + 0.08 * Math.cos((4 * Math.PI * i) / (n - 1))
    h[i] = sinc * w
    sum += h[i]
  }
  for (let i = 0; i < n; i++) h[i] /= sum
  return h
})()

// Clamped after rounding: 0.99999 rounds to 32768, which an Int16Array wraps to -32768.
const toInt16 = (v) => Math.max(-32768, Math.min(32767, Math.round(v * 32768)))

/**
 * 128 samples at 48 kHz in, 128 out, `bwe(in16, out48)` once per 480 in:
 * it reads 160 16-bit samples at 16 kHz and writes 480 at 48 kHz.
 */
export class Framer {
  constructor(bwe) {
    this.bwe = bwe
    this.hist = new Float32Array(TAPS.length * 2)
    this.at = 0
    this.phase = 0
    this.in16 = new Int16Array(IN)
    this.n16 = 0
    this.out48 = new Int16Array(OUT)
    this.fifo = new Float32Array(2048)
    this.read = 0
    this.write = STUDIO_DELAY
  }

  process(input, output) {
    const n = TAPS.length
    for (let i = 0; i < input.length; i++) {
      // The history twice over, so the filter reads it without wrapping.
      this.hist[this.at] = this.hist[this.at + n] = input[i]
      this.at = (this.at + 1) % n
      if (++this.phase < 3) continue
      this.phase = 0
      let y = 0
      for (let k = 0; k < n; k++) y += TAPS[k] * this.hist[this.at + k]
      this.in16[this.n16++] = toInt16(y)
      if (this.n16 < IN) continue
      this.n16 = 0
      this.bwe(this.in16, this.out48)
      for (let k = 0; k < OUT; k++) {
        this.fifo[this.write] = this.out48[k] / 32768
        this.write = (this.write + 1) & 2047
      }
    }
    for (let i = 0; i < output.length; i++) {
      output[i] = this.fifo[this.read]
      this.read = (this.read + 1) & 2047
    }
  }
}

/** The model from its WebAssembly (compiled here, like RNNoise's), as a Framer's `bwe`. */
export function model(bytes) {
  const mod = new WebAssembly.Module(bytes)
  // A standalone build asks for a few WASI calls it never makes in this path.
  const imports = {}
  for (const { module, name, kind } of WebAssembly.Module.imports(mod)) {
    if (kind !== "function") continue
    ;(imports[module] ??= {})[name] = () => 52 // ENOSYS
  }
  const e = new WebAssembly.Instance(mod, imports).exports
  e._initialize?.()
  const h = e.studio_create()
  if (!h) throw new Error("osce_load_models failed")
  const inAt = e.studio_in(h)
  const outAt = e.studio_out(h)
  let buf = null
  let inView = null
  let outView = null
  return (in16, out48) => {
    if (buf !== e.memory.buffer) {
      buf = e.memory.buffer
      inView = new Int16Array(buf, inAt, IN)
      outView = new Int16Array(buf, outAt, OUT)
    }
    inView.set(in16)
    e.studio_process(h)
    out48.set(outView)
  }
}

if (typeof registerProcessor === "function") {
  registerProcessor(
    "onecamp-studio",
    class extends AudioWorkletProcessor {
      constructor(options) {
        super()
        // Taken out of the call: stop, so the browser can let it go.
        this.live = true
        this.port.onmessage = (e) => {
          if (e.data === "stop") this.live = false
        }
        try {
          this.framer = new Framer(model(options.processorOptions.wasm))
        } catch (e) {
          this.fail(e)
        }
      }

      fail(e) {
        this.framer = null
        this.port.postMessage({ failed: String((e && e.message) || e) })
      }

      process(inputs, outputs) {
        if (!this.live) return false
        const out = outputs[0] && outputs[0][0]
        if (!out) return true
        const input = (inputs[0] && inputs[0][0]) || new Float32Array(out.length)
        if (this.framer) {
          try {
            this.framer.process(input, out)
            return true
          } catch (e) {
            this.fail(e)
          }
        }
        out.set(input)
        return true
      }
    },
  )
}
