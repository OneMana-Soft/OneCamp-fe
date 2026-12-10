"use client"
import { useMemo } from "react"
import { useConfirm } from "@/hooks/useConfirm"
import type { ProjectCalls } from "@/hooks/useProjectPolicy"
import axiosInstance, { OWN_ERRORS } from "@/lib/axiosInstance"
import { appMutate, cachedData } from "@/lib/swrMutate"
import { seedKey } from "@/lib/swrSeed"
import { projectPoliciesKey } from "@/services/workAccessService"

// Seeds an answer (lib/swrSeed), never a failure or an empty one.
async function read<T>(path: string): Promise<T> {
  const held = cachedData<T>(path)
  if (held !== undefined) return held
  const got = (await axiosInstance.get<T>(path, OWN_ERRORS)).data
  if (got != null) seedKey(appMutate, path, got)
  return got
}

/**
 * What a project's page hands its lazy views and dialogs (hooks/useProjectPolicy's ProjectCalls), so their
 * chunks import none of the shared core (app/slaLazy.test, app/triageLazy.test): the project's tools hand it
 * to the SLA, access and triage settings, the Triage tab to its queue.
 */
export function useProjectCalls(projectId: string): ProjectCalls {
  const confirm = useConfirm()
  return useMemo<ProjectCalls>(() => ({ http: axiosInstance, quiet: OWN_ERRORS, mutate: appMutate, read, policies: projectPoliciesKey(projectId), confirm }), [projectId, confirm])
}
