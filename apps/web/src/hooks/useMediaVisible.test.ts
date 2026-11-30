/*
Copyright 2025 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import { act, renderHook, waitFor } from "test-utils-rtl";
import { JoinRule, MatrixEvent, type MatrixClient, type Room } from "matrix-js-sdk/src/matrix";
import { createTestClient, mkStubRoom, withClientContextRenderOptions } from "test-utils";

import { isSpoilerMedia, useMediaVisible } from "./useMediaVisible";
import { type MediaPreviewConfig, MediaPreviewValue } from "../@types/media_preview";
import MediaPreviewConfigController from "../settings/controllers/MediaPreviewConfigController";
import SettingsStore from "../settings/SettingsStore";
import { SettingLevel } from "../settings/SettingLevel";

const EVENT_ID = "$fibble:example.org";
const ROOM_ID = "!foobar:example.org";

describe("useMediaVisible", () => {
    let matrixClient: MatrixClient;
    let room: Room;
    const mediaPreviewConfig: MediaPreviewConfig = MediaPreviewConfigController.default;

    function render({ sender }: { sender?: string } = {}) {
        return renderHook(
            () =>
                useMediaVisible(
                    new MatrixEvent({
                        event_id: EVENT_ID,
                        room_id: ROOM_ID,
                        sender,
                    }),
                ),
            withClientContextRenderOptions(matrixClient),
        );
    }

    function renderWithoutEvent() {
        return renderHook(() => useMediaVisible(), withClientContextRenderOptions(matrixClient));
    }

    beforeEach(() => {
        matrixClient = createTestClient();
        room = mkStubRoom(ROOM_ID, undefined, matrixClient);
        matrixClient.getRoom = vi.fn().mockReturnValue(room);
        const origFn = SettingsStore.getValue;
        vi.spyOn(SettingsStore, "getValue").mockImplementation((setting, ...args) => {
            if (setting === "mediaPreviewConfig") {
                return mediaPreviewConfig;
            }
            return origFn(setting, ...args);
        });
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("should display media by default", () => {
        const [visible] = render().result.current;
        expect(visible).toEqual(true);
    });

    it("should use the global rule when no event is provided", () => {
        mediaPreviewConfig.media_previews = MediaPreviewValue.Off;
        expect(renderWithoutEvent().result.current[0]).toEqual(false);

        mediaPreviewConfig.media_previews = MediaPreviewValue.On;
        expect(renderWithoutEvent().result.current[0]).toEqual(true);
    });

    it("should hide media when media previews are Off", () => {
        mediaPreviewConfig.media_previews = MediaPreviewValue.Off;
        const [visible] = render().result.current;
        expect(visible).toEqual(false);
    });

    it("should always show media sent by us", () => {
        mediaPreviewConfig.media_previews = MediaPreviewValue.Off;
        const [visible] = render({ sender: matrixClient.getUserId()! }).result.current;
        expect(visible).toEqual(true);
    });

    it.each([[JoinRule.Invite], [JoinRule.Knock], [JoinRule.Restricted]])(
        "should display media when media previews are Private and the join rule is %s",
        (rule) => {
            mediaPreviewConfig.media_previews = MediaPreviewValue.Private;
            room.currentState.getJoinRule = vi.fn().mockReturnValue(rule);
            const [visible] = render().result.current;
            expect(visible).toEqual(true);
        },
    );

    it.each([[JoinRule.Public], ["anything_else"]])(
        "should hide media when media previews are Private and the join rule is %s",
        (rule) => {
            mediaPreviewConfig.media_previews = MediaPreviewValue.Private;
            room.currentState.getJoinRule = vi.fn().mockReturnValue(rule);
            const [visible] = render().result.current;
            expect(visible).toEqual(false);
        },
    );

    it("should hide media after function is called", async () => {
        const { result } = render();
        expect(result.current[0]).toEqual(true);
        expect(result.current[1]).toBeDefined();
        act(() => {
            result.current[1]!(false);
        });
        await waitFor(() => {
            expect(result.current[0]).toEqual(false);
        });
    });

    it("should show media after function is called", async () => {
        mediaPreviewConfig.media_previews = MediaPreviewValue.Off;
        const { result } = render();
        expect(result.current[0]).toEqual(false);
        expect(result.current[1]).toBeDefined();
        act(() => {
            result.current[1]!(true);
        });
        await waitFor(() => {
            expect(result.current[0]).toEqual(true);
        });
    });

    // Blap: media marked as a spoiler starts hidden behind the reveal, whatever the preview setting
    describe("spoiler media", () => {
        function renderSpoiler(content: Record<string, unknown>, sender?: string) {
            return renderHook(
                () =>
                    useMediaVisible(
                        new MatrixEvent({
                            event_id: EVENT_ID,
                            room_id: ROOM_ID,
                            type: "m.room.message",
                            sender,
                            content,
                        }),
                    ),
                withClientContextRenderOptions(matrixClient),
            );
        }

        beforeEach(async () => {
            mediaPreviewConfig.media_previews = MediaPreviewValue.On;
            // forget any show/hide choice an earlier test stored for the event
            await SettingsStore.setValue("showMediaEventIds", null, SettingLevel.DEVICE, {});
        });

        afterEach(async () => {
            await SettingsStore.setValue("showMediaEventIds", null, SettingLevel.DEVICE, {});
        });

        it("is hidden by default even though previews are on", () => {
            expect(
                renderSpoiler({ "msgtype": "m.image", "body": "cat.png", "m.yap.spoiler": true }).result.current[0],
            ).toBe(false);
        });

        it("is hidden by default even when we sent it", () => {
            const { result } = renderSpoiler(
                { "msgtype": "m.image", "body": "cat.png", "m.yap.spoiler": true },
                matrixClient.getUserId()!,
            );
            expect(result.current[0]).toBe(false);
        });

        it("is shown once revealed, and can be hidden again", async () => {
            const { result } = renderSpoiler({ msgtype: "m.image", body: "SPOILER_cat.png" });
            expect(result.current[0]).toBe(false);

            act(() => result.current[1](true));
            await waitFor(() => expect(result.current[0]).toBe(true));

            act(() => result.current[1](false));
            await waitFor(() => expect(result.current[0]).toBe(false));
        });

        it("can be revealed even if previews are off for everything", async () => {
            // the reveal is the same per-event choice upstream stores, so it wins over the global rule
            mediaPreviewConfig.media_previews = MediaPreviewValue.Off;
            const { result } = renderSpoiler({ "msgtype": "m.image", "body": "cat.png", "m.yap.spoiler": true });
            expect(result.current[0]).toBe(false);

            act(() => result.current[1](true));
            await waitFor(() => expect(result.current[0]).toBe(true));
        });

        it("does not hide ordinary media", () => {
            expect(renderSpoiler({ msgtype: "m.image", body: "cat.png" }).result.current[0]).toBe(true);
        });
    });
});

describe("isSpoilerMedia", () => {
    const mkMedia = (content: Record<string, unknown>): MatrixEvent =>
        new MatrixEvent({ event_id: EVENT_ID, room_id: ROOM_ID, type: "m.room.message", content });

    it.each([
        ["Blap's own flag", { "body": "cat.png", "m.yap.spoiler": true }],
        ["a SPOILER_ file name in the body", { body: "SPOILER_cat.png" }],
        ["a SPOILER_ file name in any letter case", { body: "spoiler_cat.png" }],
        ["a SPOILER_ file name under a caption", { body: "look at this", filename: "SPOILER_cat.png" }],
        ["an MSC3725 content warning", { "body": "cat.png", "town.robin.msc3725.content_warning": {} }],
        ["an m.content_warning", { "body": "cat.png", "m.content_warning": { type: "m.spoiler" } }],
    ])("recognises %s", (_name, content) => {
        expect(isSpoilerMedia(mkMedia({ msgtype: "m.image", ...content }))).toBe(true);
    });

    it.each([
        ["ordinary media", { body: "cat.png" }],
        ["the flag set to anything but true", { "body": "cat.png", "m.yap.spoiler": "yes" }],
        ["SPOILER_ later in the name", { body: "not_a_SPOILER_cat.png" }],
        // with a caption, the real file name is in `filename`; the caption text does not count
        ["a caption that starts with SPOILER_", { body: "SPOILER_ alert!", filename: "cat.png" }],
        ["a file name that is not text", { body: 42 }],
        ["no content at all", {}],
    ])("does not flag %s", (_name, content) => {
        expect(isSpoilerMedia(mkMedia({ msgtype: "m.image", ...content }))).toBe(false);
    });
});
