"use client"

import { useEffect, useRef, useState } from "react"
import { useAIAvailable } from "@/hooks/useClientConfig"
import { translateTexts } from "@/services/aiTranslate"
import { NO_CAPTIONS_ADD_ON, provideAddOns, type CaptionLine } from "@/lib/addOns/core"
import { AI_LANGUAGES } from "@/lib/ai/languages"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { ChevronDown } from "@/lib/icons"
import { LanguageRadios } from "./languageRadios"
import { CAPTIONS_NOTE_WORDS, captionsNoteOf } from "./captionsNote"
import type { CaptionsNote, CaptionsTranslator } from "./captionsTranslator"

/**
 * Translated live captions (meet-06, zoom-05 C2a), the AI edition's captions
 * add-on: "Captions in <language>" in the captions details, the viewer's own
 * choice, kept on this device; Original turns it off. Only for a member with
 * AI on (useAIAvailable, as Translate on a message); a guest gets nothing. The
 * batcher loads once a language is chosen. The details say which model
 * translated ("Translated by <model>", the server's word) and nothing more.
 */
const KEY = "onecamp.captionsLanguage"
const ORIGINAL = "Original"

/** The viewer's kept choice; storage that throws is a choice not kept. */
function keptLanguage(): string | null {
    try {
        const lang = localStorage.getItem(KEY)
        return lang && (AI_LANGUAGES as readonly string[]).includes(lang) ? lang : null
    } catch {
        return null
    }
}
function keepLanguage(lang: string | null) {
    try {
        if (lang) localStorage.setItem(KEY, lang)
        else localStorage.removeItem(KEY)
    } catch {
        // Kept for this call only.
    }
}

type Done = { language: string; model: string; lines: Record<string, string> }

function useCaptionsTranslate(lines: CaptionLine[], guest: boolean) {
    const available = useAIAvailable() && !guest
    const [language, setLanguage] = useState<string | null>(null)
    const [done, setDone] = useState<Done | null>(null)
    const [note, setNote] = useState<CaptionsNote>(null)
    const translator = useRef<CaptionsTranslator | null>(null)
    const shown = useRef(lines)
    shown.current = lines

    useEffect(() => setLanguage(keptLanguage()), [])

    const on = available ? language : null
    useEffect(() => {
        if (!on) return
        let gone = false
        let made: CaptionsTranslator | null = null
        void import("./captionsTranslator").then(({ createCaptionsTranslator }) => {
            if (gone) return
            made = createCaptionsTranslator(on, translateTexts, {
                onTranslated: (got, model) => setDone((d) => ({ language: on, model, lines: { ...(d?.language === on ? d.lines : {}), ...got } })),
                onNote: setNote,
                noteOf: captionsNoteOf,
            })
            translator.current = made
            made.offer(shown.current)
        })
        return () => {
            gone = true
            made?.stop()
            translator.current = null
            setNote(null)
        }
    }, [on])

    useEffect(() => translator.current?.offer(lines), [lines])

    if (!available) return NO_CAPTIONS_ADD_ON
    const translated = on && done?.language === on ? done : null
    const choose = (next: string | null) => {
        keepLanguage(next)
        setLanguage(next)
    }
    return {
        translated: translated?.lines ?? NO_CAPTIONS_ADD_ON.translated,
        control: (
            <div className="mt-3 border-t border-line pt-3" data-captions-translate="">
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <Button type="button" variant="outline" size="sm" className="h-9 w-full justify-between gap-2 font-normal max-md:h-11">
                            <span className="text-ink-3">Captions in</span>
                            <span className="flex min-w-0 items-center gap-1 truncate text-foreground">
                                {language ?? ORIGINAL}
                                <ChevronDown className="size-4 shrink-0" aria-hidden />
                            </span>
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" aria-label="Captions in">
                        <LanguageRadios value={language} languages={AI_LANGUAGES} onPick={choose} />
                    </DropdownMenuContent>
                </DropdownMenu>
                {translated?.model ? <p className="mt-1.5 text-meta text-ink-3">Translated by {translated.model}</p> : null}
                {on && note ? (
                    <p role="status" className="mt-1 text-meta text-ink-2">
                        {CAPTIONS_NOTE_WORDS[note]}
                    </p>
                ) : null}
            </div>
        ),
    }
}

provideAddOns({ useCaptions: useCaptionsTranslate })
