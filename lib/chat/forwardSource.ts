import { app_message_forward_path } from "@/types/paths"
import { chat_forward_type } from "@/types/user"

/**
 * The message a forward carries, by its kind: a direct message's, a group's,
 * or a channel's post with its channel. Each kind is read (its preview) by its
 * own route, so the kind is said where a forward starts and never guessed from
 * which ids happen to be set. A phone forwarded a group's message as a direct
 * message's: its preview was read by the direct message's route, which lets in
 * only the sender and the one they wrote to, so every other member of the
 * group read "Couldn't load the message preview" (CODE-REVIEWER-886 N1).
 */
export type ForwardSource =
    | { kind: "dm"; messageId: string }
    | { kind: "group"; messageId: string }
    | { kind: "channel"; channelUUID: string; postUUID: string }

// A phone forwards on its own page, whose address names the kind first: "chat"
// for a direct message's (as it always has), "group" for a group's, or the
// post's channel.
const GROUP_FORWARD = "group"

/** The phone's forward page for this message. Pure. */
export function forwardPath(source: ForwardSource): string {
    switch (source.kind) {
        case "dm":
            return `${app_message_forward_path}/${chat_forward_type}/${source.messageId}`
        case "group":
            return `${app_message_forward_path}/${GROUP_FORWARD}/${source.messageId}`
        case "channel":
            return `${app_message_forward_path}/${source.channelUUID}/${source.postUUID}`
    }
}

/** The message a forward page's address names (its two parts after /app/forward). Pure. */
export function forwardSourceOf(type: string, id: string): ForwardSource {
    if (type === chat_forward_type) return { kind: "dm", messageId: id }
    if (type === GROUP_FORWARD) return { kind: "group", messageId: id }
    return { kind: "channel", channelUUID: type, postUUID: id }
}

/** One forward's identity, for its send-once id: the message, by its kind. Pure. */
export function forwardKey(source: ForwardSource): string {
    return source.kind === "channel" ? `fwd:channel:${source.postUUID}` : `fwd:${source.kind}:${source.messageId}`
}
