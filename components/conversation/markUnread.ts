import type { MouseEvent } from "react"
import type { Dispatch } from "@reduxjs/toolkit"
import type { Toast } from "@/hooks/use-toast"
import type * as ThreadFollow from "@/lib/conversation/threadFollow"
import type { cachedData } from "@/lib/swrMutate"
import type { ConversationRef } from "@/lib/conversation/types"

/**
 * Mark unread (chat B27; slack-11: "mark unread anywhere", as Slack has it),
 * one path for every place a message offers it: its More menu on a computer,
 * the phone's long-press sheet and Alt-click on the message (D-SD3). This is
 * its work, a chunk loaded on use; the rows and the click that call it are
 * components/conversation/useMarkUnread and desktopUnread. It imports none of the shared core
 * (a chunk that did re-cut every route's chunks): its caller hands it the
 * store's dispatch, the toast and the thread calls (UnreadKit).
 *
 * - A message in a channel, a DM or a group, and a thread's root (which sits
 *   in one): the message and everything after it that isn't yours are unread
 *   again (lib/conversation/readPosition markUnreadFrom, its own chunk).
 * - A thread's reply: the thread is unread again, in Threads, until you open
 *   it (lib/conversation/threadFollow setThreadRead). The server keeps a
 *   thread's read only for someone who follows it, so nobody else is offered
 *   it: no row that would do nothing.
 */

/** Where Mark unread on a message acts: its conversation, or the thread a reply is in. */
export type UnreadScope = { conversation: ConversationRef } | { thread: string }

/** What the work takes from where it's called (useMarkUnread unreadWork). */
export interface UnreadKit {
  dispatch: Dispatch
  toast: (t: Toast) => unknown
  /** lib/conversation/threadFollow: a thread's read, its lists, its standing's key. */
  threadFollow: typeof ThreadFollow
  /** lib/swrMutate's: a key's cached answer, read without a request. */
  cachedData: typeof cachedData
  /** The toast when it can't be done, in its caller's words. */
  failed: Toast
  /** lib/utils/apiError's apiErrorMessage and apiErrorStatus: why, in the server's words when it gave some. */
  said: (error: unknown, fallback: string) => string
  status: (error: unknown) => number
  /** A toast's Try again (components/ui/toast ToastAction), as a doc's save offers it. */
  retry: (again: () => void) => Toast["action"]
}

/**
 * Marks it unread; a toast says so, for a thread where it waits, and when it
 * can't, why: the server's words for a refusal, and Try again for a failure
 * that can pass (no answer, a server fault).
 */
export async function markUnreadIn(kit: UnreadKit, scope: UnreadScope, messageId: string) {
  const again = () => kit.retry(() => void markUnreadIn(kit, scope, messageId))
  try {
    if ("conversation" in scope) {
      // Its own chunk: when it doesn't come (offline), the plain words with Try again, never the loader's own.
      const readPosition = await import("@/lib/conversation/readPosition").catch(() => null)
      if (!readPosition) {
        kit.toast({ ...kit.failed, action: again() })
        return
      }
      await readPosition.markUnreadFrom(kit.dispatch, scope.conversation.kind, scope.conversation.id, messageId)
      return
    }
    await kit.threadFollow.setThreadRead(scope.thread, false)
    void kit.threadFollow.refreshFollowedLists()
    kit.toast({ title: "Thread marked unread", description: "It waits in Threads until you open it again." })
  } catch (e) {
    const status = kit.status(e)
    kit.toast({ ...kit.failed, description: kit.said(e, kit.failed.description as string), action: status === 0 || status >= 500 ? again() : undefined })
  }
}

// What an Alt-click leaves to itself: a link (Ctrl+Alt opens it in split
// view), a control, or something being typed in.
const OWN_CLICK = "a, button, input, textarea, select, [contenteditable='true'], [role='menu'], [role='menuitem'], [role='dialog']"

/**
 * Alt-click on a message marks it unread, as in Slack (D-SD3), from where the
 * message is (scope: its composer's conversation or thread). A reply in a
 * thread the reader doesn't follow says how to keep it, rather than doing nothing.
 */
export function unreadOnAltClick(kit: UnreadKit, scope: UnreadScope | null, messageId: string | undefined, e: MouseEvent) {
  if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0 || e.defaultPrevented) return
  if ((e.target as Element | null)?.closest?.(OWN_CLICK)) return
  // A drag that chose words with Alt held is a selection, not a click.
  if (window.getSelection()?.isCollapsed === false) return
  if (!scope || !messageId) return
  if ("thread" in scope && kit.cachedData<{ data: ThreadFollow.ThreadChoice }>(kit.threadFollow.threadFollowKey(scope.thread))?.data?.following !== true) {
    kit.toast({ title: "Follow the thread to mark it unread", description: "Threads you follow wait in Threads until you read them." })
    return
  }
  void markUnreadIn(kit, scope, messageId)
}
