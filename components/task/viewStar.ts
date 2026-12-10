// A saved view's star in the sidebar (linear-30): a view starred is a Places
// star of kind "task_view" (business/Places), shown in the sidebar's Starred
// and opening the view's list. This module is the star's one way in for a
// task list: the list's toolbar (components/task/WorkToolbar) loads it lazily
// when a star is asked for, so Display's chunk (components/task/viewActions)
// carries neither lib/places/starring nor the places API, and
// lib/places/starring keeps no lazy load of its own beside the board's and the
// docs' static imports (lib/lazy/lazyStaticGuard.test.ts).
//
// Permission model: a star is the person's own (their Places); a person stars a
// view they may read, and the server names only the live views they may read
// now (business/TaskView/places.go), so a star on a view deleted, made
// personal again or of a project they left drops out of the sidebar.

import type { Dispatch } from "@reduxjs/toolkit"
import { star, starOf, unstar } from "@/lib/places/starring"
import type { Place } from "@/types/docGraph"

/** The view being starred: its id, its name and its page (components/task/viewActions viewHref). */
export interface StarredView {
  id: string
  name: string
  href: string
}

/** Stars the view into the sidebar, or takes it out when `was` is its star; false when the server refused (`failure` names it in a toast). */
export function toggleViewStar(dispatch: Dispatch, view: StarredView, was: Place | undefined, failure: string): Promise<boolean> {
  return was ? unstar(dispatch, view.id, was, failure) : star(dispatch, starOf("task_view", view.id, view.name, view.href), failure)
}
