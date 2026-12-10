"use client"

import { useEffect } from "react"
import { useSearchParams } from "next/navigation"
import { useFetch } from "@/hooks/useFetch"
import { useStableCallback } from "@/hooks/useStableCallback"
import type { ViewsAnswer } from "@/hooks/useTaskViews"
import { lazyChunk } from "@/lib/loadChunk"
import type { ListViews } from "@/lib/tasks/viewOpening"
import type { SavedTaskView } from "@/lib/tasks/views"
import { ProjectsGet } from "@/services/endpoints/projects"

// lib/tasks/viewOpening (which view a list opens on, and applying one):
// fetched only when the list opens on a view or one is chosen.
const opening = lazyChunk(() => import("@/lib/tasks/viewOpening"))
const quiet = () => undefined

/**
 * A task list's saved views (linear-30), for a project's list and My Tasks
 * alike: the list opens on the view its address names, else the person's own
 * last one there, else the project's default (lib/tasks/viewOpening), and a
 * view chosen in Display is applied through the function this returns. The
 * views are read only when the list opens on one: its address names one, the
 * person opened one there before (`last`, the list's display keeps it), or the
 * list's own read named the project's default (`defaultView`). A plain open
 * never reads them, nor fetches viewOpening. The read is Display's
 * (hooks/useTaskViews): one cache.
 */
export function useListViews<T>(list: ListViews<T>) {
  const asked = useSearchParams().get("view")
  // The same address as Display's hooks/useTaskViews, so the two share one cache.
  const { data } = useFetch<ViewsAnswer>(asked || list.last || list.defaultView ? `${ProjectsGet.GetTaskViews}?scope=${encodeURIComponent(list.scope)}` : "")
  // Called with a view: applies it; with none: opens the list on its view once the views are read (once per list and address).
  const views = useStableCallback((chosen?: SavedTaskView) => void opening.use(quiet).then((m) => m?.listViews({ ...list, asked }, data?.data, chosen)))
  useEffect(() => {
    if (data) views()
  }, [data, asked, views])
  return views
}
