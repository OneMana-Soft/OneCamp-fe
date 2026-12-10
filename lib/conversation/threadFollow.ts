import axiosInstance, { OWN_ERRORS } from "@/lib/axiosInstance"
import { isThreadsKey, CHAT_THREADS_PATH } from "@/lib/conversation/threadsKey"
import { appMutate, patchCached } from "@/lib/swrMutate"

// Following one thread and reading it (chat P2): apart from the Threads tab's
// own code (lib/conversation/threads), for a message's menu and a thread's header.

/** Someone's standing in one thread: auto follows while they take part, on whatever their part, off never. */
export interface ThreadChoice {
  root: string
  following: boolean
  follow: "auto" | "on" | "off"
}

/** The key one thread's standing is cached under. Pure. */
export function threadFollowKey(root: string): string {
  return root ? `${CHAT_THREADS_PATH}/${encodeURIComponent(root)}/follow` : ""
}

/** Follows the thread rooted at root whatever the reader's part (on), or never (off), and answers their standing. */
export async function setFollowing(root: string, on: boolean): Promise<ThreadChoice> {
  const res = await axiosInstance.put<{ data: ThreadChoice }>(threadFollowKey(root), { follow: on ? "on" : "off" }, OWN_ERRORS)
  return res.data.data
}

// The threads marked unread on this page (Mark thread unread), until they are read again. A reading pane that
// shows one (the Inbox's, at 1280) leaves it unread: the Threads tab reads a thread its pane shows once it has
// had replies (components/activity/threadsList), and so read a thread marked unread there straight back, as
// the list came back unread (slack-11, ROWMEASURE-WZ40P: the mark never reached a fresh page at 1280).
const markedUnread = new Set<string>()

/** Whether the thread rooted at root was marked unread on this page and not read since. */
export const markedUnreadHere = (root: string): boolean => markedUnread.has(root)

/** Marks the thread rooted at root read to now, or its latest reply unread. */
export async function setThreadRead(root: string, read: boolean): Promise<void> {
  // Held from before the write (the list says unread at once); let go if it fails, unless an earlier mark holds it.
  const held = markedUnread.has(root)
  if (!read) markedUnread.add(root)
  try {
    await axiosInstance.put(`${CHAT_THREADS_PATH}/${encodeURIComponent(root)}/read`, { read }, OWN_ERRORS)
  } catch (error) {
    if (!read && !held) markedUnread.delete(root)
    throw error
  }
  if (read) markedUnread.delete(root)
}

/** Reads the Threads tab and its count again (every threads read but a thread's own standing). */
export function refreshFollowedLists(): Promise<unknown> {
  return appMutate((key: unknown) => isThreadsKey(key) && !String(key).endsWith("/follow"))
}

/**
 * You follow a thread once you've replied in it (business/ChatThread): its
 * cached standing says so at once, unless you turned the thread off by hand,
 * which still wins.
 */
export function followsOnReply(root: string): void {
  patchCached<{ data?: ThreadChoice }>(threadFollowKey(root), (env) =>
    env?.data && !env.data.following && env.data.follow !== "off" ? { ...env, data: { ...env.data, following: true } } : env,
  )
}
