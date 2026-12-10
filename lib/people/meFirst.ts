import { displayNameOf, type PersonNameFields } from "@/lib/personName"

/**
 * The one order for a list of people the reader may be among: the reader
 * first, then the rest by name, whatever its case or accents. New task's
 * people (shown as Me there) and a doc's thread authors read it. Pure: a new
 * array, the one given left as it was.
 */
export function meFirst<P extends PersonNameFields & { user_uuid: string }>(people: readonly P[], selfUUID?: string): P[] {
  return [...people].sort((a, b) =>
    a.user_uuid === selfUUID ? -1 : b.user_uuid === selfUUID ? 1 : displayNameOf(a).localeCompare(displayNameOf(b), undefined, { sensitivity: "base" }),
  )
}
