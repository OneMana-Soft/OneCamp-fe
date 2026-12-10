// A leaf on purpose: the grid's comment marks and the record draw this label
// on the table's first load, and rowThreads (the record's threads) is not.

/** "2 comments": what a count of comments says (a row's or a cell's mark, the table's list). Pure. */
export const commentsLabel = (n: number) => `${n} ${n === 1 ? "comment" : "comments"}`
