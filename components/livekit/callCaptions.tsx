"use client"

import { useEffect, useRef, useState, type Ref } from "react"
import type { CaptionLine } from "@/lib/addOns/core"
import { HUE_CLASS } from "@/components/ui/graphics/hues"
import { type CampHue } from "@/lib/campHue"
import { personHue } from "@/lib/utils/getAvatarColor"
import { cn } from "@/lib/utils/helpers/cn"
import { TypingText } from "./CallStage"

/*
 * Live captions over the call's dock (CALL-BUG-2, meet-06): each speaker's
 * words, in the viewer's language once they come, and what the call keeps of
 * each caption event. Only the call itself draws them (VideoConference, a
 * chunk of its own), so a guest's door and a recording's page don't carry them.
 */

export interface CaptionEntry {
  identity: string
  name: string
  text: string
  /** The final lines the text is made of, in order (a translation reads them by id). */
  lines?: CaptionLine[]
}

/** Over the dock as drawn (its top + 12 px from the page's foot), from the stage's foot. */
export const CAPTIONS_BOTTOM = "calc(var(--call-dock-floor, 84px) - var(--call-stage-foot, 0px))"
const NO_TRANSLATION: Readonly<Record<string, string>> = {}

/**
 * A speaker's words in the viewer's language (meet-06): each final line as
 * said until its translation comes, in order, never twice. Hover (a mouse) or
 * a tap shows what was said under it; a second tap puts it away.
 */
function TranslatedCaption({ entry, lines, translated }: { entry: CaptionEntry; lines: CaptionLine[]; translated: Readonly<Record<string, string>> }) {
  const [pinned, setPinned] = useState(false)
  const [hover, setHover] = useState(false)
  const open = pinned || hover
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-label={open ? "Hide what was said" : "Show what was said"}
      onClick={() => setPinned((p) => !p)}
      onPointerEnter={(ev) => ev.pointerType === "mouse" && setHover(true)}
      onPointerLeave={() => setHover(false)}
      className="pointer-events-auto block w-full cursor-pointer rounded-[6px] text-left focus-visible:outline-2 focus-visible:outline-brand"
      data-caption-translated=""
    >
      <span className="line-clamp-3 text-lg leading-[26px] text-[#EEEEF0]">
        <TypingText text={lines.map((l) => translated[l.id] ?? l.text).join(" ")} />
      </span>
      {open ? <span className="mt-1 line-clamp-3 block text-ui text-ink-2">{entry.text}</span> : null}
    </button>
  )
}

/** A bar over the dock lifts the captions by its room, by transform. Pure. */
export const captionsLift = (lift: number) => (lift > 0 ? `translateY(${-Math.round(lift)}px)` : undefined)

/**
 * Live captions (C9): one dark block above the dock, each speaker's name in
 * their own colour over 18/26 text, two speakers and three lines at most.
 * Read out as they change. Never under the dock or a bar over it (`lift`).
 */
export function CaptionsOverlay({
  entries,
  idleMessage,
  lift = 0,
  boxRef,
  hueOf = (identity, name) => personHue(name || identity),
  translated = NO_TRANSLATION,
}: {
  entries: CaptionEntry[]
  /** Each final line's words in the viewer's language, by its id, once they come (meet-06). */
  translated?: Readonly<Record<string, string>>
  idleMessage: string
  lift?: number
  boxRef?: Ref<HTMLDivElement>
  /** Each speaker's colour in the call (useCallHues), so a caption's name matches their tile. */
  hueOf?: (identity: string, name: string) => CampHue
}) {
  const shown = entries.slice(-2)
  // Each translated line's first paint, once, for the walk's caption lag (captions:final:<id> is the batcher's).
  const marked = useRef(new Set<string>())
  useEffect(() => {
    for (const e of shown) {
      for (const l of e.lines ?? []) {
        if (translated[l.id] === undefined || marked.current.has(l.id)) continue
        marked.current.add(l.id)
        performance.mark(`captions:translated:${l.id}`)
      }
    }
  })
  return (
    <div aria-live="polite" style={{ bottom: CAPTIONS_BOTTOM }} className="pointer-events-none absolute left-1/2 z-[var(--z-fixed)] w-full max-w-[720px] -translate-x-1/2 px-4">
      <div
        ref={boxRef}
        style={{ transform: captionsLift(lift) }}
        className="rounded-[12px] bg-[rgb(11_12_14/0.84)] px-3.5 py-2.5 transition-transform duration-200 ease-out motion-reduce:transition-none"
        data-captions=""
      >
        {shown.length === 0 ? (
          <p className="text-ui text-ink-2">{idleMessage}</p>
        ) : (
          shown.map((e) => {
            const hue = hueOf(e.identity, e.name)
            return (
              <div key={e.identity} className="py-0.5">
                <span className={cn(HUE_CLASS[hue], "block text-meta font-semibold text-hue-ink")}>{e.name}</span>
                {e.lines?.some((l) => translated[l.id] !== undefined) ? (
                  <TranslatedCaption entry={e} lines={e.lines} translated={translated} />
                ) : (
                  <span className="line-clamp-3 text-lg leading-[26px] text-[#EEEEF0]">
                    <TypingText text={e.text} />
                  </span>
                )}
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}

/** What each speaker says on screen: their final lines in order, by id (meet-06 translates them by id). */
export interface HeardCaptions {
  [identity: string]: { name: string; lines: { id: string; text: string }[]; lastFinalId: string; id: string; lastUpdate: number }
}

/**
 * A caption event heard, the next state (pure). Only a FINAL line is kept, once
 * by its id, after the speaker's earlier ones; an interim one (still being
 * said) and an empty one change nothing, so nothing unsaid is ever translated.
 */
export function captionHeard(
  prev: HeardCaptions,
  data: { id?: string; text?: string; isFinal?: boolean; participantName?: string; participantIdentity?: string },
  now: number,
): HeardCaptions {
  const text = (data.text || "").trim()
  if (!data.isFinal || !text) return prev
  const who = data.participantIdentity || "unknown_user"
  const id = data.id || `${who}@${now}`
  const current = prev[who]
  if (current?.lastFinalId === id) return prev
  return {
    ...prev,
    [who]: { name: data.participantName || "Unknown", lines: [...(current?.lines ?? []), { id, text }], lastFinalId: id, id, lastUpdate: now },
  }
}

