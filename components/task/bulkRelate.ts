/**
 * The selection's relations and copies (components/task/BulkTaskBar's palette
 * actions and keys: M then B or X, the copies of links and branch names), a
 * chunk of their own, fetched as one runs. The bar comes in a chunk for each
 * kind of list; these once, for all of them, rather than the dependencies'
 * code and the clipboard's again in each of the bar's chunks.
 */

export { relateTasks } from "@/hooks/useTaskDependencies"
export { copyToClipboard } from "@/hooks/useCopyToClipboard"
