// The join harness's page (zoom-10): livekit-client as the app installs it,
// and the room options the app's call builds, bundled by join.mjs. A run
// joins like the call's LiveKitRoom: connect, and on SignalConnected publish
// the microphone and the camera. Times are epoch ms, comparable across the
// harness's pages on one machine.
import * as LK from "livekit-client"
import { callRoomOptions } from "@/components/livekit/roomOptions"
import { onePeerConnection } from "@/lib/calls/onePeerConnection"

type Marks = Record<string, number>
const now = () => performance.timeOrigin + performance.now()

const H = {
  marks: {} as Marks,
  events: [] as [string, number, string][],
  room: null as LK.Room | null,
  onePc: null as boolean | null,
  /** The room for a variant: "app" asks the server as the green room does, "two" keeps two connections. */
  async setup(variant: "app" | "two", url: string) {
    const mark = (k: string, t?: number) => {
      if (!(k in H.marks)) H.marks[k] = t ?? now()
    }
    H.onePc = variant === "app" ? await onePeerConnection(url) : false
    const room = new LK.Room(callRoomOptions({}, false, H.onePc))
    H.room = room
    const E = LK.RoomEvent
    room.on(E.SignalConnected, () => mark("signalConnected"))
    for (const ev of ["Reconnecting", "SignalReconnecting", "Reconnected", "Disconnected", "MediaDevicesError"] as const) {
      room.on(E[ev], (a?: unknown) => H.events.push([ev, Math.round(now()), String(a ?? "")]))
    }
    room.on(E.LocalTrackPublished, (pub) => mark(`published_${pub.source}`))
    room.on(E.TrackSubscribed, (track, pub, participant) => {
      const key = `${participant.identity}_${pub.source}`
      if (track.kind !== "video") return
      const el = track.attach() as HTMLVideoElement
      el.muted = true
      el.style.cssText = "width:640px;height:360px;object-fit:cover"
      document.body.appendChild(el)
      el.requestVideoFrameCallback((t, meta) => mark(`frame_${key}`, performance.timeOrigin + (meta.presentationTime || t)))
      const poll = async () => {
        if (H.marks[`decoded_${key}`]) return
        const stats = await track.receiver?.getStats().catch(() => null)
        for (const s of stats?.values() ?? []) if (s.type === "inbound-rtp" && s.kind === "video" && s.framesDecoded > 0) return mark(`decoded_${key}`)
        setTimeout(poll, 5)
      }
      void poll()
    })
    return H.onePc
  },
  async join(url: string, token: string) {
    const room = H.room!
    H.marks.t0 = now()
    room.once(LK.RoomEvent.SignalConnected, () => {
      const lp = room.localParticipant
      Promise.all([lp.setMicrophoneEnabled(true), lp.setCameraEnabled(true)])
        .then(() => (H.marks.publishDone = now()))
        .catch((e) => H.events.push(["publishError", Math.round(now()), String(e)]))
    })
    try {
      await room.connect(url, token)
      H.marks.connectResolved = now()
    } catch (e) {
      H.events.push(["connectError", Math.round(now()), String(e)])
    }
  },
  /** The engine's own word on its connections: true when it holds a subscriber connection of its own. */
  engineTwo() {
    const pm = (H.room as unknown as { engine?: { pcManager?: { subscriber?: unknown } } })?.engine?.pcManager
    return pm ? Boolean(pm.subscriber) : null
  },
  async leave() {
    await H.room?.disconnect().catch(() => undefined)
  },
}
;(window as unknown as { H: typeof H; LK_VERSION: string }).H = H
;(window as unknown as { LK_VERSION: string }).LK_VERSION = LK.version
