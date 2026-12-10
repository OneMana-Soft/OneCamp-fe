/** A count and its noun, as a person counts them: "1 idea", "3 ideas" (`many` for a noun whose plural isn't an s). */
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
