/**
 * The Work Commands' words for a surface that shows them once `when` (a menu
 * open): undefined till their chunk lands (lib/work/workCode loadWorkWords).
 * Its own module, so a list's first screen, which only fetches the words for
 * the surfaces it opens, carries no hook for them (linear-27).
 */

import { useEffect, useState } from "react"

import { loadWorkWords, workWordsNow } from "@/lib/work/workCode"

export function useWorkWords(when = true): ReturnType<typeof workWordsNow> {
  const [landed, setLanded] = useState(workWordsNow)
  useEffect(() => {
    if (!when || landed) return
    let live = true
    loadWorkWords().then(
      (m) => live && setLanded(m),
      () => {},
    )
    return () => {
      live = false
    }
  }, [when, landed])
  return landed ?? (when ? workWordsNow() : undefined)
}
