import { afterEach, describe, expect, it, vi } from "vitest"

// Strong noise reduction: RNNoise between the microphone and the call, on
// the call's own audio context, from this server's files. Never a silent call.

const made: { worklet: FakeNode | null } = { worklet: null }
class FakeNode {
  connected: unknown[] = []
  destroyed = false
  connect(n: unknown) {
    this.connected.push(n)
    return n
  }
  disconnect() {
    this.connected = []
  }
  destroy() {
    this.destroyed = true
  }
}
vi.mock("@sapphi-red/web-noise-suppressor", () => ({
  loadRnnoise: vi.fn(async () => new ArrayBuffer(8)),
  RnnoiseWorkletNode: class extends FakeNode {
    constructor(_ctx: unknown, public opts: { maxChannels: number; wasmBinary: ArrayBuffer }) {
      super()
      made.worklet = this
    }
  },
}))

const lib = await import("@sapphi-red/web-noise-suppressor")
const { MicChain, applyNoise, stagesFor, MIC_CHAIN, micOf } = await import("./noise")
const { RNNOISE } = await import("./assets")

class FakeTrack {
  stopped = false
  stop() {
    this.stopped = true
  }
}
class FakeContext {
  sampleRate = 48000
  state: "running" | "suspended" = "running"
  modules: string[] = []
  audioWorklet = { addModule: vi.fn(async (u: string) => void this.modules.push(u)) }
  resume = vi.fn(async () => undefined)
  createMediaStreamSource = vi.fn(() => new FakeNode())
  createMediaStreamDestination = vi.fn(() => Object.assign(new FakeNode(), { stream: { getAudioTracks: () => [new FakeTrack()] } }))
  createAnalyser = vi.fn(() => Object.assign(new FakeNode(), { fftSize: 0, getFloatTimeDomainData: (b: Float32Array) => b.fill(0.2) }))
}
vi.stubGlobal("MediaStream", class {
  constructor(public tracks: unknown[]) {}
})

afterEach(() => {
  vi.clearAllMocks()
  vi.useRealTimers()
})

const opts = (ctx: FakeContext) => ({ kind: "audio", track: {} as MediaStreamTrack, audioContext: ctx as unknown as AudioContext }) as never

describe("strong noise reduction", () => {
  it("puts RNNoise between the microphone and the call, from this server's files", async () => {
    const ctx = new FakeContext()
    const p = new MicChain(["rnnoise"])
    await p.init(opts(ctx))
    expect(lib.loadRnnoise).toHaveBeenCalledWith({ url: RNNOISE.wasm, simdUrl: RNNOISE.simd })
    expect(ctx.modules).toEqual([RNNOISE.worklet])
    expect(made.worklet).toBeTruthy()
    expect(p.processedTrack).toBeInstanceOf(FakeTrack)
    expect(p.name).toBe(MIC_CHAIN)
    await p.destroy()
    expect(made.worklet!.destroyed).toBe(true)
    expect(p.processedTrack).toBeUndefined()
  })

  it("adds its worklet to a context once, and builds again on the same one when the microphone changes", async () => {
    const ctx = new FakeContext()
    const p = new MicChain(["rnnoise"])
    await p.init(opts(ctx))
    const first = made.worklet
    await p.restart({ kind: "audio", track: {} as MediaStreamTrack } as never)
    expect(first!.destroyed).toBe(true)
    expect(made.worklet).not.toBe(first)
    expect(ctx.audioWorklet.addModule).toHaveBeenCalledTimes(1)
    await p.destroy()
  })

  it("tells what watches the microphone the microphone it was handed, never its own sound, and the new one once restarted", async () => {
    const ctx = new FakeContext()
    const p = new MicChain(["rnnoise"])
    const headset = {} as MediaStreamTrack
    await p.init({ kind: "audio", track: headset, audioContext: ctx } as never)
    // As LiveKit's LocalTrack: with a processor set, mediaStreamTrack is the processor's output.
    const track = { getProcessor: () => p, get mediaStreamTrack() { return p.processedTrack } }
    expect(micOf(track as never)).toBe(headset)
    const laptop = {} as MediaStreamTrack
    await p.restart({ kind: "audio", track: laptop } as never)
    expect(micOf(track as never)).toBe(laptop)
    await p.destroy()
    expect(micOf({ getProcessor: () => undefined, mediaStreamTrack: laptop } as never), "no processor: the track is the microphone").toBe(laptop)
  })

  it("takes Studio out when the microphone changes, so the new one is judged before Studio runs on it", async () => {
    const ctx = new FakeContext()
    const p = new MicChain(["rnnoise", "studio"])
    await p.init(opts(ctx))
    expect(studio.studioNode).toHaveBeenCalledTimes(1)
    const laptop = {} as MediaStreamTrack
    await p.restart({ kind: "audio", track: laptop } as never)
    expect(p.stages, "a restart keeps RNNoise and drops Studio").toEqual(["rnnoise"])
    expect(studio.studioNode, "no Studio node is made for the new microphone").toHaveBeenCalledTimes(1)
    await p.destroy()
  })

  it("refuses to run where the sound can't start, rather than send silence", async () => {
    const ctx = new FakeContext()
    ctx.state = "suspended"
    await expect(new MicChain(["rnnoise"]).init(opts(ctx))).rejects.toThrow("didn't start the sound")
    expect(ctx.resume).toHaveBeenCalled()
  })

  it("says so when the microphone has sound and nothing comes out", async () => {
    vi.useFakeTimers()
    const ctx = new FakeContext()
    let call = 0
    // The input has sound; the worklet's output is silent.
    ctx.createAnalyser = vi.fn(() => {
      const quiet = call++ === 1
      return Object.assign(new FakeNode(), { fftSize: 0, getFloatTimeDomainData: (b: Float32Array) => b.fill(quiet ? 0 : 0.2) })
    })
    const silent = vi.fn()
    const p = new MicChain(["rnnoise"], silent)
    await p.init(opts(ctx))
    vi.advanceTimersByTime(4100)
    expect(silent).toHaveBeenCalledTimes(1)
    await p.destroy()
  })

  it("stays quiet about a call that sounds", async () => {
    vi.useFakeTimers()
    const silent = vi.fn()
    const p = new MicChain(["rnnoise"], silent)
    await p.init(opts(new FakeContext()))
    vi.advanceTimersByTime(4100)
    expect(silent).not.toHaveBeenCalled()
    await p.destroy()
  })
})

describe("a microphone's level", () => {
  const track = () => {
    let processor: { name: string } | undefined
    return {
      restartTrack: vi.fn(async () => undefined),
      getDeviceId: vi.fn(async () => "mic-2"),
      getProcessor: () => processor,
      setProcessor: vi.fn(async (p: { name: string }) => void (processor = p)),
      stopProcessor: vi.fn(async () => void (processor = undefined)),
    }
  }

  it("turns strong on with the browser's own reduction off underneath, and back", async () => {
    const t = track()
    await applyNoise(t as never, "strong", "standard")
    expect(t.restartTrack).toHaveBeenCalledWith(expect.objectContaining({ noiseSuppression: false, deviceId: { exact: "mic-2" } }))
    expect(t.setProcessor).toHaveBeenCalledWith(expect.objectContaining({ name: MIC_CHAIN }))
    await applyNoise(t as never, "standard", "strong")
    expect(t.stopProcessor).toHaveBeenCalled()
    expect(t.restartTrack).toHaveBeenLastCalledWith(expect.objectContaining({ noiseSuppression: true }))
  })

  it("leaves a microphone alone when nothing changes", async () => {
    const t = track()
    await applyNoise(t as never, "standard", "standard")
    expect(t.restartTrack).not.toHaveBeenCalled()
    expect(t.setProcessor).not.toHaveBeenCalled()
  })
})

// Studio sound after the noise reduction: the stages run in order, the
// watchdog hears the end of the chain, and a Studio that can't start leaves
// the call its sound with no error to the person.
const studioMade: { node: FakeNode | null } = { node: null }
vi.mock("./studio", () => ({
  studioNode: vi.fn(async () => (studioMade.node = new FakeNode())),
}))
const studio = await import("./studio")

describe("studio sound in the chain", () => {
  it("comes after RNNoise on strong, after the browser's own on standard, and never on off", () => {
    expect(stagesFor("strong", true)).toEqual(["rnnoise", "studio"])
    expect(stagesFor("standard", true)).toEqual(["studio"])
    expect(stagesFor("off", true)).toEqual([])
    expect(stagesFor("strong", false)).toEqual(["rnnoise"])
    expect(stagesFor("standard", false)).toEqual([])
  })

  it("runs microphone, RNNoise, Studio, then the call, and the watchdog hears what Studio passes on", async () => {
    const ctx = new FakeContext()
    await new MicChain(["rnnoise", "studio"], vi.fn()).init(opts(ctx))
    const source = ctx.createMediaStreamSource.mock.results[0].value as FakeNode
    const sink = ctx.createMediaStreamDestination.mock.results[0].value as FakeNode
    expect(source.connected[0]).toBe(made.worklet)
    expect(made.worklet!.connected[0]).toBe(studioMade.node)
    expect(studioMade.node!.connected[0]).toBe(sink)
    const taps = ctx.createAnalyser.mock.results.map((r) => r.value as FakeNode)
    expect(taps).toHaveLength(2)
    expect(studioMade.node!.connected).toContain(taps[1])
  })

  it("leaves the call its sound, with no error, when Studio can't start", async () => {
    vi.mocked(studio.studioNode).mockRejectedValueOnce(new Error("The model didn't load."))
    const ctx = new FakeContext()
    const off = vi.fn()
    const p = new MicChain(["rnnoise", "studio"], undefined, off)
    await expect(p.init(opts(ctx))).resolves.toBeUndefined()
    const sink = ctx.createMediaStreamDestination.mock.results[0].value as FakeNode
    expect(made.worklet!.connected).toContain(sink)
    expect(off).toHaveBeenCalledTimes(1)
    expect(p.processedTrack).toBeDefined()
  })

  it("runs Studio on a 48 kHz context of its own where the call's runs at another rate, and closes it with the chain", async () => {
    // The call's context runs at the speakers' rate: 44.1 kHz here (Chromium without a 48 kHz device), 16 kHz on a headset in a call.
    const call = Object.assign(new FakeContext(), { sampleRate: 44100 })
    const own: { options?: AudioContextOptions; close: ReturnType<typeof vi.fn> }[] = []
    vi.stubGlobal("AudioContext", class extends FakeContext {
      close = vi.fn(async () => undefined)
      constructor(public options?: AudioContextOptions) {
        super()
        own.push(this)
      }
    })
    try {
      const strongOnly = new MicChain(["rnnoise"], vi.fn())
      await strongOnly.init(opts(call))
      expect(own, "without Studio, the chain stays on the call's context").toHaveLength(0)
      await strongOnly.destroy()

      const p = new MicChain(["studio"], vi.fn())
      await p.init(opts(call))
      expect(own).toHaveLength(1)
      expect(own[0].options).toMatchObject({ sampleRate: 48000 })
      expect(vi.mocked(studio.studioNode).mock.calls.at(-1)?.[0]).toBe(own[0])
      expect(call.createMediaStreamDestination).toHaveBeenCalledTimes(1)
      expect(p.processedTrack).toBeDefined()
      await p.destroy()
      expect(own[0].close).toHaveBeenCalledTimes(1)
    } finally {
      vi.stubGlobal("AudioContext", undefined)
    }
  })

  it("puts Studio alone on a standard microphone, and takes it off again", async () => {
    let processor: { name: string; stages?: readonly string[] } | undefined
    const t = {
      getProcessor: vi.fn(() => processor),
      stopProcessor: vi.fn(async () => void (processor = undefined)),
      setProcessor: vi.fn(async (p: typeof processor) => void (processor = p)),
      restartTrack: vi.fn(async () => undefined),
      getDeviceId: vi.fn(async () => "mic"),
    }
    await applyNoise(t as never, "standard", "standard", undefined, true)
    expect(t.setProcessor).toHaveBeenCalledWith(expect.objectContaining({ stages: ["studio"] }))
    expect(t.restartTrack).not.toHaveBeenCalled()
    await applyNoise(t as never, "standard", "standard", undefined, false)
    expect(t.stopProcessor).toHaveBeenCalledTimes(1)
    expect(processor).toBeUndefined()
  })
})
