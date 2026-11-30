/*
Copyright 2026 Blap contributors

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { describe, expect, it } from "vitest";
import { EventType, MatrixEvent } from "matrix-js-sdk/src/matrix";

import shouldHideEvent from "./shouldHideEvent";
import { type IRoomState } from "./components/structures/RoomView";

const mkEvent = (type: string, content: Record<string, unknown> = {}): MatrixEvent =>
    new MatrixEvent({
        type,
        content,
        event_id: "$event:example.org",
        room_id: "!room:example.org",
        sender: "@alice:example.org",
    });

/** Settings as cached by a room view with everything switched on. */
const showEverything = {
    showRedactions: true,
    showJoinLeaves: true,
    showAvatarChanges: true,
    showDisplaynameChanges: true,
} as IRoomState;

describe("shouldHideEvent", () => {
    // Blap: the call is always on screen as a column, so its "call started" pings are noise
    describe("call notification events", () => {
        it("are hidden", () => {
            expect(shouldHideEvent(mkEvent(EventType.RTCNotification, { notification_type: "ring" }))).toBe(true);
        });

        it("are hidden whatever the room's settings say", () => {
            expect(shouldHideEvent(mkEvent(EventType.RTCNotification), showEverything)).toBe(true);
        });
    });

    it("still shows ordinary messages", () => {
        const message = mkEvent(EventType.RoomMessage, { msgtype: "m.text", body: "hello" });
        expect(shouldHideEvent(message)).toBe(false);
        expect(shouldHideEvent(message, showEverything)).toBe(false);
    });

    it("still hides the end of a poll", () => {
        expect(shouldHideEvent(mkEvent("m.poll.end"))).toBe(true);
    });
});
