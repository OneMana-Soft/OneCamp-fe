"use client"

import * as React from "react"
import { ThemeProvider as NextThemesProvider, useTheme } from "next-themes"

/** ⌥⇧D (Alt+Shift+D): light or dark, read by place as ⌥ changes a Mac's key. Pure. */
export function isThemeHotkey(e: Pick<KeyboardEvent, "code" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey" | "isComposing" | "defaultPrevented">): boolean {
    return e.altKey && e.shiftKey && !e.metaKey && !e.ctrlKey && !e.isComposing && !e.defaultPrevented && e.code === "KeyD"
}

/** Switches between light and dark from the keyboard, from whichever shows now. */
function ThemeHotkey() {
    const { resolvedTheme, setTheme } = useTheme()
    const current = React.useRef(resolvedTheme)
    current.current = resolvedTheme
    React.useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (!isThemeHotkey(e)) return
            e.preventDefault()
            setTheme(current.current === "dark" ? "light" : "dark")
        }
        document.addEventListener("keydown", onKey)
        return () => document.removeEventListener("keydown", onKey)
    }, [setTheme])
    return null
}

export function ThemeProvider({
                                  children,
                                  ...props
                              }: React.ComponentProps<typeof NextThemesProvider>) {
    return (
        <NextThemesProvider
            attribute="class"
            defaultTheme="system"
            enableSystem
            disableTransitionOnChange
            enableColorScheme
            {...props}
        >
            <ThemeHotkey />
            {children}
        </NextThemesProvider>
    )
}
