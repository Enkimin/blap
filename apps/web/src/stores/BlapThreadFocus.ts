/*
Blap: hand-off slot for "open this thread centered in the main pane".

A sidebar thread click dispatches ViewRoom and then needs the thread focused —
but RoomView may not be mounted yet when a plain dispatcher action would arrive,
so the request is parked here and consumed by RoomView when it loads the room.
*/
import { type MatrixEvent } from "matrix-js-sdk/src/matrix";

/** The reply a centered thread should scroll to when it opens. */
export interface BlapCenteredThreadTarget {
    /** The reply to bring into view. */
    initialEvent: MatrixEvent;
    /** Whether to highlight it. */
    highlighted?: boolean;
    /** Whether to scroll it into view. */
    scrollIntoView?: boolean;
}

let pending: { roomId: string; event: MatrixEvent } | null = null;

export function setPendingBlapThreadFocus(event: MatrixEvent): void {
    const roomId = event.getRoomId();
    if (!roomId) return;
    pending = { roomId, event };
}

/** Returns (and clears) the pending thread root for this room, if any. */
export function consumePendingBlapThreadFocus(roomId?: string | null): MatrixEvent | undefined {
    if (pending && pending.roomId === roomId) {
        const event = pending.event;
        pending = null;
        return event;
    }
    return undefined;
}

// Whether thread focus mode is currently active, and for which room/thread —
// kept by RoomView; read by MatrixChat (so ShowThread stays centered instead of
// opening the sidebar copy) and by YapRoomList (the open thread keeps its row).
let centered: { roomId: string; threadId?: string } | null = null;
const centeredListeners = new Set<() => void>();

export function setBlapCenteredThread(roomId: string | null, threadId?: string): void {
    const next = roomId ? { roomId, threadId } : null;
    if (next?.roomId === centered?.roomId && next?.threadId === centered?.threadId) return;
    centered = next;
    centeredListeners.forEach((listener) => listener());
}

export function getBlapCenteredRoomId(): string | null {
    return centered?.roomId ?? null;
}

export function getBlapCenteredThreadId(roomId: string): string | undefined {
    return centered?.roomId === roomId ? centered.threadId : undefined;
}

/** Subscribe to focus-mode changes; returns the unsubscribe. */
export function onBlapCenteredThreadChange(listener: () => void): () => void {
    centeredListeners.add(listener);
    return () => {
        centeredListeners.delete(listener);
    };
}
