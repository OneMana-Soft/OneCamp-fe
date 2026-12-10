import type { SavedTaskView } from "@/lib/tasks/views"

/**
 * Who loses a view when it is deleted, for its confirm on the phone and the
 * computer (components/task/savedTaskViews, viewActions; UX review A20).
 * A file of its own, apart from lib/tasks/views: that module is in six chunks,
 * and only the two that delete a view need these words.
 */
export function viewDeleteNote(v: Pick<SavedTaskView, "visibility" | "is_default">): string {
  const who =
    v.visibility === "workspace"
      ? "Everyone in the workspace loses it."
      : v.visibility === "project"
        ? `Everyone in the project loses it${v.is_default ? ", and the project's list stops opening on it" : ""}.`
        : "It's yours alone, so no one else loses it."
  return `${who} The tasks it shows stay as they are.`
}
