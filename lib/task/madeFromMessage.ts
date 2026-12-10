import { escapeHTML, type TaskSource } from "@/lib/task/messageToTask"

// Once a task is made from a message (the task dialog, components/dialog/createTaskDialog): the reply left
// under the message, and the message the task can be sent to its project's triage from. Only the dialog's
// chunk reads this, off every first load; the draft (lib/task/messageToTask) is in the message menus'. Pure,
// so both are tested without a store or a network.

/** The reply posted under the message once its task exists: made a task, or sent to the project's triage. */
export function taskMadeReply(origin: string, taskUUID: string, taskName: string, sentToTriage = false): string {
  const href = `${origin}/app/task/${encodeURIComponent(taskUUID)}`
  return `<p>${sentToTriage ? "Sent this to triage" : "Made this a task"}: <a href="${escapeHTML(href)}">${escapeHTML(taskName)}</a></p>`
}

/** The message a task can be sent to triage from (the chat door): a channel post or a direct or group message; a doc comment has none. */
export function triageMessageOf(source: TaskSource | undefined): { kind: "post" | "chat"; id: string } | undefined {
  if (!source || source.threadID) return undefined
  if (source.postUUID) return { kind: "post", id: source.postUUID }
  if (source.chatMessageID) return { kind: "chat", id: source.chatMessageID }
  return undefined
}
