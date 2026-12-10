// How a microphone sounds in a call: the browser's own noise reduction
// (standard), RNNoise on this device (strong), or nothing at all (off, for
// music). RNNoise runs in an AudioWorklet on the call's own audio context,
// from this server's copy of its WebAssembly (assets.ts); it loads the first
// time someone chooses Strong. Nothing is sent anywhere.

import type { AudioProcessorOptions, LocalAudioTrack, Track, TrackProcessor } from "livekit-client"
import { RNNOISE } from "./assets"
import type { NoiseLevel } from "./effects"
import { CALL_MIC } from "../callMic"
import { addWorklet, noiseLib, wasmOnce } from "./worklet"

type Node = InstanceType<Awaited<ReturnType<typeof noiseLib>>["RnnoiseWorkletNode"]>

/** RNNoise's WebAssembly, fetched once per page (the SIMD build where the browser has SIMD). */
const binary = wasmOnce({ url: RNNOISE.wasm, simdUrl: RNNOISE.simd })

/** Studio's own lazy chunk, loaded only from here (effectsRunner's watcher too): this chunk already holds the assets and the
 *  worklet Studio uses, so Studio's chunk carries no copies of them. */
export const studioCode = () => import("./studio")

/** The processor's name on a track, to tell ours from anyone else's. */
export const MIC_CHAIN = "onecamp-mic-chain"

/** The microphone itself, for what watches the device (studio.ts): once a processor is set, LiveKit's mediaStreamTrack is
 *  that processor's output, our own sound, so this asks our chain (the only processor a microphone gets) what it was handed. */
export const micOf = (track: LocalAudioTrack): MediaStreamTrack | undefined =>
  (track.getProcessor() as MicChain | undefined)?.input ?? track.mediaStreamTrack

/** The stages between the microphone and the call, in order. */
export type Stage = "rnnoise" | "studio"

/**
 * The stages for a noise level, with Studio sound acting or not: Studio comes
 * after the noise is gone (RNNoise on strong, the browser's own on standard)
 * and never on off, which is for music. Pure.
 */
export const stagesFor = (level: NoiseLevel, studio: boolean): Stage[] =>
  level === "off" ? [] : [...(level === "strong" ? (["rnnoise"] as const) : []), ...(studio ? (["studio"] as const) : [])]

const sameStages = (a: readonly Stage[], b: readonly Stage[]) => a.length === b.length && a.every((s, i) => s === b[i])

/** The rate Studio's model frames the sound at (studio.ts's studioNode checks it). */
const STUDIO_RATE = 48000

/** Out of the chain, and its worklet told to stop, so it can go. */
const stopStudio = (n: AudioNode) => {
  n.disconnect()
  ;(n as Partial<AudioWorkletNode>).port?.postMessage("stop")
}

/**
 * RNNoise and Studio sound between the microphone and the call: microphone,
 * its stages in order, a new track the call sends. Rebuilt on the same
 * context when LiveKit replaces the microphone (a device switch), without
 * Studio (studio.ts judges the new microphone afresh), and torn down when it
 * stops. A Studio that can't start, fails inside, or goes silent is taken out
 * quietly (`onStudioOff`): the call keeps its sound.
 */
export class MicChain implements TrackProcessor<Track.Kind.Audio, AudioProcessorOptions> {
  readonly name = MIC_CHAIN
  processedTrack?: MediaStreamTrack
  /** The microphone's own track, as last handed in (init, or restart on a new device): what micOf reads. */
  input?: MediaStreamTrack
  private ctx?: AudioContext
  /** Studio's own 48 kHz context, where the call's runs at another rate (ownContext). */
  private own?: AudioContext
  private source?: MediaStreamAudioSourceNode
  private node?: Node
  private studio?: AudioNode
  private sink?: MediaStreamAudioDestinationNode
  private watch?: ReturnType<typeof setInterval>
  private taps: AudioNode[] = []

  /** `onSilent` hears when the microphone has sound and nothing comes out: the call would be silent. */
  constructor(
    public stages: readonly Stage[],
    private readonly onSilent?: () => void,
    private readonly onStudioOff?: () => void,
  ) {}

  async init(opts: AudioProcessorOptions): Promise<void> {
    await this.build(opts.track, opts.audioContext)
  }

  async restart(opts: AudioProcessorOptions): Promise<void> {
    this.teardown()
    // A new microphone: studio.ts judges it afresh and puts Studio back if it is narrowband.
    this.stages = this.stages.filter((s) => s !== "studio")
    await this.build(opts.track, opts.audioContext ?? this.ctx)
  }

  async destroy(): Promise<void> {
    this.teardown()
    await this.own?.close().catch(() => undefined)
    this.own = undefined
  }

  /**
   * Studio's model frames the sound at 48 kHz (studio.ts), and the call's
   * context runs at the speakers' rate: 44.1 kHz on many computers, 16 kHz on
   * a headset in a call. There, Studio's chain runs on a 48 kHz context of its
   * own, which the browser resamples the microphone into and the call's track
   * out of. Nothing, where the browser won't make or start one: Studio then
   * can't start, quietly, and the call keeps its sound.
   */
  private async ownContext(): Promise<AudioContext | undefined> {
    try {
      if (!this.own || this.own.state === "closed") this.own = new AudioContext({ sampleRate: STUDIO_RATE, latencyHint: "interactive" })
      if (this.own.state !== "running") await this.own.resume()
      return this.own.state === "running" ? this.own : undefined
    } catch {
      return undefined
    }
  }

  private async build(track: MediaStreamTrack, call: AudioContext | undefined): Promise<void> {
    this.input = track
    if (!call) throw new Error("Strong noise reduction needs the call's audio, which hasn't started.")
    const ctx = (this.stages.includes("studio") && call.sampleRate !== STUDIO_RATE && (await this.ownContext())) || call
    const rnnoise = this.stages.includes("rnnoise")
    const [m, wasmBinary] = rnnoise ? await Promise.all([noiseLib(), binary(), addWorklet(ctx, RNNOISE.worklet)]) : []
    // A suspended context passes no sound: the call would go silent.
    if (ctx.state !== "running") await ctx.resume().catch(() => undefined)
    if (ctx.state !== "running") throw new Error("This browser didn't start the sound for strong noise reduction.")
    this.ctx = ctx
    this.source = ctx.createMediaStreamSource(new MediaStream([track]))
    let last: AudioNode = this.source
    if (m && wasmBinary) {
      this.node = new m.RnnoiseWorkletNode(ctx, { maxChannels: 1, wasmBinary })
      last = last.connect(this.node)
    }
    if (this.stages.includes("studio")) {
      try {
        const { studioNode } = await studioCode()
        this.studio = await studioNode(ctx, () => this.dropStudio())
        last = last.connect(this.studio)
      } catch {
        this.studio = undefined
        this.stages = this.stages.filter((s) => s !== "studio")
        this.onStudioOff?.()
      }
    }
    this.sink = ctx.createMediaStreamDestination()
    last.connect(this.sink)
    this.processedTrack = this.sink.stream.getAudioTracks()[0]
    this.watchForSilence()
  }

  /** The node before the call: the last stage's, or the microphone's. */
  private last(): AudioNode | undefined {
    return this.studio ?? this.node ?? this.source
  }

  /** Takes Studio out, joining what came before it to the call. */
  private dropStudio(): void {
    const studio = this.studio
    if (!studio || !this.sink) return
    const before = this.node ?? this.source
    stopStudio(studio)
    before?.disconnect(studio)
    before?.connect(this.sink)
    this.studio = undefined
    this.stages = this.stages.filter((s) => s !== "studio")
    this.onStudioOff?.()
    this.watchForSilence()
  }

  /**
   * For its first 4 s, compares what goes in with what comes out: a worklet
   * that failed inside (its WebAssembly refused, say) passes silence, and the
   * person would talk to a call that hears nothing. A silent Studio is taken
   * out (and the rest watched again); a silent RNNoise is said.
   */
  private watchForSilence(): void {
    this.stopWatch()
    const ctx = this.ctx
    const end = this.last()
    if (!ctx || !this.source || !end || end === this.source || !(this.onSilent || this.studio)) return
    const tap = (n: AudioNode) => {
      const a = ctx.createAnalyser()
      a.fftSize = 512
      n.connect(a)
      this.taps.push(a)
      return a
    }
    const input = tap(this.source)
    const output = tap(end)
    const level = (a: AnalyserNode) => {
      const buf = new Float32Array(a.fftSize)
      a.getFloatTimeDomainData(buf)
      let peak = 0
      for (const v of buf) peak = Math.max(peak, Math.abs(v))
      return peak
    }
    let heard = 0
    let passed = 0
    let ticks = 0
    this.watch = setInterval(() => {
      ticks++
      if (level(input) > 0.003) heard++
      if (level(output) > 0) passed++
      if (ticks < 16) return
      this.stopWatch()
      if (heard < 4 || passed > 0) return
      if (this.studio) this.dropStudio()
      else this.onSilent?.()
    }, 250)
  }

  private stopWatch(): void {
    clearInterval(this.watch)
    this.watch = undefined
    for (const t of this.taps) t.disconnect()
    this.taps = []
  }

  private teardown(): void {
    this.stopWatch()
    this.source?.disconnect()
    this.node?.disconnect()
    this.node?.destroy()
    if (this.studio) stopStudio(this.studio)
    this.processedTrack?.stop()
    this.source = undefined
    this.node = undefined
    this.studio = undefined
    this.sink = undefined
    this.processedTrack = undefined
  }
}

/**
 * The microphone's capture for a level. Standard is LiveKit's defaults (the
 * browser's echo cancellation, noise suppression and voice isolation); strong
 * hands RNNoise the sound before the browser has cleaned it, which it does
 * better alone; off keeps echo cancellation, so a call without headphones
 * still has no echo, and nothing else. Pure.
 */
export function captureFor(level: NoiseLevel, deviceId: string | undefined): AudioCapture {
  // The room's own capture (lib/calls/callMic): one channel of speech at 48 kHz.
  const base: AudioCapture = { ...(deviceId ? { deviceId: { exact: deviceId } } : {}), ...CALL_MIC, echoCancellation: true }
  if (level === "standard") return { ...base, noiseSuppression: true, autoGainControl: true }
  if (level === "strong") return { ...base, noiseSuppression: false, autoGainControl: true, voiceIsolation: false }
  return { ...base, noiseSuppression: false, autoGainControl: false, voiceIsolation: false }
}

type AudioCapture = NonNullable<Parameters<LocalAudioTrack["restartTrack"]>[0]>

/**
 * Sets a microphone track's noise level and Studio sound: its capture, then
 * the chain its stages need (none: no processor). Throws, in words, when
 * strong can't run; the caller then sets standard back and says so. A Studio
 * that can't run only says so through `onStudioOff`.
 */
export async function applyNoise(
  track: LocalAudioTrack,
  level: NoiseLevel,
  was: NoiseLevel,
  onSilent?: () => void,
  studio = false,
  onStudioOff?: () => void,
): Promise<void> {
  const want = stagesFor(level, studio)
  const p = track.getProcessor()
  const ours = p?.name === MIC_CHAIN ? (p as MicChain) : undefined
  const same = ours ? sameStages(ours.stages, want) : want.length === 0
  if (ours && !same) await track.stopProcessor()
  if (level !== was) await track.restartTrack(captureFor(level, await track.getDeviceId()))
  if (want.length && !same) await track.setProcessor(new MicChain(want, onSilent, onStudioOff))
}
