import { afterEach, describe, expect, it, vi } from "vitest"
import { join } from "node:path"
import vendored from "./vendored.json"
import { BandGate, STUDIO_OPEN_MS, bandOf, watchStudio, type Band } from "./studio"
import { MIC_CHAIN, micOf } from "./noise"

// Studio sound: Opus's bandwidth extension (libopus 1.6.1, osce_bwe) on this
// device, and only when the microphone is narrowband (a Bluetooth headset, a
// cheap USB microphone). A fullband microphone is never touched.

const root = join(__dirname, "..", "..", "..")
const RATE = 48000
const FFT = 1024

/** An analyser's dB spectrum: speech at `level` dB up to `top` Hz, `above` dB over it. */
const spectrum = (top: number, above: number, level = -30): Float32Array => {
  const db = new Float32Array(FFT / 2)
  for (let i = 0; i < db.length; i++) db[i] = (i * RATE) / FFT < top ? level : above
  return db
}

afterEach(() => {
  vi.useRealTimers()
})

describe("the narrowband gate", () => {
  it("calls a microphone with nothing above 8 kHz narrow, a fullband one full, and silence neither", () => {
    expect(bandOf(spectrum(8000, -140), RATE)).toBe("narrow")
    expect(bandOf(spectrum(8000, -Infinity), RATE)).toBe("narrow")
    expect(bandOf(spectrum(4000, -140), RATE)).toBe("narrow")
    // Speech's highs sit 30-50 dB under its body on a fullband microphone.
    expect(bandOf(spectrum(24000, -30), RATE)).toBe("full")
    expect(bandOf(spectrum(8000, -75), RATE)).toBe("full")
    expect(bandOf(spectrum(24000, -100, -100), RATE)).toBeNull()
  })

  it("opens after about 2 s of narrowband speech; pauses don't count and a fullband word shuts it", () => {
    const g = new BandGate()
    expect(g.feed("narrow", 0)).toBe(false)
    expect(g.feed("narrow", 500)).toBe(false)
    expect(g.feed(null, 1000)).toBe(false)
    expect(g.feed("narrow", 1500)).toBe(false)
    expect(g.feed("narrow", STUDIO_OPEN_MS)).toBe(true)
    expect(g.open).toBe(true)
    expect(g.feed("full", STUDIO_OPEN_MS + 250)).toBe(false)
    g.reset()
    expect(g.open).toBe(false)
  })

  it("stays shut on a fullband microphone, on silence, and on two words 2 s apart", () => {
    const g = new BandGate()
    for (let t = 0; t < 10_000; t += 250) expect(g.feed(t % 1000 === 0 ? "narrow" : "full", t)).toBe(false)
    const quiet = new BandGate()
    for (let t = 0; t < 10_000; t += 250) expect(quiet.feed(null, t)).toBe(false)
    const sparse = new BandGate()
    expect(sparse.feed("narrow", 0)).toBe(false)
    expect(sparse.feed("narrow", STUDIO_OPEN_MS + 1)).toBe(false)
  })
})

describe("watching the microphone", () => {
  const mic = { id: "a" } as unknown as MediaStreamTrack
  const watch = (bands: Band[], o: { load?: () => Promise<unknown>; mics?: () => MediaStreamTrack } = {}) => {
    let i = 0
    const load = vi.fn(o.load ?? (async () => undefined))
    const apply = vi.fn(async () => undefined)
    const stopHear = vi.fn()
    const stop = watchStudio({
      ctx: {} as AudioContext,
      mic: o.mics ?? (() => mic),
      apply,
      load,
      hear: () => ({ band: () => bands[Math.min(i++, bands.length - 1)], stop: stopHear }),
    })
    return { stop, load, apply, stopHear }
  }

  it("never fetches the model for a fullband microphone", async () => {
    vi.useFakeTimers()
    const w = watch(Array<Band>(80).fill("full"))
    await vi.advanceTimersByTimeAsync(15_000)
    expect(w.load).not.toHaveBeenCalled()
    expect(w.apply).not.toHaveBeenCalled()
    w.stop()
    expect(w.stopHear).toHaveBeenCalled()
  })

  it("fetches it only once the gate opens, then turns Studio on", async () => {
    vi.useFakeTimers()
    const w = watch(Array<Band>(80).fill("narrow"))
    await vi.advanceTimersByTimeAsync(STUDIO_OPEN_MS - 500)
    expect(w.load).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1000)
    expect(w.load).toHaveBeenCalledTimes(1)
    expect(w.apply).toHaveBeenCalledWith(true)
    w.stop()
  })

  it("leaves the call its sound, quietly, when the model won't load, and doesn't try again on this microphone", async () => {
    vi.useFakeTimers()
    const w = watch(Array<Band>(80).fill("narrow"), { load: async () => Promise.reject(new Error("404")) })
    await vi.advanceTimersByTimeAsync(10_000)
    expect(w.load).toHaveBeenCalledTimes(1)
    expect(w.apply).not.toHaveBeenCalled()
    w.stop()
  })

  it("turns Studio off when the microphone changes, and judges the new one afresh", async () => {
    vi.useFakeTimers()
    let now = mic
    const w = watch(Array<Band>(80).fill("narrow"), { mics: () => now })
    await vi.advanceTimersByTimeAsync(STUDIO_OPEN_MS + 500)
    expect(w.apply).toHaveBeenLastCalledWith(true)
    now = { id: "b" } as unknown as MediaStreamTrack
    await vi.advanceTimersByTimeAsync(300)
    expect(w.apply).toHaveBeenLastCalledWith(false)
    w.stop()
  })

  it("keeps Studio on while the call's track turns into Studio's own sound, and still judges a new microphone afresh", async () => {
    vi.useFakeTimers()
    // As LiveKit's LocalTrack: once a processor is set, mediaStreamTrack is the processor's output, not the microphone.
    let device = { id: "headset" } as unknown as MediaStreamTrack
    let processor: { name: string; input: MediaStreamTrack; processedTrack: MediaStreamTrack } | undefined
    const track = { getProcessor: () => processor, get mediaStreamTrack() { return processor?.processedTrack ?? device } }
    const chain = (of: MediaStreamTrack) => ({ name: MIC_CHAIN, input: of, processedTrack: { id: "studio's sound" } as unknown as MediaStreamTrack })
    // effectsRunner's chain: Studio on sets our MicChain, off stops it; the acting line follows.
    const acting: boolean[] = []
    const apply = vi.fn(async (want: boolean) => {
      processor = want ? chain(device) : undefined
      acting.push(want)
    })
    const heard: MediaStreamTrack[] = []
    const stop = watchStudio({
      ctx: {} as AudioContext,
      mic: () => micOf(track as never),
      apply,
      load: async () => undefined,
      hear: (_, mic) => {
        heard.push(mic)
        return { band: () => "narrow", stop: () => undefined }
      },
    })
    await vi.advanceTimersByTimeAsync(STUDIO_OPEN_MS + 400)
    expect(acting, "on once the gate opens").toEqual([true])
    await vi.advanceTimersByTimeAsync(15_000)
    expect(acting, "and on still 15 s later: its own sound never takes it out").toEqual([true])
    expect(heard, "the ear hears the headset, never Studio's sound").toEqual([device])
    // A real new microphone: LiveKit restarts the processor on it.
    device = { id: "laptop" } as unknown as MediaStreamTrack
    processor = chain(device)
    await vi.advanceTimersByTimeAsync(300)
    expect(acting, "a new microphone takes Studio out").toEqual([true, false])
    expect(heard.at(-1), "and the ear hears the new one").toBe(device)
    await vi.advanceTimersByTimeAsync(STUDIO_OPEN_MS + 400)
    expect(acting, "judged afresh: narrowband, so Studio is back").toEqual([true, false, true])
    await vi.advanceTimersByTimeAsync(15_000)
    expect(acting, "and stays").toEqual([true, false, true])
    stop()
  })
})

describe("the worklet", () => {
  const entry = vendored.packages.find((p) => p.pkg === "opus-bwe") as { source: string; files: string[][] } | undefined

  it("hands osce_bwe 160 samples at 16 kHz and plays its 480 at 48 kHz, a fixed 448 samples later", async () => {
    expect(entry, "opus-bwe in vendored.json").toBeDefined()
    const file = entry!.files.find(([, to]) => to.startsWith("studio-worklet-"))
    expect(file, "the worklet in vendored.json").toBeDefined()
    const { Framer, STUDIO_DELAY } = (await import(/* @vite-ignore */ join(root, entry!.source, file![0]))) as {
      Framer: new (bwe: (in16: Int16Array, out48: Int16Array) => void) => { process: (a: Float32Array, b: Float32Array) => void }
      STUDIO_DELAY: number
    }
    expect(STUDIO_DELAY).toBe(448)
    const lengths: number[] = []
    let n = 0
    const f = new Framer((in16, out48) => {
      lengths.push(in16.length)
      expect(out48.length).toBe(480)
      for (let i = 0; i < out48.length; i++) out48[i] = ++n
    })
    const out: number[] = []
    for (let k = 0; k < 60; k++) {
      const o = new Float32Array(128)
      f.process(new Float32Array(128).fill(0.1), o)
      out.push(...o)
    }
    expect(lengths.length).toBe(Math.floor((60 * 128) / 480))
    expect(lengths.every((l) => l === 160)).toBe(true)
    expect(out.slice(0, 448).every((v) => v === 0)).toBe(true)
    expect(Math.round(out[448] * 32768)).toBe(1)
    expect(Math.round(out[448 + 959] * 32768)).toBe(960)
  })
})
