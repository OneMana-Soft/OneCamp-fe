"use client"

import { useCallback } from "react"
import axiosInstance from "@/lib/axiosInstance"
import { useFetch } from "@/hooks/useFetch"
import type { RuleRun } from "@/lib/rules/types"
import { listOnceRead } from "@/lib/utils/listOf"

/** The runs list's key: a place's (a project's or a table's rules, by their address), or one rule's. */
export const runsKey = (rulesUrl: string, ruleId?: string) =>
  `${rulesUrl}/runs${ruleId ? `?rule=${encodeURIComponent(ruleId)}` : ""}`

/**
 * A place's runs (or one rule's), newest first, and Undo, from its rules'
 * address (the url useProjectRules or useTableRules gives): a project's or a
 * table's, one hook for both. Only a project's runs are undone. A file of its
 * own, free of the projects' endpoints, so a table's automations reach none
 * of them; useProjectRules hands it on as its own.
 */
export function useRuleRuns(rulesUrl: string | undefined, ruleId?: string) {
  const key = rulesUrl ? runsKey(rulesUrl, ruleId) : ""
  const { data, isError: error, isLoading, mutate } = useFetch<{ data: RuleRun[] | null }>(key, undefined, { revalidateOnFocus: false })
  const undo = useCallback(
    async (runId: string): Promise<RuleRun> => {
      const res = await axiosInstance.post<{ data: RuleRun }>(`${rulesUrl}/runs/${runId}/undo`)
      await mutate()
      return res.data.data
    },
    [rulesUrl, mutate],
  )
  return { runs: listOnceRead<{ data: RuleRun[] | null }, RuleRun>(data, (a) => a.data), error, isLoading, undo, refresh: mutate }
}
