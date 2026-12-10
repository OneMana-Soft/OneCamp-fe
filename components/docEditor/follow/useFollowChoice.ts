"use client"

import * as React from "react"
import { useFetch } from "@/hooks/useFetch"
import { useToast } from "@/hooks/use-toast"
import { followUrl, setFollow, type FollowMode, type FollowState } from "@/services/followService"
import { saysWriteFailure } from "@/lib/http/writeSaid"

/**
 * How much the reader hears about one thing (a doc by default, or another
 * kind such as a table's row), and choosing it: one copy for the doc's More
 * menu and phone sheet and a row's follow toggle. state is undefined until it has
 * loaded, and stays so after an error (nothing to choose reads better than a
 * wrong choice).
 */
export function useFollowChoice(id: string, kind = "doc") {
    const { data, isError } = useFetch<{ msg: string; data: FollowState }>(followUrl(id, kind))
    const { toast } = useToast()
    const [saving, setSaving] = React.useState(false)
    const state = isError ? undefined : data?.data

    const choose = async (value: string) => {
        if (!state) return
        const mode = value as FollowMode
        if (mode === state.mode || saving) return
        setSaving(true)
        try {
            // Choosing the default again forgets the choice.
            await setFollow(id, mode === state.default ? null : mode, kind)
        } catch (error) {
            saysWriteFailure(error)
            toast({ title: "Couldn't change your notifications", description: "Try again in a moment.", variant: "destructive" })
        } finally {
            setSaving(false)
        }
    }

    return { state, saving, choose }
}
