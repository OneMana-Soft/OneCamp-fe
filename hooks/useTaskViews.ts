"use client"

import { useCallback } from "react"
import { useFetch } from "@/hooks/useFetch"
import { usePost } from "@/hooks/usePost"
import { ProjectsGet, ProjectsPost } from "@/services/endpoints/projects"
import type { SavedTaskView, SearchViewState, TaskViewState, ViewVisibility } from "@/lib/tasks/views"

/** A list's views as the server answers them: those the reader may read, and what they may do in the list. */
export interface ViewsAnswer {
  data: SavedTaskView[]
  /** Which visibilities the reader may save a view with here. */
  save?: Partial<Record<ViewVisibility, boolean>>
  /** Whether the reader chooses the list's default view (a project's admins). */
  make_default?: boolean
}

/** What a change to a view changes; left out, kept. */
export interface ViewChange {
  name?: string
  state?: TaskViewState | SearchViewState
  visibility?: ViewVisibility
}

/**
 * A list's saved views the person may read (theirs, their project's, the
 * workspace's), and saving, changing, deleting one or choosing the list's
 * default. The server decides who may do each (business/TaskView); a refusal
 * is said in its words.
 */
export function useTaskViews(scope: string, enabled = true) {
  // The same address as the list's opening read (hooks/useListViews), so the two share one cache.
  const url = enabled ? `${ProjectsGet.GetTaskViews}?scope=${encodeURIComponent(scope)}` : ""
  const { data, isLoading, isError, mutate } = useFetch<ViewsAnswer>(url)
  const { makeRequest, isSubmitting } = usePost()
  const send = useCallback(
    async <T,>(apiEndpoint: string, payload: object) => {
      const res = await makeRequest<object, T>({ apiEndpoint, payload, showErrorToast: true })
      if (res !== undefined) await mutate()
      return res
    },
    [makeRequest, mutate],
  )
  const save = useCallback(
    (name: string, state: TaskViewState | SearchViewState, visibility: ViewVisibility = "personal") => send<SavedTaskView>(ProjectsPost.SaveTaskView, { scope, name, state, visibility }),
    [send, scope],
  )
  // Changing a view and naming the default are built here off the views' own
  // address (/task/views/update, /task/views/default), not listed in the
  // endpoints module: that module is copied into thirty chunks.
  const update = useCallback((id: string, change: ViewChange) => send<SavedTaskView>(`${ProjectsPost.SaveTaskView}/update`, { id, ...change }), [send])
  const remove = useCallback((id: string) => send<unknown>(ProjectsPost.DeleteTaskView, { id }), [send])
  const setDefault = useCallback((id: string | null) => send<unknown>(`${ProjectsPost.SaveTaskView}/default`, { scope, id: id ?? "" }), [send, scope])
  return {
    views: data?.data ?? [],
    canSave: data?.save ?? { personal: true },
    canDefault: !!data?.make_default,
    isLoading,
    /** The views' read failed with nothing read before: say so (Try again is refresh), never "no saved views". */
    isError: !!isError && !data,
    refresh: mutate,
    save,
    update,
    remove,
    setDefault,
    busy: isSubmitting,
  }
}
