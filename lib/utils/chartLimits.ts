// A chart's limits that code outside the chart's own chunk reads too. chartSpec and SvgChart come as one chunk (V-1320),
// loaded when a chart is first drawn; a table's chart asks the server for as many dots as a scatter draws before that, so
// the number lives here, a leaf, and the chart's code stays in its one chunk.

/** The most points a scatter draws: the most rows one window of a table's query answers. */
export const MAX_DOTS = 500;
