"use client"

import type React from "react"
import { useCallback, useEffect, useRef, useState } from "react"
import { Textarea } from "@/components/ui/textarea"
import { isComposingKey } from "@/lib/keys/ime"
import { cn } from "@/lib/utils/helpers/cn"

// A name edited in place (a task's title, a subtask's): one line that wraps
// as it grows. Every change goes up as it is made, and the caller decides when
// to save (hooks/useAutosave, hooks/useSaveOnEdit): this field used to
// throttle on the leading edge, so the first keystroke went to the server, and
// to every teammate's screen, half typed.
//
// Enter ends the edit and never puts a line break in a name: the title had no
// Enter handler, so a name saved with a newline in it, and lists, one line
// tall, hid the rest. A pasted break becomes a space.
//
// Escape undoes the edit (UXA2-2, MAIN's ruling): the name as last saved comes
// back (restore, which also drops what waits to be saved), the edit ends, and
// nothing is saved on the way out. It kept what was typed, and saved it. The
// press is the field's only while there is an edit to undo, one being typed or
// one the server refused (the field isn't the name it was given):
// data-escape-own, lib/keys/escape. Otherwise Escape leaves the field and then
// closes the panel, as before.

interface ResizableTextInputProps {
    content: string
    className?: string
    placeholder?: string
    /** The field's name for a screen reader, when it has no placeholder. */
    "aria-label"?: string
    /** Each change, as the person makes it. */
    textUpdate: (content: string) => void
    /** Enter, with the text trimmed. */
    textUpdateOnEnter?: (content: string) => Promise<void> | void
    /** The edit ends (Enter, or the field losing focus): save what waits. */
    onCommit?: (content: string) => void
    /** Escape: drop what waits to be saved, and give the name as last saved, to put back. */
    restore: () => string
    disabled?: boolean
}

/** A name holds one line: line breaks, typed or pasted, are spaces. */
const oneLine = (s: string) => s.replace(/\r\n|\r|\n/g, " ")

export default function ResizeableTextInput({
                                                content,
                                                textUpdate,
                                                className,
                                                disabled = false,
                                                placeholder,
                                                "aria-label": label,
                                                textUpdateOnEnter,
                                                onCommit,
                                                restore,
                                            }: ResizableTextInputProps) {
    const [localText, setLocalText] = useState(content)
    const editing = useRef(false)
    // Changed since the edit began: Escape has something to undo.
    const [changed, setChanged] = useState(false)
    const undoable = changed || localText !== content
    const undone = useRef(false)

    // The name as saved comes in, unless the person is changing it: their own
    // text, a save behind, would otherwise come back over what they typed
    // since. Their edit ends on Enter or blur.
    useEffect(() => {
        if (!editing.current) setLocalText(content)
    }, [content])

    const handleTextChange = useCallback(
        (e: React.ChangeEvent<HTMLTextAreaElement>) => {
            // A phone's return key can arrive as an input, never a keydown Enter.
            const type = (e.nativeEvent as InputEvent).inputType
            if (type === "insertLineBreak" || type === "insertParagraph") {
                e.currentTarget.blur()
                return
            }
            const newValue = oneLine(e.target.value)
            editing.current = true
            undone.current = false
            setChanged(true)
            setLocalText(newValue)
            textUpdate(newValue)
        },
        [textUpdate],
    )

    const handleKeyDown = useCallback(
        (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
            // An input method's Enter picks its word, and its Escape drops one.
            if (isComposingKey(e.nativeEvent)) return
            if (e.key === "Escape") {
                if (!undoable) return
                // Used here, as the new subtask's field and InlineEdit use theirs: the panel stays open.
                e.preventDefault()
                e.stopPropagation()
                editing.current = false
                undone.current = true
                setChanged(false)
                setLocalText(restore())
                e.currentTarget.blur()
                return
            }
            if (e.key !== "Enter") return
            e.preventDefault()
            if (textUpdateOnEnter) void textUpdateOnEnter(localText.trim())
            e.currentTarget.blur()
        },
        [textUpdateOnEnter, localText, undoable, restore],
    )

    const handleBlur = useCallback(() => {
        editing.current = false
        setChanged(false)
        // An undone edit has nothing to save.
        if (undone.current) undone.current = false
        else onCommit?.(localText)
    }, [onCommit, localText])

    const classes = cn("border-0 shadow-none overflow-hidden resize-none !py-0 !min-h-[1.5rem] !px-0", className)

    // Prefer placeholder as accessible name; fall back to a generic label if empty
    const ariaLabel = label ?? (placeholder ? undefined : "Editable text input")

    return (
        <Textarea
            value={localText}
            onChange={handleTextChange}
            onKeyDown={handleKeyDown}
            onBlur={handleBlur}
            data-escape-own={undoable ? "" : undefined}
            placeholder={placeholder}
            aria-label={ariaLabel}
            rows={1}
            className={classes}
            spellCheck={false}
            style={{
                minHeight: "1.5rem",
                paddingTop: "0",
                paddingBottom: "0",
                paddingLeft: "0",
                paddingRight: "0",
            }}
            disabled={disabled}
        />
    )
}
