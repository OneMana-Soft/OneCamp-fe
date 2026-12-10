// The doors work arrives in triage by, in words (business/Triage Sources, triage.go:70). Only lazy
// chunks read these (the queue, the rules dialog and its sentences); lib/work/triage is in the project
// and task pages' first loads (triageShown), so the words live here and cost those pages nothing
// (app/triageLazy.test).

// Every door, as the server's one list has them (domain/Triage Doors), each in a word and in a phrase.
const SOURCES: Record<string, [word: string, phrase: string]> = {
  form: ["Form", "a form"],
  api: ["API", "the API"],
  agent: ["Agent", "an agent"],
  github: ["GitHub", "GitHub"],
  chat: ["Chat", "a message"],
  import: ["Import", "an import"],
  mail: ["Mail", "email"],
}

/** Where a request came from, in a word. */
export const sourceWord = (source: string) => SOURCES[source]?.[0] ?? "Elsewhere"

/** Every door work comes in by, each with the phrase a sentence says it in ("from a message"): an SLA rule names them. */
export const DOOR_PHRASES: Record<string, string> = Object.fromEntries(Object.entries(SOURCES).map(([door, [, phrase]]) => [door, phrase]))

