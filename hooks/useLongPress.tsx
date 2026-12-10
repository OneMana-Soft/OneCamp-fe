"use client";
import type React from "react";
import { useCallback, useEffect, useRef } from "react";
import { pressNow as now, swallowReleaseClick } from "@/lib/ui/releaseClick";

interface LongPressOptions {
    threshold?: number;
    onLongPressStart?: () => void;
    onLongPressEnd?: () => void;
    onLongPressProgress?: (progress: number) => void;
    /**
     * Take touches in the side bands the back gesture keeps (EDGE_PX), for a
     * control drawn there that owns its hold: the 390 phone list's task check
     * sits at x 4..48, and a release the hook let through completed the task.
     */
    takeEdges?: boolean;
}

/** A timer this late means the main thread was busy while the finger moved on. */
const LATE_MS = 50;
/** Phones follow a tap with a mousedown/mouseup for old pages; ignore those. */
const COMPAT_MOUSE_MS = 800;
/** Further than this from where it landed, a touch is a scroll, not a press. */
const MOVE_TOLERANCE_PX = 20;
/** Touches this close to a side are the system's back gesture. */
const EDGE_PX = 30;
/** Whether a touch is further than a wobble from where the press landed. */
const strayed = (from: { x: number; y: number }, t: { clientX: number; clientY: number }) =>
    Math.abs(t.clientX - from.x) > MOVE_TOLERANCE_PX || Math.abs(t.clientY - from.y) > MOVE_TOLERANCE_PX;
/**
 * Calls `callback` when an element is held for `threshold` ms without moving.
 *
 * On a slow phone a tap used to open the long-press menu. The press is a
 * timer started on touchstart and cancelled by touchend or touchmove; when the
 * main thread was busy (a channel rendering, 4x slower than a laptop) the
 * timer and the finger's touchend were both waiting, and the timer ran first.
 * So each press now has a token that any end, move or cancel retires, and a
 * timer that runs late lets whatever the finger did meanwhile be handled
 * first, then checks its token. touchcancel (the system taking the touch)
 * ends a press too, so does any scroll while the finger is down, and the
 * mousedown a phone sends after every tap no longer starts a second one.
 * Releasing a hold that fired sends a click too; that click is swallowed,
 * even when a scroll or a mouseleave ended the press before the finger lifted.
 * A finger is held, too, when it lifts `threshold` or more after it landed by
 * the two touches' own times (their timeStamps are when the finger did it, not
 * when the page got to it) and lifts where it landed: on a busy phone the late
 * timer's check ran after the lift that queued meanwhile, and a 900 ms hold on
 * Send sent (V-1824). The hold then fires at the lift, once, and its click is
 * swallowed. A lift further than a wobble from where it landed is a fling,
 * whose scroll event may come after the lift. lib/ui/pressLift's
 * heldAtRelease (V-1714) is the same rule for a drag's hold.
 */
export function useLongPress<T extends HTMLElement = HTMLDivElement>(
    callback: () => void,
    {
        threshold = 500,
        onLongPressStart,
        onLongPressEnd,
        onLongPressProgress,
        takeEdges = false,
    }: LongPressOptions = {},
) {
    const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const startTimeRef = useRef<number>(0);
    const progressIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
    const targetRef = useRef<T | null>(null);
    // A live finger press: where and when (its touchstart's timeStamp) it landed.
    const touchStartPos = useRef<{ x: number; y: number; at: number } | null>(null);
    // Each press's token: a press fires only if nothing has ended it since.
    const pressRef = useRef(0);
    const lastTouchRef = useRef(-Infinity);
    // Stops listening for a scroll during the current press.
    const unwatchScrollRef = useRef<(() => void) | null>(null);
    // Whether the current press has fired (its release then sends a click).
    const firedRef = useRef(false);
    // A finger is down on the element: from its touchstart to its touchend or touchcancel.
    const fingerDownRef = useRef(false);

    const stop = useCallback(
        (event?: React.TouchEvent | React.MouseEvent | TouchEvent) => {
            const type = event?.type;
            if (type?.startsWith("touch")) lastTouchRef.current = now();
            const from = touchStartPos.current;
            const lift = (event as TouchEvent | undefined)?.changedTouches?.[0];
            if (event?.type === "touchend" && from && lift && !strayed(from, lift) && !firedRef.current && event.timeStamp - from.at >= threshold) {
                firedRef.current = true;
                callback();
            }
            if (firedRef.current && (type === "touchend" || type === "mouseup")) swallowReleaseClick();
            if (type === "touchend" || type === "touchcancel") fingerDownRef.current = false;
            // A hold that fired still sends its click when the finger lifts, so
            // while the finger is down, whatever else ends the press keeps that
            // click swallowed: a scroll, or the mouseleave the row gets when the
            // sheet the hold opened rises under the page's mouse (a tap on a
            // reaction had left it over the row; at 390 the click then pressed
            // the sheet's "Make a task").
            if (!fingerDownRef.current) firedRef.current = false;
            pressRef.current++;
            unwatchScrollRef.current?.();
            unwatchScrollRef.current = null;
            if (timeoutRef.current) {
                clearTimeout(timeoutRef.current);
                timeoutRef.current = null;
            }
            if (progressIntervalRef.current) {
                clearInterval(progressIntervalRef.current);
                progressIntervalRef.current = null;
            }
            touchStartPos.current = null;
            onLongPressEnd?.();
        },
        [callback, threshold, onLongPressEnd],
    );

    const start = useCallback(
        (event: React.TouchEvent | React.MouseEvent | TouchEvent) => {
            if (event.type === "touchstart") {
                lastTouchRef.current = now();
                const touch = (event as TouchEvent).touches?.[0];
                if (!touch) return;
                // Ignore touches near the sides: those are the system's back
                // gesture (iOS from the left, Android from either side).
                if (!takeEdges && (touch.clientX < EDGE_PX || touch.clientX > window.innerWidth - EDGE_PX)) return;
                touchStartPos.current = { x: touch.clientX, y: touch.clientY, at: event.timeStamp };
                fingerDownRef.current = true;
            } else if (event.type === "mousedown" && now() - lastTouchRef.current < COMPAT_MOUSE_MS) {
                // The compatibility mousedown after a tap: not a press of its own.
                return;
            } else {
                // A mouse's press: no finger is down.
                fingerDownRef.current = false;
            }

            const press = ++pressRef.current;
            firedRef.current = false;
            // Anything scrolling while the finger is down makes this a scroll,
            // not a press. The finger's own movement says so too, but not
            // always in time: during a fling a browser may send no touchmove
            // at all (Chrome's did not, measured), and on a busy phone they
            // queue. Without this, a quick fling over a message, a touchstart
            // and a touchend 600ms later with nothing between, opened its menu.
            unwatchScrollRef.current?.();
            const onScroll = () => stop();
            window.addEventListener("scroll", onScroll, { capture: true, passive: true });
            unwatchScrollRef.current = () => window.removeEventListener("scroll", onScroll, { capture: true });
            onLongPressStart?.();
            startTimeRef.current = Date.now();
            const due = now() + threshold;

            if (timeoutRef.current) clearTimeout(timeoutRef.current);
            if (progressIntervalRef.current) clearInterval(progressIntervalRef.current);

            if (onLongPressProgress) {
                progressIntervalRef.current = setInterval(() => {
                    const elapsed = Date.now() - startTimeRef.current;
                    const progress = Math.min(elapsed / threshold, 1);
                    onLongPressProgress(progress);
                    if (progress >= 1 && progressIntervalRef.current) {
                        clearInterval(progressIntervalRef.current);
                    }
                }, 16); // ~60fps
            }

            const fire = () => {
                if (pressRef.current !== press) return;
                firedRef.current = true;
                callback();
            };
            timeoutRef.current = setTimeout(() => {
                timeoutRef.current = null;
                if (pressRef.current !== press) return;
                if (now() - due > LATE_MS) {
                    // Late: the finger may have lifted or moved while the page
                    // was busy, and that event is still queued behind this
                    // timer. Input runs before the next frame, so check after it.
                    requestAnimationFrame(() => setTimeout(fire, 0));
                    return;
                }
                fire();
            }, threshold);
        },
        [callback, threshold, onLongPressStart, onLongPressProgress, stop, takeEdges],
    );

    const move = useCallback(
        (event: TouchEvent) => {
            const from = touchStartPos.current;
            const touch = event.touches?.[0];
            if (!from || !touch) return;
            // Moved further than a wobble: a scroll or a swipe, not a press.
            if (strayed(from, touch)) {
                stop(event);
            }
        },
        [stop],
    );

    // Native listeners, passive, so a press never holds up a scroll.
    useEffect(() => {
        const element = targetRef.current;
        if (!element) return;

        const handleTouchStart = (e: TouchEvent) => start(e);
        const handleTouchMove = (e: TouchEvent) => move(e);
        const handleTouchEnd = (e: TouchEvent) => stop(e);

        element.addEventListener("touchstart", handleTouchStart, { passive: true });
        element.addEventListener("touchmove", handleTouchMove, { passive: true });
        element.addEventListener("touchend", handleTouchEnd, { passive: true });
        element.addEventListener("touchcancel", handleTouchEnd, { passive: true });

        return () => {
            element.removeEventListener("touchstart", handleTouchStart);
            element.removeEventListener("touchmove", handleTouchMove);
            element.removeEventListener("touchend", handleTouchEnd);
            element.removeEventListener("touchcancel", handleTouchEnd);
        };
    }, [start, move, stop]);

    // A press still pending when the row unmounts must not fire.
    useEffect(() => () => {
        pressRef.current++;
        unwatchScrollRef.current?.();
        if (timeoutRef.current) clearTimeout(timeoutRef.current);
        if (progressIntervalRef.current) clearInterval(progressIntervalRef.current);
    }, []);

    return {
        ref: targetRef,
        onMouseDown: start,
        onMouseUp: stop,
        onMouseLeave: stop,
    };
}
