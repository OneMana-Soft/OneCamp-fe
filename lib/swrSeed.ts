// Keys another read just filled (the task panel's ?include=, a project call's
// read), put with the caller's mutate: a hook that mounts on one within 10 s
// shows it without asking again.
const seeded = new Map<string, number>()

export function seedKey(mutate: (key: string, data: unknown, opts: { revalidate: false }) => unknown, key: string, data: unknown): void {
  seeded.set(key, Date.now())
  void mutate(key, data, { revalidate: false })
}

export const freshlySeeded = (key: string) => Date.now() - (seeded.get(key) ?? 0) < 10_000
