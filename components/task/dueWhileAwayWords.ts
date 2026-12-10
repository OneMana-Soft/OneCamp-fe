import { displayNameOf, firstNameOf } from "@/lib/personName"

/** "Due while Maya is away" for the server's due_while_away (members only); "" else. Words only, for the Timeline's lazy bar. */
export function dueWhileAwayWords(t: { due_while_away?: boolean; task_assignee?: Parameters<typeof displayNameOf>[0] }): string {
  const first = firstNameOf(displayNameOf(t.task_assignee))
  return t.due_while_away ? `Due while ${first ? `${first} is` : "they're"} away` : ""
}
