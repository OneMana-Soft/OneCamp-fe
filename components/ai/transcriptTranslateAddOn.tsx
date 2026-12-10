"use client"

import { useEffect, useRef, useState } from "react"
import { useAIAvailable } from "@/hooks/useClientConfig"
import { NO_TRANSCRIPT_ADD_ON, provideAddOns, type Poller, type TranscriptRead } from "@/lib/addOns/core"
import { apiErrorStatus, refusalReason } from "@/lib/utils/apiError"
import { cn } from "@/lib/utils/helpers/cn"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { AiMark } from "@/components/ui/graphics/AiMark"
import { FINGER, PanelFailure } from "@/components/dialog/transcriptTools"
import { Languages } from "@/lib/icons"
import { LanguageRadios } from "./languageRadios"

/*
 * A recording's transcript in another language (zoom-05 C2b, meet-06): the AI
 * edition's Translate beside Export (lib/addOns/transcript is its one line).
 * A member with AI on (useAIAvailable, as Translate on a message) picks a
 * language and the panel's own read asks for it (?lang=, C1); the server is
 * the judge of who may. The languages, the words and the re-reads while lines
 * wait come with the menu's first opening (./transcriptTranslator, lazy). A
 * read the server refuses in a language says its words, and the panel goes
 * back to the words as said.
 */

type Lazy = typeof import("./transcriptTranslator")

/** A refusal a retry can't fix: the member or edition can't have it (400), or the read itself (401, 403, 404, 410). */
const refusedFor = (status: number) => status >= 400 && status < 500 && status !== 408 && status !== 429

function TranscriptTranslate({ lang, pick, read, lazy, load }: { lang: string | null; pick: (lang: string | null) => void; read: TranscriptRead; lazy: Lazy | null; load: () => void }) {
    const [menu, setMenu] = useState(false)
    // The re-reads stopped on a failed read: one note, and Try again.
    const [stalled, setStalled] = useState(false)
    // A refusal's words, kept once the panel is back on the words as said.
    const [refused, setRefused] = useState("")
    const rereader = useRef<Poller | null>(null)
    const latest = useRef(read)
    useEffect(() => {
        latest.current = read
    })

    // One rereader a language: stopped on another, or as the panel closes.
    useEffect(() => {
        if (!lazy || !lang) return
        const re = lazy.createPoller(
            () => latest.current.reread().then((translation) => translation?.pending),
            () => setStalled(true),
        )
        rereader.current = re
        return () => {
            re.stop()
            rereader.current = null
        }
    }, [lazy, lang])

    const translation = lang ? read.translation : undefined
    const pending = translation?.pending
    useEffect(() => {
        if (pending !== undefined) rereader.current?.heard(pending)
    }, [pending, lazy, lang])

    const error = lang ? read.error : undefined
    const status = error ? apiErrorStatus(error) : 0
    useEffect(() => {
        if (!refusedFor(status)) return
        setRefused(refusalReason(error) ?? "Translation isn't available.")
        pick(null)
    }, [status, error, pick])

    const choose = (next: string | null) => {
        setRefused("")
        setStalled(false)
        setMenu(false)
        pick(next)
    }
    // Busy, a fault, offline: the language stays, one note, and Try again reads again.
    const failed = !!lang && (stalled || (!!error && !refusedFor(status)))

    return (
        <>
            <DropdownMenu
                open={menu}
                onOpenChange={(next) => {
                    setMenu(next)
                    if (next) load()
                }}
            >
                <DropdownMenuTrigger asChild>
                    <Button type="button" variant="ghost" size="sm" className={cn("h-7 gap-1.5 px-2 text-ui-sm font-normal", FINGER)}>
                        <Languages className="size-4" aria-hidden />
                        Translate
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" aria-label="Translate the transcript">
                    {lazy ? (
                        <LanguageRadios value={lang} languages={lazy.TRANSCRIPT_LANGUAGES} onPick={choose} />
                    ) : (
                        <p role="status" className="flex items-center gap-2 px-2 py-1.5 text-ui-sm text-muted-foreground">
                            <AiMark size={16} breathing />
                            Loading languages…
                        </p>
                    )}
                </DropdownMenuContent>
            </DropdownMenu>
            {refused && !lang ? (
                <PanelFailure words={refused} />
            ) : failed ? (
                <PanelFailure
                    words="Couldn't translate the transcript."
                    onRetry={() => {
                        setStalled(false)
                        rereader.current?.again()
                    }}
                />
            ) : lang ? (
                <p role="status" className="order-last flex basis-full items-center gap-1.5 text-ui-sm font-normal text-muted-foreground">
                    {!translation || translation.pending > 0 ? <AiMark size={16} breathing /> : null}
                    {translation && lazy ? lazy.translationWords(translation) : "Translating…"}
                </p>
            ) : null}
        </>
    )
}

function useTranscriptTranslate(open: boolean) {
    const available = useAIAvailable()
    const [lang, setLang] = useState<string | null>(null)
    // The languages, the words and the poller, loaded with the menu's first opening; Export in a language asks on it too (exportIn).
    const [lazy, setLazy] = useState<Lazy | null>(null)
    // A closed panel forgets the language: the next one opens on the words as said.
    useEffect(() => {
        if (!open) setLang(null)
    }, [open])
    if (!available) return NO_TRANSCRIPT_ADD_ON
    const load = () => {
        if (!lazy) void import("./transcriptTranslator").then((loaded) => setLazy(loaded))
    }
    return {
        lang,
        exportIn: lazy?.exportIn,
        control: (read: TranscriptRead) => <TranscriptTranslate lang={lang} pick={setLang} read={read} lazy={lazy} load={load} />,
    }
}

provideAddOns({ useTranscript: useTranscriptTranslate })
