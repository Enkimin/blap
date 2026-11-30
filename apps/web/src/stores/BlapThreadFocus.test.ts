/*
Copyright 2026 Blap contributors

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { afterEach, describe, expect, it, vi } from "vitest";
import { MatrixEvent } from "matrix-js-sdk/src/matrix";

import {
    consumePendingBlapThreadFocus,
    getBlapCenteredRoomId,
    getBlapCenteredThreadId,
    onBlapCenteredThreadChange,
    setBlapCenteredThread,
    setPendingBlapThreadFocus,
} from "./BlapThreadFocus";

const ROOM_A = "!a:example.org";
const ROOM_B = "!b:example.org";

const mkThreadRoot = (roomId: string | undefined, eventId = "$root:example.org"): MatrixEvent =>
    new MatrixEvent({ type: "m.room.message", event_id: eventId, room_id: roomId, content: { body: "root" } });

describe("BlapThreadFocus", () => {
    afterEach(() => {
        // the module keeps its state between tests; put it back to "nothing pending, nothing centered"
        consumePendingBlapThreadFocus(ROOM_A);
        consumePendingBlapThreadFocus(ROOM_B);
        setBlapCenteredThread(null);
    });

    describe("pending focus", () => {
        it("is empty to begin with", () => {
            expect(consumePendingBlapThreadFocus(ROOM_A)).toBeUndefined();
        });

        it("hands the parked thread to the room it belongs to, once", () => {
            const root = mkThreadRoot(ROOM_A);
            setPendingBlapThreadFocus(root);

            expect(consumePendingBlapThreadFocus(ROOM_A)).toBe(root);
            expect(consumePendingBlapThreadFocus(ROOM_A)).toBeUndefined();
        });

        it("is kept for its own room when another room asks", () => {
            const root = mkThreadRoot(ROOM_A);
            setPendingBlapThreadFocus(root);

            expect(consumePendingBlapThreadFocus(ROOM_B)).toBeUndefined();
            expect(consumePendingBlapThreadFocus(ROOM_A)).toBe(root);
        });

        it.each([undefined, null])("is not handed out when no room is given (%s)", (roomId) => {
            setPendingBlapThreadFocus(mkThreadRoot(ROOM_A));
            expect(consumePendingBlapThreadFocus(roomId)).toBeUndefined();
        });

        it("keeps only the latest request", () => {
            const first = mkThreadRoot(ROOM_A, "$first");
            const second = mkThreadRoot(ROOM_B, "$second");
            setPendingBlapThreadFocus(first);
            setPendingBlapThreadFocus(second);

            expect(consumePendingBlapThreadFocus(ROOM_A)).toBeUndefined();
            expect(consumePendingBlapThreadFocus(ROOM_B)).toBe(second);
        });

        it("ignores an event that has no room, keeping what was parked", () => {
            const root = mkThreadRoot(ROOM_A);
            setPendingBlapThreadFocus(root);
            setPendingBlapThreadFocus(mkThreadRoot(undefined));

            expect(consumePendingBlapThreadFocus(ROOM_A)).toBe(root);
        });
    });

    describe("centered thread", () => {
        it("is nothing to begin with", () => {
            expect(getBlapCenteredRoomId()).toBeNull();
            expect(getBlapCenteredThreadId(ROOM_A)).toBeUndefined();
        });

        it("reports the room and thread in focus", () => {
            setBlapCenteredThread(ROOM_A, "$thread");

            expect(getBlapCenteredRoomId()).toBe(ROOM_A);
            expect(getBlapCenteredThreadId(ROOM_A)).toBe("$thread");
        });

        it("reports no thread for a room other than the one in focus", () => {
            setBlapCenteredThread(ROOM_A, "$thread");
            expect(getBlapCenteredThreadId(ROOM_B)).toBeUndefined();
        });

        it("is cleared by setting no room", () => {
            setBlapCenteredThread(ROOM_A, "$thread");
            setBlapCenteredThread(null);

            expect(getBlapCenteredRoomId()).toBeNull();
            expect(getBlapCenteredThreadId(ROOM_A)).toBeUndefined();
        });

        it("tells listeners about each real change", () => {
            const listener = vi.fn();
            const unsubscribe = onBlapCenteredThreadChange(listener);

            setBlapCenteredThread(ROOM_A, "$one");
            expect(listener).toHaveBeenCalledTimes(1);
            // another thread in the same room
            setBlapCenteredThread(ROOM_A, "$two");
            expect(listener).toHaveBeenCalledTimes(2);
            // another room
            setBlapCenteredThread(ROOM_B, "$two");
            expect(listener).toHaveBeenCalledTimes(3);
            setBlapCenteredThread(null);
            expect(listener).toHaveBeenCalledTimes(4);

            unsubscribe();
        });

        it("does not tell listeners when nothing changed", () => {
            setBlapCenteredThread(ROOM_A, "$one");
            const listener = vi.fn();
            const unsubscribe = onBlapCenteredThreadChange(listener);

            setBlapCenteredThread(ROOM_A, "$one");
            expect(listener).not.toHaveBeenCalled();

            setBlapCenteredThread(null);
            listener.mockClear();
            setBlapCenteredThread(null);
            // a thread id without a room is still "nothing"
            setBlapCenteredThread(null, "$ignored");
            expect(listener).not.toHaveBeenCalled();

            unsubscribe();
        });

        it("stops telling a listener that unsubscribed, and keeps telling the others", () => {
            const gone = vi.fn();
            const staying = vi.fn();
            const unsubscribeGone = onBlapCenteredThreadChange(gone);
            const unsubscribeStaying = onBlapCenteredThreadChange(staying);

            unsubscribeGone();
            setBlapCenteredThread(ROOM_A, "$one");

            expect(gone).not.toHaveBeenCalled();
            expect(staying).toHaveBeenCalledTimes(1);

            unsubscribeStaying();
        });
    });
});
