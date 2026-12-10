"use client"

import { useCallback } from "react"
import axiosInstance from "@/lib/axiosInstance"
import { useFetch } from "@/hooks/useFetch"
import { TableRulesRoutes } from "@/services/endpoints/tables.rules"
import { savedIn } from "@/lib/rules/draft"
import type { Rule, RuleDraft } from "@/lib/rules/types"
import { browserTZ } from "@/lib/utils/timeZone"

/**
 * A table's rules (#83, rules83; the server's business/Workflow tableRules.go)
 * and the actions that keep them, beside a project's (useProjectRules). The
 * list is a bare list: whether the reader keeps them is the table's own
 * can_manage, and the cap is the server's (50). Their runs are read through
 * useRuleRuns on its url, the one runs hook. Nothing loads without a table
 * (a closed dialog asks for none).
 */
export function useTableRules(tableId: string | undefined) {
  const key = tableId ? `${TableRulesRoutes.TableRules}/${tableId}/rules` : ""
  const { data, isError: error, isLoading, mutate } = useFetch<{ data: Rule[] | null }>(key, undefined, { revalidateOnFocus: false })

  const save = useCallback(
    async (draft: RuleDraft, id?: string): Promise<Rule> => {
      const res = await axiosInstance.post<{ data: Rule }>(id ? `${key}/${id}` : key, savedIn(draft, browserTZ()))
      await mutate()
      return res.data.data
    },
    [key, mutate],
  )
  const setActive = useCallback(
    async (id: string, isActive: boolean) => {
      // Shown at once; put back if the server says no.
      await mutate(
        async (cur) => {
          await axiosInstance.post(`${key}/${id}/active`, { is_active: isActive })
          return cur
        },
        {
          optimisticData: (cur) => ({ data: (cur?.data ?? []).map((r) => (r.id === id ? { ...r, is_active: isActive, paused_reason: isActive ? null : r.paused_reason } : r)) }),
          rollbackOnError: true,
          revalidate: true,
        },
      )
    },
    [key, mutate],
  )
  const remove = useCallback(
    async (id: string) => {
      await axiosInstance.post(`${key}/${id}/delete`)
      await mutate()
    },
    [key, mutate],
  )

  // Where the rules are: their runs are under it (useRuleRuns).
  return { rules: data ? (data.data ?? []) : undefined, error, isLoading, save, setActive, remove, refresh: mutate, url: key || undefined }
}
