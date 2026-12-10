// Studio sound: Opus's bandwidth extension (libopus 1.6.1 osce_bwe, built by
// tools/opus-bwe) on this device, for a narrowband microphone. A Bluetooth
// headset on its call profile, or a cheap USB microphone, sends nothing above
// 8 kHz, and a voice without its highs sounds muffled; the model rebuilds
// them. A cheap ear listens first (no model): only after about 2 s of speech
// with nothing above 8 kHz does the model (~650 KB) load and go into the
// chain (noise.ts), and a fullband microphone is never touched. Nothing is
// sent anywhere.

import { STUDIO } from "./assets"
import { addWorklet, wasmOnce } from "./worklet"

/** What a moment of the microphone says: speech with nothing above 8 kHz, speech with its highs, or no speech. */
export type Band = "narrow" | "full" | null

/** How long a microphone must sound narrowband before Studio sound starts. */
export const STUDIO_OPEN_MS = 2000
/** Its readings: one each 250 ms, and at least four of them. */
const TICK_MS = 250
const READINGS = 4
/** The voice's body (300-3400 Hz) under this is no speech. */
const SPEECH_DB = -70
/** Highs (9-15 kHz) this far under the body are absent: a fullband microphone's sit 30-50 dB under. */
const NARROW_GAP_DB = 60

/** Mean power, in dB, of an analyser's bins from `lo` to `hi` Hz. */
function bandDb(db: Float32Array, rate: number, lo: number, hi: number): number {
  const hz = rate / 2 / db.length
  let sum = 0
  let n = 0
  for (let i = Math.ceil(lo / hz); i <= Math.min(db.length - 1, Math.floor(hi / hz)); i++, n++) sum += 10 ** (db[i] / 10)
  return n ? 10 * Math.log10(sum / n) : -Infinity
}

/** What an analyser's dB spectrum (getFloatFrequencyData) says about the microphone. Pure. */
export function bandOf(db: Float32Array, sampleRate: number): Band {
  if (sampleRate < 32000) return null // no highs to judge by
  const body = bandDb(db, sampleRate, 300, 3400)
  if (!(body > SPEECH_DB)) return null
  return body - bandDb(db, sampleRate, 9000, 15000) >= NARROW_GAP_DB ? "narrow" : "full"
}

/**
 * Opens on about 2 s of narrowband speech. Silence (a pause) counts for
 * nothing either way; a single moment of fullband speech shuts it and starts
 * the count again.
 */
export class BandGate {
  open = false
  private since: number | null = null
  private count = 0

  feed(band: Band, now: number): boolean {
    if (band === "full") this.reset()
    else if (band === "narrow") {
      this.since ??= now
      this.count++
      if (this.count >= READINGS && now - this.since >= STUDIO_OPEN_MS) this.open = true
    }
    return this.open
  }

  reset(): void {
    this.open = false
    this.since = null
    this.count = 0
  }
}

type Ear = { band: () => Band; stop: () => void }

export interface StudioWatch {
  /** The call's audio context (the one its microphone's processors run on). */
  ctx: AudioContext
  /** The microphone as captured now (before any processor): a new one is a new device. */
  mic: () => MediaStreamTrack | undefined
  /** Puts Studio sound in the microphone's chain, or takes it out. */
  apply: (on: boolean) => Promise<void>
  load?: (ctx: AudioContext) => Promise<unknown>
  hear?: (ctx: AudioContext, mic: MediaStreamTrack) => Ear
}

/**
 * Listens to the microphone and turns Studio sound on while it is
 * narrowband: the model loads only then. A model that won't load, or a chain
 * that won't take it, leaves the call its sound and isn't tried again on
 * that microphone; a new microphone is judged afresh. Returns the way to stop
 * (which takes Studio out).
 */
export function watchStudio({ ctx, mic, apply, load = loadStudio, hear = listen }: StudioWatch): () => void {
  const gate = new BandGate()
  let track: MediaStreamTrack | undefined
  let ear: Ear | null = null
  let state: "judging" | "starting" | "on" | "given-up" = "judging"
  let turn = 0
  const takeOut = () => {
    const was = state
    state = "judging"
    turn++
    gate.reset()
    if (was === "on" || was === "starting") void apply(false).catch(() => undefined)
  }
  const tick = () => {
    const now = mic()
    if (now !== track) {
      ear?.stop()
      takeOut()
      track = now
      ear = now ? hear(ctx, now) : null
    }
    if (!ear || state === "starting" || state === "given-up") return
    const band = ear.band()
    if (state === "on") {
      if (band === "full") takeOut()
      return
    }
    if (!gate.feed(band, Date.now())) return
    state = "starting"
    const mine = ++turn
    load(ctx)
      .then(async () => {
        if (mine !== turn) return
        await apply(true)
        if (mine === turn) state = "on"
      })
      .catch(() => {
        if (mine === turn) state = "given-up"
      })
  }
  const timer = setInterval(tick, TICK_MS)
  tick()
  return () => {
    clearInterval(timer)
    ear?.stop()
    ear = null
    takeOut()
  }
}

/** The cheap ear: an analyser on the microphone as captured, nothing else. */
function listen(ctx: AudioContext, mic: MediaStreamTrack): Ear {
  const source = ctx.createMediaStreamSource(new MediaStream([mic]))
  const a = ctx.createAnalyser()
  a.fftSize = 1024
  a.smoothingTimeConstant = 0.5
  source.connect(a)
  const db = new Float32Array(a.frequencyBinCount)
  return {
    band: () => {
      a.getFloatFrequencyData(db)
      return bandOf(db, ctx.sampleRate)
    },
    stop: () => source.disconnect(),
  }
}

/** The model's WebAssembly, once per page (the SIMD build where the browser has SIMD). */
const binary = wasmOnce({ url: STUDIO.wasm, simdUrl: STUDIO.simd })

/** The model and its worklet, ready on a context. */
export const loadStudio = (ctx: AudioContext): Promise<[ArrayBuffer, void]> => Promise.all([binary(), addWorklet(ctx, STUDIO.worklet)])

/**
 * Studio sound's node on the call's context (48 kHz, as the model's framing
 * needs). `onFailed` hears when the model stops inside the worklet, which
 * then passes the microphone straight through.
 */
export async function studioNode(ctx: AudioContext, onFailed: () => void): Promise<AudioWorkletNode> {
  if (ctx.sampleRate !== 48000) throw new Error("Studio sound needs the call's sound at 48 kHz.")
  const [wasm] = await loadStudio(ctx)
  const node = new AudioWorkletNode(ctx, "onecamp-studio", {
    numberOfInputs: 1,
    numberOfOutputs: 1,
    outputChannelCount: [1],
    channelCount: 1,
    channelCountMode: "explicit",
    processorOptions: { wasm },
  })
  node.port.onmessage = (e: MessageEvent<{ failed?: string }>) => {
    if (e.data?.failed) onFailed()
  }
  node.onprocessorerror = () => onFailed()
  return node
}
