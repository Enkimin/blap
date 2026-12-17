/*
Copyright 2026 Blap contributors

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createEvent, fireEvent, render, screen } from "test-utils-rtl";
import {
    type MatrixClient,
    type Thread,
    MatrixEvent,
    NotificationCountType,
    PendingEventOrdering,
    Room,
} from "matrix-js-sdk/src/matrix";
import { stubClient } from "test-utils";

import { YapRoomList } from "./YapRoomList";
import { getRoomGroups, getRoomOrder, setGroups, setRoomGroups } from "./YapRoomListModel";
import { MatrixClientPeg } from "../../../../MatrixClientPeg";
import DMRoomMap from "../../../../utils/DMRoomMap";
import RoomListStoreV3 from "../../../../stores/room-list-v3/RoomListStoreV3";
import { SDKContextClass } from "../../../../contexts/SDKContextClass";
import { EchoChamber } from "../../../../stores/local-echo/EchoChamber";
import { RoomNotifState } from "../../../../RoomNotifs";
import * as RoomNotifs from "../../../../RoomNotifs";
import * as videoRooms from "../../../../utils/video-rooms";
import defaultDispatcher from "../../../../dispatcher/dispatcher";
import { setBlapCenteredThread } from "../../../../stores/BlapThreadFocus";

describe("YapRoomList", () => {
    let client: MatrixClient;
    let general: Room;
    let random: Room;
    let voice: Room;
    let spaceId: string;

    const mkRoom = (id: string, name: string): Room => {
        const room = new Room(id, client, client.getSafeUserId(), {
            pendingEventOrdering: PendingEventOrdering.Detached,
        });
        room.name = name;
        vi.spyOn(room, "getMyMembership").mockReturnValue("join");
        return room;
    };
    const row = (name: string): HTMLElement => screen.getByTitle(name);
    /** A drag event carrying the data transfer object the handlers write to. */
    const drag = (type: "dragStart" | "dragOver" | "drop" | "dragEnd", target: Element): boolean => {
        const event = createEvent[type](target);
        Object.defineProperty(event, "dataTransfer", {
            value: { setData: vi.fn(), effectAllowed: "", dropEffect: "" },
        });
        let notCancelled = true;
        act(() => {
            notCancelled = fireEvent(target, event);
        });
        return !notCancelled; // true when the handler accepted the event (preventDefault)
    };

    beforeEach(() => {
        localStorage.clear();
        stubClient();
        client = MatrixClientPeg.safeGet();
        DMRoomMap.setShared({ getUserIdForRoomId: () => undefined } as unknown as DMRoomMap);
        general = mkRoom("!general:example.org", "general");
        random = mkRoom("!random:example.org", "random");
        voice = mkRoom("!voice:example.org", "voice-lounge");
        vi.spyOn(videoRooms, "isVideoRoom").mockImplementation((room) => room === voice);
        vi.spyOn(RoomListStoreV3.instance, "getSortedRooms").mockReturnValue([general, random, voice]);
        vi.spyOn(SDKContextClass.instance.spaceStore, "isRoomInSpace").mockReturnValue(true);
        spaceId = SDKContextClass.instance.spaceStore.activeSpace;
    });

    afterEach(() => {
        setBlapCenteredThread(null);
        vi.restoreAllMocks();
    });

    describe("muted rooms", () => {
        it("marks only the muted room's row", () => {
            vi.spyOn(RoomNotifs, "getRoomNotifsState").mockImplementation((_client, roomId) =>
                roomId === random.roomId ? RoomNotifState.Mute : RoomNotifState.AllMessages,
            );
            render(<YapRoomList />);

            expect(row("random")).toHaveClass("mx_YapRoomRow_muted");
            expect(row("general")).not.toHaveClass("mx_YapRoomRow_muted");
        });

        it("marks the row as soon as the room is muted", () => {
            render(<YapRoomList />);
            expect(row("general")).not.toHaveClass("mx_YapRoomRow_muted");

            act(() => {
                EchoChamber.forRoom(general).notificationVolume = RoomNotifState.Mute;
            });

            expect(row("general")).toHaveClass("mx_YapRoomRow_muted");
        });
    });

    describe("thread rows", () => {
        const THREAD_ID = "$root";
        let rootEvent: MatrixEvent;

        beforeEach(() => {
            rootEvent = new MatrixEvent({
                type: "m.room.message",
                event_id: THREAD_ID,
                room_id: general.roomId,
                content: { msgtype: "m.text", body: "**Lunch** plans" },
            });
            vi.spyOn(general, "getThreads").mockReturnValue([{ id: THREAD_ID, rootEvent } as unknown as Thread]);
        });

        it("shows an unread thread under its channel, emphasised, with its count", () => {
            vi.spyOn(general, "getThreadUnreadNotificationCount").mockImplementation((_id, type) =>
                type === NotificationCountType.Highlight ? 1 : 3,
            );
            render(<YapRoomList />);

            const thread = row("Lunch plans");
            expect(thread).toHaveClass("mx_YapThreadRow", "mx_YapRoomRow_unread");
            expect(thread).not.toHaveClass("mx_YapRoomRow_active");
            expect(thread.querySelector(".mx_YapRoomRow_badge_mention")).toHaveTextContent("3");
            expect(thread.querySelector("svg.mx_YapThreadRow_glyph")).toBeInTheDocument();
        });

        it("marks the thread that is open, and only in the room that is open", () => {
            vi.spyOn(SDKContextClass.instance.roomViewStore, "getRoomId").mockReturnValue(general.roomId);
            setBlapCenteredThread(general.roomId, THREAD_ID);
            render(<YapRoomList />);

            const thread = row("Lunch plans");
            expect(thread).toHaveClass("mx_YapRoomRow_active");
            expect(thread).not.toHaveClass("mx_YapRoomRow_unread");
            expect(thread).toHaveAttribute("aria-selected", "true");

            act(() => setBlapCenteredThread(null));
            expect(screen.queryByTitle("Lunch plans")).not.toBeInTheDocument();
        });

        it.each(["Enter", " "])("opens the thread with the %j key", (key) => {
            vi.spyOn(general, "getThreadUnreadNotificationCount").mockReturnValue(1);
            vi.spyOn(SDKContextClass.instance.roomViewStore, "getRoomId").mockReturnValue(general.roomId);
            const dispatch = vi.spyOn(defaultDispatcher, "dispatch").mockImplementation(() => {});
            render(<YapRoomList />);

            fireEvent.keyDown(row("Lunch plans"), { key });

            expect(dispatch).toHaveBeenCalledWith({ action: "blap_center_thread", event: rootEvent });
        });
    });

    describe("right-click menus", () => {
        it("opens the channel menu on a row, with Mute one click away", () => {
            render(<YapRoomList />);

            fireEvent.contextMenu(row("general"));

            expect(screen.getByRole("menuitemradio", { name: "Mute channel" })).toBeInTheDocument();
            expect(screen.queryByRole("menuitemradio", { name: "Work" })).not.toBeInTheDocument();
        });

        it("moves a channel into a group from the menu", () => {
            setGroups(spaceId, [{ id: "g:work", name: "Work" }]);
            render(<YapRoomList />);

            fireEvent.contextMenu(row("general"));
            fireEvent.click(screen.getByRole("menuitemradio", { name: "Work" }));

            expect(getRoomGroups(spaceId)).toEqual({ [general.roomId]: "g:work" });
            expect(screen.queryByRole("menu")).not.toBeInTheDocument();
        });

        it("opens the section menu on a header and collapses from it", () => {
            render(<YapRoomList />);
            const header = screen.getByRole("button", { name: /Text Channels/ });

            fireEvent.contextMenu(header);
            fireEvent.click(screen.getByRole("menuitem", { name: "Collapse" }));

            expect(header).toHaveAttribute("aria-expanded", "false");
        });

        it("offers rename and delete on a group header", () => {
            setGroups(spaceId, [{ id: "g:work", name: "Work" }]);
            render(<YapRoomList />);

            fireEvent.contextMenu(screen.getByRole("button", { name: /Work/ }));
            expect(screen.getByRole("menuitem", { name: "Rename group" })).toBeInTheDocument();
            fireEvent.click(screen.getByRole("menuitem", { name: "Delete group" }));

            expect(screen.queryByRole("button", { name: /Work/ })).not.toBeInTheDocument();
        });
    });

    describe("drag and drop", () => {
        it("reorders a channel dropped on another channel", () => {
            render(<YapRoomList />);

            drag("dragStart", row("general"));
            expect(drag("dragOver", row("random"))).toBe(true);
            drag("drop", row("random"));

            // happy-dom has no layout, so the drop counts as "before" the target row
            expect(getRoomOrder(spaceId)).toEqual([general.roomId, random.roomId, voice.roomId]);
            drag("dragStart", row("random"));
            drag("drop", row("general"));
            expect(getRoomOrder(spaceId)).toEqual([random.roomId, general.roomId, voice.roomId]);
        });

        it("refuses a built-in section the channel does not belong to, and changes nothing", () => {
            render(<YapRoomList />);

            drag("dragStart", row("general"));
            expect(drag("dragOver", row("voice-lounge"))).toBe(false);
            expect(drag("dragOver", screen.getByRole("button", { name: /Voice Channels/ }))).toBe(false);
            drag("drop", row("voice-lounge"));

            expect(row("voice-lounge")).not.toHaveClass("mx_YapRoomRow_dropBefore");
            expect(localStorage.getItem(`yap_room_order_${spaceId}`)).toBeNull();
            expect(getRoomGroups(spaceId)).toEqual({});
        });

        it("takes a drop on the placeholder of an empty group", () => {
            setGroups(spaceId, [{ id: "g:work", name: "Work" }]);
            render(<YapRoomList />);
            const placeholder = screen.getByText("Drag channels or chats here");

            drag("dragStart", row("voice-lounge"));
            expect(drag("dragOver", placeholder)).toBe(true);
            expect(placeholder).toHaveClass("mx_YapRoomList_groupEmpty_dropInto");
            drag("drop", placeholder);

            expect(getRoomGroups(spaceId)).toEqual({ [voice.roomId]: "g:work" });
        });

        it("takes a drop on a group header and on a row inside a group", () => {
            setGroups(spaceId, [{ id: "g:work", name: "Work" }]);
            setRoomGroups(spaceId, { [random.roomId]: "g:work" });
            render(<YapRoomList />);

            drag("dragStart", row("voice-lounge"));
            expect(drag("dragOver", screen.getByRole("button", { name: /Work/ }))).toBe(true);
            drag("drop", screen.getByRole("button", { name: /Work/ }));
            expect(getRoomGroups(spaceId)).toEqual({ [random.roomId]: "g:work", [voice.roomId]: "g:work" });

            drag("dragStart", row("general"));
            drag("drop", row("random"));
            expect(getRoomGroups(spaceId)).toEqual({
                [random.roomId]: "g:work",
                [voice.roomId]: "g:work",
                [general.roomId]: "g:work",
            });
        });

        it("resolves a drop outside any row to the nearest row", () => {
            render(<YapRoomList />);

            drag("dragStart", row("random"));
            expect(drag("dragOver", screen.getByRole("tree"))).toBe(true);
        });

        it("ignores drags that did not start in the list", () => {
            render(<YapRoomList />);

            expect(drag("dragOver", row("general"))).toBe(false);
        });

        it("shows the drop indicator only while the drag runs", () => {
            render(<YapRoomList />);

            drag("dragStart", row("general"));
            drag("dragOver", row("random"));
            expect(row("random")).toHaveClass("mx_YapRoomRow_dropBefore");

            act(() => {
                window.dispatchEvent(new Event("dragend"));
            });
            expect(row("random")).not.toHaveClass("mx_YapRoomRow_dropBefore");
            // the drag is over: nothing is accepted any more
            expect(drag("dragOver", row("random"))).toBe(false);
        });
    });
});
