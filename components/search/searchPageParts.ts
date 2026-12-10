/**
 * The search page's lazy parts, as ONE chunk (app/app/search/page.tsx): the
 * filter row's chips, Save and Saved, Filter with AI, the blank page's saved
 * searches, the order's menu and the empty states' art. None is in the first paint, and
 * the page asks for this chunk at its first render. One chunk group, not
 * one per part: Turbopack copies a module into every group that takes it,
 * so parts sharing one group share the menus, inputs and popovers they draw.
 */
export { AIFilter } from "@/components/search/aiFilter"
export { QueryFilters } from "@/components/search/queryFilters"
export { SavedSearchList, SavedSearchTools } from "@/components/search/savedSearches"
export { SortMenu } from "@/components/search/sortMenu"
export { SpotSearchV3 } from "@/components/ui/graphics/hubSpots"
