import type { useToast } from "@/hooks/use-toast"

// What a task sent to its project's triage from a message says once the server has it: the chat door's
// "Send to triage" (components/task/taskCreateForm). The form fetches these words with its request, so no first
// load carries them; /app/create/task never has a message. A type is all this imports: the chunk brings nothing
// the form's own code loads.

/** Waiting in the project's triage, or, its triage full, made on the board at once. */
export function saySent(toast: ReturnType<typeof useToast>["toast"], waits: boolean, project = "the project") {
  toast(
    waits
      ? { title: "Sent to triage", description: `It waits in ${project}'s triage until someone takes it up.` }
      : { title: "Made a task", description: `${project}'s triage is full, so it went straight on the board.` },
  )
}
