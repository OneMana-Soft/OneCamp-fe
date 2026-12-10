import { afterEach, describe, expect, it, vi } from "vitest"
import { act, renderHook, waitFor } from "@testing-library/react"
import { LocalAudioTrack } from "livekit-client"
import { NO_EFFECTS, writeEffects, type CallEffects, type CameraLook } from "@/lib/calls/processors/effects"
import { FakeLocalVideoTrack, FakeMediaStream, fakeTrack } from "@/lib/testing/fakeMedia"

// When the browser's graphics are reset mid-call, the touch-up stops: the
// panel must say it is off (or "turn it on again" has nothing to turn on),
// the person hears it once, and the rest of their look stays as they chose.

const seen = vi.hoisted(() => ({
  onLost: null as null | (() => void),
  /** How the camera's processor says how long each frame's effect took. */
  onFrame: null as null | ((ms: number) => void),
  applied: 0,
  /** While set, the camera's processor is still being put on (a model loading, say). */
  cameraHold: null as null | Promise<void>,
  toast: vi.fn(),
  why: "This browser can't change your background. Chrome, Edge, Firefox and Safari 17 or later can.",
}))
vi.mock("@/lib/calls/processors/background", () => ({
  backgroundUnavailable: async () => seen.why,
  applyCamera: async (_track: unknown, _look: unknown, opts: { onLost?: () => void; onFrame?: (ms: number) => void }) => {
    seen.applied++
    seen.onLost = opts.onLost ?? null
    seen.onFrame = opts.onFrame ?? null
    if (seen.cameraHold) await seen.cameraHold
  },
}))
// The strain watch is off here, except where a test turns the real one on (strainSeen.real).
const strainSeen = vi.hoisted(() => ({ real: false }))
vi.mock("@/lib/calls/processors/strain", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/calls/processors/strain")>()
  return {
    ...real,
    lighter: (...a: Parameters<typeof real.lighter>) => (strainSeen.real ? real.lighter(...a) : null),
    watchStrain: (...a: Parameters<typeof real.watchStrain>) => (strainSeen.real ? real.watchStrain(...a) : () => undefined),
  }
})
vi.mock("@/components/livekit/callSurface", () => ({ callToast: seen.toast }))

// Studio sound's ear on a fake microphone: noise.ts's own micOf, with the chain and the watcher faked. The chain sets a
// processor as LiveKit does, so the track's mediaStreamTrack is then the chain's output, not the microphone.
const studioSeen = vi.hoisted(() => ({
  apply: null as null | ((on: boolean) => Promise<void>),
  /** What the watcher is told is the microphone, and the audio context it listens on. */
  mic: null as null | (() => MediaStreamTrack | undefined),
  ctx: null as null | AudioContext,
  /** The microphone each Studio try was on. */
  tries: [] as unknown[],
  /** Microphones whose next Studio try fails (it goes silent, say); a later try there would run. */
  failsOnce: new Set<unknown>(),
  /** While set, the microphone's chain is still being built (a model compiling, say). */
  hold: null as null | Promise<void>,
}))
vi.mock("@/lib/calls/processors/noise", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/calls/processors/noise")>()),
  applyNoise: async (track: FakeMic, _n: unknown, _was: unknown, _silent: unknown, studio = false, studioOff?: () => void) => {
    if (studioSeen.hold) await studioSeen.hold
    track.chain()
    if (!studio) return
    studioSeen.tries.push(track.raw)
    if (studioSeen.failsOnce.delete(track.raw)) studioOff?.()
  },
  studioCode: async () => ({
    watchStudio: (o: { ctx: AudioContext; mic: () => MediaStreamTrack | undefined; apply: (on: boolean) => Promise<void> }) => {
      studioSeen.apply = o.apply
      studioSeen.mic = o.mic
      studioSeen.ctx = o.ctx
      return () => undefined
    },
  }),
}))

/** A microphone as LiveKit holds it: once our chain is set, its mediaStreamTrack is the chain's output. */
let outs = 0
class FakeMic {
  raw: MediaStreamTrack
  processor: { name: string; input: MediaStreamTrack; processedTrack: MediaStreamTrack } | undefined
  audioContext = {} as AudioContext
  constructor(raw: MediaStreamTrack) {
    this.raw = raw
  }
  getProcessor() {
    return this.processor
  }
  get mediaStreamTrack() {
    return this.processor?.processedTrack ?? this.raw
  }
  /** The chain set again on this microphone: a new output each time, as setProcessor gives. */
  chain() {
    this.processor = { name: "onecamp-mic-chain", input: this.raw, processedTrack: { id: `out-${++outs}` } as MediaStreamTrack }
  }
  /** Another device: LiveKit restarts the processor on it. */
  switchTo(raw: MediaStreamTrack) {
    this.raw = raw
    this.chain()
  }
}

const { useCallEffects } = await import("./useCallEffects")
const { useGreenRoomEffects } = await import("./useGreenRoomEffects")
const { makeRunner } = await import("./effectsRunner")

afterEach(() => {
  window.localStorage.clear()
  seen.onLost = null
  seen.onFrame = null
  seen.applied = 0
  seen.cameraHold = null
  seen.toast.mockReset()
  studioSeen.hold = null
  studioSeen.apply = null
  studioSeen.mic = null
  studioSeen.ctx = null
})

/** A room whose camera is already published, with no processor on it yet. */
const roomWithCamera = () => {
  const camera = { source: "camera", track: { getProcessor: () => undefined } }
  return {
    localParticipant: {
      on: () => undefined,
      off: () => undefined,
      trackPublications: new Map([["0", camera]]),
      getTrackPublication: (source: string) => (source === "camera" ? camera : undefined),
    },
  } as never
}

describe("a touch-up the browser's graphics lost", () => {
  it("reads off in the panel, is said once, and leaves low light and the background as chosen", async () => {
    const chosen: CallEffects = { background: { kind: "blur", strength: "strong" }, noise: "standard", touchUp: "smooth", lowLight: true, studio: false }
    writeEffects(chosen)
    const room = roomWithCamera()
    const { result } = renderHook(() => useCallEffects(room))
    await waitFor(() => expect(seen.onLost).not.toBeNull())
    expect(result.current.effects).toEqual(chosen)

    act(() => seen.onLost!())

    expect(result.current.effects).toEqual({ ...chosen, touchUp: "off" })
    expect(seen.toast).toHaveBeenCalledTimes(1)
    expect(seen.toast.mock.calls[0][0]).toMatchObject({ title: "Touch-up stopped" })

    // Turning it on again puts it back on the camera.
    act(() => result.current.setTouchUp("subtle"))
    await waitFor(() => expect(seen.applied).toBe(2))
    expect(result.current.effects).toEqual({ ...chosen, touchUp: "subtle" })
  })
})

// Whether backgrounds can run in this browser is the camera's processor's own check, asked from where each surface
// puts it on: the call through its runner, the green room on its preview. The chooser shows the reason it gives.
describe("whether backgrounds can run in this browser", () => {
  it("the call asks the camera's processor, and hands on its reason", async () => {
    const room = roomWithCamera()
    const { result } = renderHook(() => useCallEffects(room))
    await expect(result.current.unavailable()).resolves.toBe(seen.why)
  })

  it("the green room asks the camera's processor, and hands on its reason", async () => {
    const { result } = renderHook(() => useGreenRoomEffects(undefined))
    await expect(result.current.unavailable()).resolves.toBe(seen.why)
  })
})

// Under Strong (or with Studio on) the call's track is the chain's own output, which every new chain replaces:
// where Studio couldn't run is kept by the microphone itself, so the watcher doesn't try it there again.
describe("Studio sound on a microphone where it couldn't run", () => {
  it("isn't tried there again under Strong, while a new microphone may try", async () => {
    const acting = vi.fn()
    const runner = makeRunner({
      room: {} as never,
      want: () => NO_EFFECTS,
      fellBack: vi.fn(),
      busy: vi.fn(),
      choose: vi.fn(),
      lightened: vi.fn(),
      studioActing: acting,
    })
    const laptop = { id: "laptop" } as MediaStreamTrack
    const headset = { id: "headset" } as MediaStreamTrack
    const track = new FakeMic(laptop)
    await runner.noise(track as never, "strong")
    expect(track.mediaStreamTrack, "under Strong the call's track is the chain's output").not.toBe(laptop)
    runner.studio(track as never, true)
    await vi.waitFor(() => expect(studioSeen.apply).not.toBeNull())
    const apply = studioSeen.apply!

    // Studio can't run on the laptop's microphone...
    studioSeen.failsOnce.add(laptop)
    await expect(apply(true)).rejects.toThrow("Studio sound couldn't run on this microphone.")
    expect(acting).toHaveBeenLastCalledWith(false)
    // ...so the watcher's next ask there is no second try.
    await expect(apply(true), "not tried again on the microphone where it failed").rejects.toThrow(
      "Studio sound couldn't run on this microphone.",
    )
    expect(studioSeen.tries, "one Studio try on the laptop's microphone").toEqual([laptop])
    expect(acting).toHaveBeenLastCalledWith(false)

    // A new microphone is judged afresh.
    track.switchTo(headset)
    await expect(apply(true)).resolves.toBeUndefined()
    expect(studioSeen.tries).toEqual([laptop, headset])
    expect(acting).toHaveBeenLastCalledWith(true)
  })
})

describe("what Studio sound's watcher listens to", () => {
  const studioRunner = () =>
    makeRunner({
      room: {} as never,
      want: () => NO_EFFECTS,
      fellBack: vi.fn(),
      busy: vi.fn(),
      choose: vi.fn(),
      lightened: vi.fn(),
      studioActing: vi.fn(),
    })

  it("hears the microphone, not the chain's output the call's track carries, and the new one after a switch", async () => {
    const runner = studioRunner()
    const laptop = { id: "laptop" } as MediaStreamTrack
    const track = new FakeMic(laptop)
    await runner.noise(track as never, "strong")
    expect(track.mediaStreamTrack, "under Strong the call's track is the chain's output").not.toBe(laptop)
    runner.studio(track as never, true)
    await vi.waitFor(() => expect(studioSeen.mic).not.toBeNull())
    expect(studioSeen.mic!(), "the watcher judges the microphone itself").toBe(laptop)
    const headset = { id: "headset" } as MediaStreamTrack
    track.switchTo(headset)
    expect(studioSeen.mic!(), "and the new microphone once LiveKit restarts the chain on it").toBe(headset)
  })

  it("listens on the audio context LiveKit holds for a real microphone track", async () => {
    // A real LocalAudioTrack on a jsdom stand-in for the browser's microphone: effectsRunner reads LiveKit's
    // protected audioContext, so a LiveKit upgrade that renames it fails here, not only in a browser.
    vi.stubGlobal("MediaStream", FakeMediaStream)
    try {
      const raw = fakeTrack("audio")
      const track = new LocalAudioTrack(raw, undefined, true)
      const ctx = { sampleRate: 48000 } as AudioContext
      // As LiveKit's LocalParticipant does when it publishes a microphone.
      track.setAudioContext(ctx)
      studioRunner().studio(track, true)
      await vi.waitFor(() => expect(studioSeen.ctx).not.toBeNull())
      expect(studioSeen.ctx, "the watcher listens on the call's own context").toBe(ctx)
      expect(studioSeen.mic!(), "with no chain set, the track's own microphone").toBe(raw)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

/** The browser's CPU pressure, as the Compute Pressure API reports it to the strain watch. */
const pressure = { say: null as null | ((records: { state: string }[]) => void) }
class FakePressure {
  constructor(cb: (records: { state: string }[]) => void) {
    pressure.say = cb
  }
  observe() {
    return Promise.resolve()
  }
  disconnect() {
    pressure.say = null
  }
}

/** A runner whose Studio sound acts on a headset, with the strain watch on: the stored choice is what it chooses. */
const whileStudioActs = async () => {
  let want: CallEffects = { ...NO_EFFECTS }
  const choose = vi.fn((e: Partial<CallEffects>) => {
    want = { ...want, ...e }
  })
  const runner = makeRunner({ room: {} as never, want: () => want, fellBack: vi.fn(), busy: vi.fn(), choose, lightened: vi.fn(), studioActing: vi.fn() })
  const track = new FakeMic({ id: "headset" } as MediaStreamTrack)
  runner.studio(track as never, true)
  await vi.waitFor(() => expect(studioSeen.apply).not.toBeNull())
  await studioSeen.apply!(true)
  const stop = runner.watch()
  await vi.waitFor(() => expect(pressure.say).not.toBeNull())
  return { runner, track, choose, stop, want: () => want }
}

// V-1708: a noise-level change rebuilds the microphone's chain (a restarted microphone, a new audio context, the
// model compiled again), and the computer is busy for those seconds. The strain watch read that burst as a
// struggling computer and took Studio sound away for good (the stored choice), with nobody touching it.
describe("a noise-level change while Studio sound is acting", () => {
  afterEach(() => {
    strainSeen.real = false
    pressure.say = null
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it("never turns Studio sound off: the rebuild's own busy seconds aren't a struggling computer", async () => {
    strainSeen.real = true
    vi.stubGlobal("PressureObserver", FakePressure)
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout", "Date"] })
    const { runner, track, choose, stop, want } = await whileStudioActs()

    // Strong: the chain is rebuilt; the watcher hears the restarted microphone and puts Studio back at +3 s.
    await runner.noise(track as never, "strong")
    await vi.advanceTimersByTimeAsync(1000)
    pressure.say!([{ state: "serious" }])
    await vi.advanceTimersByTimeAsync(2000)
    await studioSeen.apply!(true)
    pressure.say!([{ state: "serious" }])
    await vi.advanceTimersByTimeAsync(2000)
    pressure.say!([{ state: "critical" }])
    await vi.advanceTimersByTimeAsync(2000)
    // Three busy readings since Studio came back, all inside the window after its rebuild.
    pressure.say!([{ state: "serious" }])
    await vi.advanceTimersByTimeAsync(2000)
    pressure.say!([{ state: "nominal" }])
    await vi.advanceTimersByTimeAsync(6000)

    expect(choose, "nothing chose for the person after a level change").not.toHaveBeenCalled()
    expect(want().studio, "Studio sound is still on 15 s after the level change").toBe(true)
    expect(want().noise).toBe("standard")
    expect(seen.toast).not.toHaveBeenCalledWith(expect.objectContaining({ title: "Effects made lighter" }))
    stop()
  })

  it("still lightens a computer that keeps struggling once the chain has settled", async () => {
    strainSeen.real = true
    vi.stubGlobal("PressureObserver", FakePressure)
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout", "Date"] })
    const { runner, track, choose, stop, want } = await whileStudioActs()

    await runner.noise(track as never, "strong")
    await vi.advanceTimersByTimeAsync(3000)
    await studioSeen.apply!(true)
    // Long after the rebuild, the computer stays under pressure: Studio sound goes first, and it is said.
    await vi.advanceTimersByTimeAsync(10_000)
    for (const state of ["serious", "critical", "serious"]) {
      pressure.say!([{ state }])
      await vi.advanceTimersByTimeAsync(2000)
    }
    expect(choose).toHaveBeenCalledTimes(1)
    expect(want().studio).toBe(false)
    expect(seen.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Effects made lighter" }))
    stop()
  })
})

describe("the strain watch across a rebuilt chain", () => {
  afterEach(() => {
    strainSeen.real = false
    pressure.say = null
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it("counts afresh after a level change: readings from the old chain don't carry over to the new one", async () => {
    strainSeen.real = true
    vi.stubGlobal("PressureObserver", FakePressure)
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout", "Date"] })
    const { runner, track, choose, stop, want } = await whileStudioActs()

    // Two busy readings on the old chain, long after it was built...
    await vi.advanceTimersByTimeAsync(10_000)
    pressure.say!([{ state: "serious" }])
    await vi.advanceTimersByTimeAsync(2000)
    pressure.say!([{ state: "critical" }])
    await vi.advanceTimersByTimeAsync(2000)
    // ...then Strong, Studio back at +3 s, and one busy reading once the new chain has settled.
    await runner.noise(track as never, "strong")
    await vi.advanceTimersByTimeAsync(3000)
    await studioSeen.apply!(true)
    await vi.advanceTimersByTimeAsync(10_000)
    pressure.say!([{ state: "serious" }])
    await vi.advanceTimersByTimeAsync(2000)

    expect(choose, "one reading on the new chain is no struggling computer").not.toHaveBeenCalled()
    expect(want().studio).toBe(true)
    stop()
  })
})

// V-1708 (CODE-REVIEWER-734): the strain watch counts nothing a person's own change makes busy. A camera effect put
// on is a rebuild, as a level change is; no reading counts while a chain is still being built, however long that
// takes; and frame times from a camera effect that is off are no struggling computer later.
describe("the strain watch and an effect's own busy seconds", () => {
  const BLUR: CameraLook = { background: { kind: "blur", strength: "strong" }, touchUp: "off", lowLight: false }
  const NO_LOOK: CameraLook = { background: { kind: "none" }, touchUp: "off", lowLight: false }

  /** Studio sound acting, with the strain watch on, long after the chain was built: readings count from here. */
  const settled = async () => {
    strainSeen.real = true
    vi.stubGlobal("PressureObserver", FakePressure)
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout", "Date"] })
    const s = await whileStudioActs()
    await vi.advanceTimersByTimeAsync(10_000)
    return s
  }

  afterEach(() => {
    strainSeen.real = false
    pressure.say = null
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it("a camera effect put on while Studio acts: the camera's own busy seconds don't turn Studio sound off", async () => {
    const { runner, choose, stop, want } = await settled()
    let loaded!: () => void
    seen.cameraHold = new Promise<void>((r) => (loaded = r))
    const camera = runner.camera(new FakeLocalVideoTrack(fakeTrack("video")) as never, BLUR)
    // The background's model loading, the computer busy throughout...
    await vi.advanceTimersByTimeAsync(500)
    for (const state of ["serious", "critical", "serious"]) {
      pressure.say!([{ state }])
      await vi.advanceTimersByTimeAsync(2000)
    }
    loaded()
    await camera
    // ...and a moment after it is on.
    pressure.say!([{ state: "critical" }])
    await vi.advanceTimersByTimeAsync(1000)

    expect(choose, "a camera change's busy seconds chose for the person").not.toHaveBeenCalled()
    expect(want().studio).toBe(true)
    stop()
    expect(vi.getTimerCount(), "nothing the watch started outlives it").toBe(0)
  })

  it("no reading counts while a chain is still being built, however long that takes", async () => {
    const { runner, track, choose, stop, want } = await settled()
    let built!: () => void
    studioSeen.hold = new Promise<void>((r) => (built = r))
    const level = runner.noise(track as never, "strong")
    // Eight seconds of a model compiling, the computer busy throughout.
    for (const state of ["serious", "critical", "serious", "critical"]) {
      await vi.advanceTimersByTimeAsync(2000)
      pressure.say!([{ state }])
    }
    expect(choose, "readings while the chain was being built chose for the person").not.toHaveBeenCalled()
    built()
    await level
    expect(want().studio).toBe(true)
    stop()
  })

  it("frame times from a camera effect that was turned off don't count as strain later", async () => {
    const { runner, choose, stop, want } = await settled()
    const video = new FakeLocalVideoTrack(fakeTrack("video")) as never
    await runner.camera(video, BLUR)
    // Its last frames were slow (its model warming up, say)...
    for (let i = 0; i < 5; i++) seen.onFrame!(40)
    // ...then it is turned off, and no more frames come.
    await runner.camera(video, NO_LOOK)
    await vi.advanceTimersByTimeAsync(20_000)

    expect(choose, "an effect that is off chose for the person").not.toHaveBeenCalled()
    expect(want().studio).toBe(true)
    stop()
  })

  it("still lightens a computer whose camera effect keeps running slow, once it has settled", async () => {
    const { runner, choose, stop, want } = await settled()
    await runner.camera(new FakeLocalVideoTrack(fakeTrack("video")) as never, BLUR)
    for (let s = 0; s < 20; s++) {
      seen.onFrame!(40)
      await vi.advanceTimersByTimeAsync(1000)
    }
    expect(choose).toHaveBeenCalledTimes(1)
    expect(want().studio).toBe(false)
    stop()
  })
})

describe("a real device change after a level change", () => {
  it("still takes Studio sound out and judges the new microphone afresh, without touching the stored choice", async () => {
    const acting = vi.fn()
    const choose = vi.fn()
    const runner = makeRunner({ room: {} as never, want: () => NO_EFFECTS, fellBack: vi.fn(), busy: vi.fn(), choose, lightened: vi.fn(), studioActing: acting })
    const headset = { id: "headset" } as MediaStreamTrack
    const usb = { id: "usb" } as MediaStreamTrack
    const track = new FakeMic(headset)
    runner.studio(track as never, true)
    await vi.waitFor(() => expect(studioSeen.apply).not.toBeNull())
    const apply = studioSeen.apply!
    await apply(true)
    await runner.noise(track as never, "strong")
    await apply(true)
    expect(acting).toHaveBeenLastCalledWith(true)

    // A USB microphone, inside the level change's settle window: the watcher sees a new device and takes Studio out...
    track.switchTo(usb)
    expect(studioSeen.mic!(), "the watcher hears the new device").toBe(usb)
    await apply(false)
    expect(acting, "a device change drops Studio sound").toHaveBeenLastCalledWith(false)
    // ...then judges it afresh: Studio may run on it.
    await expect(apply(true)).resolves.toBeUndefined()
    expect(studioSeen.tries.at(-1)).toBe(usb)
    expect(acting).toHaveBeenLastCalledWith(true)
    expect(choose, "a device change never writes the person's choice").not.toHaveBeenCalled()
  })
})
