import type { ComponentType, ReactNode } from "react"
import type { AttachmentMediaReq } from "@/types/attachment"
import type { TranscriptTranslation } from "@/types/transcriptLine"
import type { OwnPresence } from "@/lib/board/presenceFields"

/**
 * Add-ons: what an edition adds to a surface both editions share, without the
 * surface naming it. An edition gives its own as the app loads, a line each
 * (lib/addOns/messages.ts, attachments.ts); with none, a surface shows nothing.
 */

/** A menu item, sheet row or bar button an add-on offers. */
export interface AddOnAction {
  /** Kept as the label changes, so the control keeps its place and focus. */
  key: string
  label: string
  icon: ComponentType<{ className?: string }>
  /** At work: it says so and takes no second press. */
  busy?: boolean
  run: () => void
}

/** Where an attachment was posted: a channel, a DM or a group, by its id. */
export interface AttachmentSource {
  srcKey: string
  srcRef: string
}

/** A message's: what it offers, and what shows under it. */
type MessageAddOn = { actions: AddOnAction[]; below: ReactNode }
/** A file's in the viewer: what it offers, and what it found. */
type AttachmentAddOn = { actions: AddOnAction[]; note: { title: string; text: string } | null }

/** A final caption line, by its id, as it was said. */
export interface CaptionLine {
  id: string
  text: string
}
/** Live captions': what shows in the captions details, and each final line's words in the viewer's language (by its id) once they come. */
type CaptionsAddOn = { control: ReactNode; translated: Readonly<Record<string, string>> }

/** A recording's transcript panel's last read: what it said of a language asked (?lang=), its failure, and the panel's own read again (resolving to what it says next). */
export interface TranscriptRead {
  translation: TranscriptTranslation | undefined
  error: unknown
  reread: () => Promise<TranscriptTranslation | undefined>
}
/** One ask's answer to a poller: lines still waiting (0: none), the seconds a 429 asked to wait, or undefined: it failed. */
export type PollAnswer = number | { retryAfter: number } | undefined
export interface Poller {
  heard(pending: number): void
  again(): void
  stop(): void
}
/** The AI edition's one poller (components/ai/transcriptTranslator): the panel's re-reads and Export's asks in a language. */
export type Poll = (ask: () => Promise<PollAnswer>, onFailed: () => void, options?: { every?: number; within?: number; onGaveUp?: () => void }) => Poller
/** Export in a language on the AI edition's poller: save() asked until it lands, what it waits for, and a failure in words (stop() on Cancel). */
export type ExportIn = (
  save: () => Promise<unknown>,
  on: { waiting(words: string): void; done(): void; failed(f: { words: string; retry: boolean }): void },
) => Poller
/** The transcript panel's: the language its reads ask for (null: as said), what shows beside Export for that read, and Export in a language once loaded. */
type TranscriptAddOn = { lang: string | null; control: (read: TranscriptRead) => ReactNode; exportIn?: ExportIn }

/**
 * A mind map node's bar offers its add-ons this (miro-15): what they need to add ideas under the node, the bar's way
 * of saying no, and its hold on its other actions while one is at work.
 */
export interface MindMapNodeOffer {
  boardId: string
  /** One of the bar's actions is at work: the others wait. */
  held: boolean
  /** Whether the action may go now: offline, it says so in the bar's way and may not. */
  ready: (title: string) => boolean
  refuse: (title: string, description: string) => void
  /** The node's words and its map's root's (null for the root itself), as they may leave this tab. */
  words: () => Promise<{ node: string; root: string | null }>
  /** Adds the ideas an answer names under the node, as one change; null when it names none. Returns them. */
  grow: (answer: unknown, words: string) => Promise<readonly unknown[] | null>
  /** This tab's presence on the board, to show where the ideas landed (miro-20 4). */
  presence?: OwnPresence | null
  /** An add-on is at work (true) or done (false): the bar holds or frees its other actions. */
  working: (on: boolean) => void
}

/** No add-on, or one that offers nothing now. */
export const NO_MESSAGE_ADD_ON: MessageAddOn = { actions: [], below: null }
export const NO_ATTACHMENT_ADD_ON: AttachmentAddOn = { actions: [], note: null }
export const NO_CAPTIONS_ADD_ON: CaptionsAddOn = { control: null, translated: {} }
export const NO_TRANSCRIPT_ADD_ON: TranscriptAddOn = { lang: null, control: () => null }

const given: {
  useMessage?: (text: string) => MessageAddOn
  useAttachment?: (media: AttachmentMediaReq | undefined, image: boolean, source: AttachmentSource | undefined) => AttachmentAddOn
  /** The call's final caption lines on screen, in order; a guest gets none. */
  useCaptions?: (lines: CaptionLine[], guest: boolean) => CaptionsAddOn
  /** A recording's transcript panel, while it is open. */
  useTranscript?: (open: boolean) => TranscriptAddOn
  useMindMapNode?: (offer: MindMapNodeOffer) => AddOnAction[]
} = {}

/** Given as an edition's module loads, before anything draws, so each hook stays one function. A second for a surface is two packages' mistake: it throws. */
export function provideAddOns(add: typeof given): void {
  const twice = Object.keys(add).filter((surface) => surface in given)
  if (twice.length) throw new Error(`The add-on ${twice} is given twice`)
  Object.assign(given, add)
}

export const useMessageAddOn = (text: string) => (given.useMessage ? given.useMessage(text) : NO_MESSAGE_ADD_ON)
export const useAttachmentAddOn: NonNullable<typeof given.useAttachment> = (media, image, source) =>
  given.useAttachment ? given.useAttachment(media, image, source) : NO_ATTACHMENT_ADD_ON
export const useCaptionsAddOn: NonNullable<typeof given.useCaptions> = (lines, guest) =>
  given.useCaptions ? given.useCaptions(lines, guest) : NO_CAPTIONS_ADD_ON
export const useTranscriptAddOn: NonNullable<typeof given.useTranscript> = (open) =>
  given.useTranscript ? given.useTranscript(open) : NO_TRANSCRIPT_ADD_ON
const NO_ACTIONS: AddOnAction[] = []
export const useMindMapNodeAddOn = (offer: MindMapNodeOffer): AddOnAction[] => (given.useMindMapNode ? given.useMindMapNode(offer) : NO_ACTIONS)
