"use client"
import { Popover, PopoverTrigger } from "@/components/ui/popover"
import {StandardReaction, SyncCustomReaction} from "@/types/reaction";
import { Suspense, useRef, useState } from "react";
import { lazyPiece } from "@/lib/lazy/lazyPiece";
import axiosInstance from "@/lib/axiosInstance";
import { useLatch } from "@/hooks/useLatch";

export interface ReactionPickerPopoverProps {
    showCustomReactions : boolean
    onReactionSelect: (reaction: StandardReaction | SyncCustomReaction) => void
    setPopupState?: (state: boolean) => void
    children: React.ReactNode
}

// The picker loads on first use, asked for as a pointer or the focus reaches its trigger (reactionPickerPanel).
const loadPanel = () => import("@/components/popover/reactionPickerPanel")
const Panel = lazyPiece(loadPanel)
const ahead = () => void loadPanel()

export function ReactionPickerPopover({showCustomReactions, onReactionSelect, setPopupState, children}:ReactionPickerPopoverProps) {

    const triggerRef = useRef<HTMLButtonElement>(null)
    const [popOpened, setPopOpened] = useState(false)
    // Once opened, kept: it plays its closing motion.
    const used = useLatch(popOpened)

    const stateChange = (b: boolean) => {

        setPopOpened(b)

        if(setPopupState) setPopupState(b)
    }

    const handleReactionSelect = (reaction: StandardReaction | SyncCustomReaction) => {
        onReactionSelect(reaction)
        stateChange(false)
    }


    return (
        <Popover open={popOpened} onOpenChange={stateChange} >
            <PopoverTrigger ref={triggerRef} asChild onPointerEnter={ahead} onFocus={ahead}>
                {children}
            </PopoverTrigger>
            {used ? (
                <Suspense fallback={null}>
                    <Panel trigger={triggerRef} open={popOpened} showCustomReactions={showCustomReactions} customFrom={axiosInstance.get} onReactionSelect={handleReactionSelect} />
                </Suspense>
            ) : null}
        </Popover>
    )
}
