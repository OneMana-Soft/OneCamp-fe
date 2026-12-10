"use client"

// Where a customer request comes from (linear-25), as the entry points know it:
// small and import-free, so a message's menu (on every conversation's first
// load) carries only this and opens the dialog (components/customers/
// AddRequestDialog) through the UI manager. The entry points hand the dialog
// what they know (a message's ids, a mail's thread) and the dialog makes the
// request's source of it (messageSource and mailSource, lib/customers/
// requests), so that rule rides in the dialog's chunk, not on a first load.

import { createContext } from "react"

/** The task whose comments are drawn inside it (the task panel), so a comment's request starts on it. */
export const RequestTask = createContext<{ uuid: string; name: string } | null>(null)
