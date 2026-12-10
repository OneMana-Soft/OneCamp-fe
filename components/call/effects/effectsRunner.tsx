"use client"

// What puts a call's effects on its tracks, says when one can't run, and
// makes them lighter when the computer struggles: loaded with the first
// effect someone turns on (useCallEffects), with the processors after it.

import { ToastAction } from "@/components/ui/toast"
import { callToast } from "@/components/livekit/callSurface"
import { NO_EFFECTS, cameraOn, lookOf, sameLook, type CallEffects, type CameraLook, type NoiseLevel } from "@/lib/calls/processors/effects"
import type { LocalAudioTrack, LocalVideoTrack, Room } from "livekit-client"

/** What the hook shares with its runner: the room, what is on the tracks, and how to say what changed. */
export interface RunnerContext {
  room: Room
  /** The effects chosen now. */
  want: () => CallEffects
  /** Puts the choice back to what the tracks have, when an effect can't run. */
  fellBack: (e: Partial<CallEffects>) => void
  busy: (b: "camera" | "noise" | null) => void
  /** Changes the choice, as the strain watch does. */
  choose: (e: Partial<CallEffects>) => void
  /** Says the strain watch has made the effects lighter (the panel shows it while it holds). */
  lightened: () => void
  /** Says whether Studio sound is in the microphone's chain now. */
  studioActing?: (on: boolean) => void
}

export interface Runner {
  /** The camera's look (its background, touch-up and low light), as one processor. */
  camera: (track: LocalVideoTrack, look: CameraLook) => Promise<void>
  noise: (track: LocalAudioTrack, n: NoiseLevel) => Promise<void>
  /**
   * Studio sound chosen or not for a microphone: while chosen, its ear
   * listens (studio.ts) and puts Studio in the microphone's chain while the
   * microphone is narrowband. Nothing is said when it can't run.
   */
  studio: (track: LocalAudioTrack | null, on: boolean) => void
  /** Watches for a struggling computer while an effect is on; returns the way to stop. */
  watch: () => () => void
}

/** The call's audio context, which LiveKit gives each microphone for its processors (none yet: no Studio sound). */
const audioContextOf = (track: LocalAudioTrack): AudioContext | undefined => (track as unknown as { audioContext?: AudioContext }).audioContext

/**
 * Frame times older than this are from a camera effect that is off or stalled: they don't count as strain, so none
 * outlives its chain (V-1708). Two of the strain watch's 2 s checks, not one: a struggling computer's frames come in
 * clumps, a check apart. A camera effect turned off is a rebuild, so its last frames are older than this before any
 * reading counts again.
 */
const FRAMES_STALE_MS = 4000

/** The camera's processor's own check (CallEffectsControl.unavailable), imported where the call puts it on. */
export const backgroundUnavailable = () => import("@/lib/calls/processors/background").then((m) => m.backgroundUnavailable())

export function makeRunner(ctx: RunnerContext): Runner {
  // studio: whether Studio sound is in the microphone's chain now (not whether it is chosen).
  const onTrack: { camera: CameraLook; noise: NoiseLevel; studio: boolean } = { camera: lookOf(NO_EFFECTS), noise: "standard", studio: false }
  // at: when the last frame came, so frame times from a camera effect that is off (or stalled) don't count as strain.
  const frames: { avg: number | null; at: number } = { avg: null, at: -Infinity }
  const onFrame = (ms: number) => {
    if (!Number.isFinite(ms) || ms < 0) return
    frames.avg = frames.avg === null ? ms : frames.avg * 0.9 + ms * 0.1
    frames.at = Date.now()
  }

  // When an effect's chain was last rebuilt, for the strain watch (Infinity while it is): the busy seconds of a
  // camera effect put on, a level change, or Studio going in or out are the person's own choice, not a struggling
  // computer (V-1708).
  let rebuilding = 0
  let rebuiltAt = -Infinity
  const rebuilt = async <T,>(f: () => Promise<T>): Promise<T> => {
    rebuilding++
    try {
      return await f()
    } finally {
      rebuilding--
      rebuiltAt = Date.now()
    }
  }

  // The browser's graphics were lost: the camera carries on without the touch-up (low light needs no graphics).
  const onLost = () => {
    onTrack.camera = { ...onTrack.camera, touchUp: "off" }
    callToast({ title: "Touch-up stopped", description: "This browser's graphics were reset. Turn the touch-up on again to try.", variant: "destructive" })
    ctx.fellBack({ touchUp: "off" })
  }

  const camera = async (track: LocalVideoTrack, look: CameraLook) => {
    if (sameLook(onTrack.camera, look) && (!cameraOn(look) || track.getProcessor())) return
    ctx.busy("camera")
    try {
      const { applyCamera } = await import("@/lib/calls/processors/background")
      await rebuilt(() => applyCamera(track, look, { onFrame, onLost }))
      onTrack.camera = look
    } catch (e) {
      // The camera shows the room as it is: say so, and offer to turn it off.
      callToast({
        title: "Your camera effect couldn't start",
        description: `${(e as Error).message || "Try again."} ${look.background.kind === "none" ? "People see you as your camera does." : "People see your room as it is."}`,
        variant: "destructive",
        action: (
          <ToastAction altText="Turn your camera off" onClick={() => void ctx.room.localParticipant.setCameraEnabled(false)}>
            Turn camera off
          </ToastAction>
        ),
      })
      ctx.fellBack(onTrack.camera)
    } finally {
      ctx.busy(null)
    }
  }

  const strongOff = (why: string) => {
    callToast({ title: "Strong noise reduction is off", description: `${why} Your browser's own noise reduction is on.`, variant: "destructive" })
    ctx.fellBack({ noise: "standard" })
  }

  // The microphone's chain (noise.ts): one change at a time, since each may
  // restart the track or replace its processor.
  let micTurn: Promise<unknown> = Promise.resolve()
  const onMic = <T,>(f: () => Promise<T>): Promise<T> => {
    const p = micTurn.then(f, f)
    micTurn = p.catch(() => undefined)
    return p
  }
  const acting = (on: boolean) => {
    onTrack.studio = on
    ctx.studioActing?.(on)
  }
  // Microphones whose Studio couldn't run (it failed inside, or went silent): not tried again on them.
  const studioFailed = new WeakSet<MediaStreamTrack>()
  const chain = (track: LocalAudioTrack, n: NoiseLevel, was: NoiseLevel, studio: boolean) =>
    onMic(async () => {
      const { applyNoise, micOf } = await import("@/lib/calls/processors/noise")
      // The microphone itself: under Strong, or with Studio on, mediaStreamTrack is the chain's output, which the next chain replaces.
      const mic = micOf(track)
      const studioOff = () => {
        if (mic) studioFailed.add(mic)
        acting(false)
      }
      await rebuilt(() =>
        applyNoise(
          track,
          n,
          was,
          () => {
            // The call would hear nothing: back to the browser's own.
            void chain(track, "standard", "strong", false).then(() => (onTrack.noise = "standard"))
            strongOff("It wasn't passing your voice on.")
          },
          studio,
          studioOff,
        ),
      )
      onTrack.noise = n
      acting(studio && !(mic && studioFailed.has(mic)))
    })

  const noise = async (track: LocalAudioTrack, n: NoiseLevel) => {
    const was = onTrack.noise
    if (was === n) return
    ctx.busy("noise")
    try {
      // A new level restarts the microphone, which studio.ts then judges afresh.
      await chain(track, n, was, false)
    } catch (e) {
      strongOff((e as Error).message || "It couldn't start here.")
    } finally {
      ctx.busy(null)
    }
  }

  // Studio sound's ear, on one microphone at a time.
  let ear: { track: LocalAudioTrack; stop: () => void } | null = null
  const studio = (track: LocalAudioTrack | null, on: boolean) => {
    if (ear && (!on || ear.track !== track)) {
      ear.stop()
      ear = null
    }
    const ac = track && audioContextOf(track)
    if (!on || ear || !track || !ac) return
    let stop: (() => void) | null = null
    let live = true
    ear = {
      track,
      stop: () => {
        live = false
        stop?.()
      },
    }
    void import("@/lib/calls/processors/noise").then(async ({ micOf, studioCode }) => {
      const { watchStudio } = await studioCode()
      if (!live) return
      stop = watchStudio({
        ctx: ac,
        mic: () => micOf(track),
        apply: async (want) => {
          const mic = micOf(track)
          if (want && mic && studioFailed.has(mic)) throw new Error("Studio sound couldn't run on this microphone.")
          if (want !== onTrack.studio) await chain(track, onTrack.noise, onTrack.noise, want)
          if (want && !onTrack.studio) throw new Error("Studio sound couldn't run on this microphone.")
        },
      })
    })
  }

  // A struggling computer: something lighter, said; and when nothing is left
  // to take without changing what people see, the person is asked.
  const watch = () => {
    let stop: (() => void) | null = null
    let live = true
    void import("@/lib/calls/processors/strain").then(({ lighter, watchStrain }) => {
      if (!live) return
      stop = watchStrain(() => {
        const now = ctx.want()
        const step = lighter(now, onTrack.studio)
        if (step) {
          ctx.choose(step.next)
          ctx.lightened()
          callToast({ title: "Effects made lighter", description: step.said })
        } else if (now.background.kind !== "none") {
          callToast({ title: "Your computer is busy", description: "Your background effect is using a lot of it. Turning it off, or your camera, would help the call." })
        }
      }, () => (Date.now() - frames.at < FRAMES_STALE_MS ? frames.avg : null), Date.now, () => (rebuilding ? Infinity : rebuiltAt))
    })
    return () => {
      live = false
      stop?.()
    }
  }

  return { camera, noise, studio, watch }
}
