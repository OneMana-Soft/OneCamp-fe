"use client"

import * as React from "react"

import { SkeletonRows } from "@/components/ui/skeletonRows"
import { UserRoundSearch } from "@/lib/icons"
import { whoKnowsKey } from "@/lib/whoKnows/key"
import { lazyPiece } from "@/lib/lazy/lazyPiece"
import { useDebounce } from "@/hooks/useDebounce"
import { useFreeWords } from "@/hooks/useFreeWords"

/** How many people the strip shows; the panel shows the rest with their items. */
export const STRIP_PEOPLE = 3

/**
 * How long the words stay as they are before Who knows asks about them
 * (fluid-13): once per settled text, not for each text the search sends on
 * the way while typing goes on, nor for the next one an answer landing sends.
 */
export const WHO_KNOWS_SETTLE_MS = 400

/**
 * How long the search box stays as it is, a space typed included, before the
 * place comes in while somebody types (fluid-13, MAIN's final ruling 5 Dec):
 * LIVE's moment, when the search page mounted the slot with the text its
 * search sent, 150 ms after the last key. Drawn from the first word worth
 * asking about instead, the frame came in at the second key and its heading
 * changed with each key after, work the phone did between keys.
 */
export const WHO_KNOWS_FRAME_MS = 150

// The strip's code loads after the page's (DG9's weight stays off first load).
const Strip = lazyPiece(() => import("./WhoKnowsStrip").then((m) => ({ default: m.WhoKnowsStrip })))

/**
 * Where "Who knows about …" goes on the search page. The space is held from
 * the first frame, before the strip's code or its answer arrive, so the
 * results under it never move when it fills in (it once arrived late and
 * pushed the list down). The height fits the strip's heading
 * and its three people; at 390 "See who and why" takes a line of its own, and
 * the note that you're hidden takes one person's place. "No one yet" and a
 * failure keep the same height, so nothing jumps either way. The strip gives
 * the space back only when the server refuses the asker or the words.
 * Until the code arrives the space is already the strip loading, never a
 * blank card: a blank box reads as broken. Words too short to ask about hold
 * nothing: the strip would never fill that space, and it would close under
 * results already drawn. The page keeps the slot mounted while it shows no
 * words, so typing from an empty box waits for its words to settle too; the
 * words it mounts with (a search opened by its address) are asked at once.
 * While somebody types in the page's box (`typed`, its text, filters and
 * all), the place itself waits for the keys to rest (WHO_KNOWS_FRAME_MS): it
 * comes in headed with the words they rested on, or with the first rows the
 * page draws under it (`rowsBelow`), so those rows never move for it either,
 * headed then with the words typed, which it keeps until the keys rest.
 * Given no box, it frames the words at once.
 */
export function WhoKnowsSlot({ words, typed, rowsBelow = false }: { words: string; typed?: string; rowsBelow?: boolean }) {
  const worth = whoKnowsKey(words, STRIP_PEOPLE) ? words : ""
  // The settled words: those it mounted with, then each a moment after the
  // last change; nothing to ask goes at once.
  const asked = useDebounce(worth, worth ? WHO_KNOWS_SETTLE_MS : 0)
  // The box as the keys left it, a moment after the last (a space too, as
  // LIVE's page debounced it); a box cleared lets go at once. The slot's own
  // render: the page draws nothing for it.
  const restedText = useDebounce(typed ?? "", typed?.trim() ? WHO_KNOWS_FRAME_MS : 0)
  const restedWords = useFreeWords(restedText) ?? ""
  const rested = typed === undefined ? words : restedWords
  // What the frame says: the words the keys rested on, or the words typed
  // when rows come in under it first.
  const restedOn = whoKnowsKey(rested, STRIP_PEOPLE) ? rested : ""
  // Those typed when the rows came in stay its heading until the keys rest
  // (kept from the render they came in, React's "information from previous
  // renders"): it followed each key after, a heading a key (CODE-REVIEWER-832,
  // a quick server). Let go at the rest, or when the frame goes.
  const [cameIn, setCameIn] = React.useState("")
  const early = !restedOn && rowsBelow && worth ? cameIn || worth : ""
  if (early !== cameIn) setCameIn(early)
  const framed = restedOn || early
  if (!worth || !framed) return null
  const loading = (
    <WhoKnowsFrame words={framed}>
      <StripLoading />
    </WhoKnowsFrame>
  )
  if (!asked) return loading
  return (
    <React.Suspense fallback={loading}>
      <Strip words={asked} />
    </React.Suspense>
  )
}

/**
 * The strip's card in the held space: its mark and "Who knows about …", an
 * action beside them, and the body, which scrolls inside the space under the
 * layer's fade when long names wrap at 390, never a hard cut.
 */
export function WhoKnowsFrame({ words, action, children }: { words: string; action?: React.ReactNode; children: React.ReactNode }) {
  const titleId = "who-knows-strip-title"
  return (
    <section aria-labelledby={titleId} data-who-knows-strip="" className="mt-3 flex h-[276px] flex-col rounded-xl bg-raised p-2 shadow-e1 sm:h-[208px]">
      <div className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 px-2 pb-1.5 pt-1">
        <span aria-hidden="true" className="flex size-6 items-center justify-center rounded-[7px] bg-sunken text-ink-2">
          <UserRoundSearch className="size-3.5" />
        </span>
        <h2 id={titleId} className="line-clamp-1 min-w-0 flex-1 break-words text-meta font-medium text-ink-2">
          Who knows about <span className="text-ink">“{words.trim()}”</span>
        </h2>
        {action}
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto" data-who-knows-body="" data-edge-fade="block">
        {children}
      </div>
    </section>
  )
}

/** The strip while it finds who knows: its people's rows, waiting. */
export function StripLoading() {
  return (
    <div role="status" aria-label="Finding who knows">
      <SkeletonRows rows={STRIP_PEOPLE} avatar lines={2} />
    </div>
  )
}
