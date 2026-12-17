/*
Copyright 2026 Blap contributors

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "test-utils-rtl";
import { type MatrixClient, PendingEventOrdering, Room } from "matrix-js-sdk/src/matrix";
import { stubClient } from "test-utils";

import { YapRoomRowMenu, YapSectionMenu } from "./YapRoomListMenus";
import { MatrixClientPeg } from "../../../../MatrixClientPeg";
import DMRoomMap from "../../../../utils/DMRoomMap";
import defaultDispatcher from "../../../../dispatcher/dispatcher";
import { EchoChamber } from "../../../../stores/local-echo/EchoChamber";
import { RoomNotifState } from "../../../../RoomNotifs";
import * as notifications from "../../../../utils/notifications";
import * as tagRoomUtils from "../../../../utils/room/tagRoom";
import { DefaultTagID } from "../../../../stores/room-list-v3/skip-list/tag";

vi.mock("../../../../customisations/helpers/UIComponents", () => ({
    shouldShowComponent: vi.fn().mockReturnValue(true),
}));

describe("YapRoomListMenus", () => {
    let client: MatrixClient;
    let room: Room;
    let dmPartner: string | undefined;
    let onFinished: () => void;

    /** The labels of all entries, in the order shown. */
    const entries = (): (string | null)[] =>
        Array.from(document.querySelectorAll('[role^="menuitem"]')).map((el) => el.getAttribute("aria-label"));

    beforeEach(() => {
        stubClient();
        client = MatrixClientPeg.safeGet();
        room = new Room("!room:example.org", client, client.getSafeUserId(), {
            pendingEventOrdering: PendingEventOrdering.Detached,
        });
        dmPartner = undefined;
        DMRoomMap.setShared({ getUserIdForRoomId: () => dmPartner } as unknown as DMRoomMap);
        onFinished = vi.fn();
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    describe("YapRoomRowMenu", () => {
        const renderMenu = (props: Partial<React.ComponentProps<typeof YapRoomRowMenu>> = {}) =>
            render(
                <YapRoomRowMenu
                    room={room}
                    groups={[]}
                    onMoveToGroup={vi.fn()}
                    onFinished={onFinished}
                    left={1}
                    top={1}
                    {...props}
                />,
            );

        it("lists the entries of a channel in order", () => {
            vi.spyOn(room, "getMyMembership").mockReturnValue("join");
            vi.spyOn(room, "canInvite").mockReturnValue(true);
            renderMenu();

            expect(entries()).toEqual([
                "Mark as read",
                "Mark as unread",
                "Match default setting",
                "All messages",
                "Mentions and keywords",
                "Mute channel",
                "Invite",
                "Copy link",
                "Settings",
                "Leave",
            ]);
        });

        it("leaves out Invite when the user may not invite", () => {
            vi.spyOn(room, "canInvite").mockReturnValue(false);
            renderMenu();

            expect(screen.queryByRole("menuitem", { name: "Invite" })).not.toBeInTheDocument();
        });

        it("lists the entries of a chat in order", () => {
            dmPartner = "@bob:example.org";
            vi.spyOn(room, "canInvite").mockReturnValue(true);
            renderMenu();

            expect(entries()).toEqual([
                "Mark as read",
                "Mark as unread",
                "Match default setting",
                "All messages",
                "Mentions and keywords",
                "Mute chat",
                "Favourite",
                "Settings",
                "Leave",
            ]);
        });

        it("offers the user's groups, and removal only for a room that is in one", () => {
            const groups = [
                { id: "g:one", name: "Work" },
                { id: "g:two", name: "Play" },
            ];
            const onMoveToGroup = vi.fn();
            const { unmount } = renderMenu({ groups, onMoveToGroup });
            expect(screen.getByRole("menuitemradio", { name: "Work" })).toHaveAttribute("aria-checked", "false");
            expect(screen.queryByRole("menuitem", { name: "Remove from group" })).not.toBeInTheDocument();

            fireEvent.click(screen.getByRole("menuitemradio", { name: "Play" }));
            expect(onMoveToGroup).toHaveBeenCalledWith("g:two");
            expect(onFinished).toHaveBeenCalled();
            unmount();

            renderMenu({ groups, onMoveToGroup, currentGroup: "g:one" });
            expect(screen.getByRole("menuitemradio", { name: "Work" })).toHaveAttribute("aria-checked", "true");
            fireEvent.click(screen.getByRole("menuitem", { name: "Remove from group" }));
            expect(onMoveToGroup).toHaveBeenLastCalledWith(null);
        });

        it("mutes the channel with one click and closes", () => {
            const setVolume = vi.spyOn(EchoChamber.forRoom(room), "notificationVolume", "set");
            renderMenu();

            fireEvent.click(screen.getByRole("menuitemradio", { name: "Mute channel" }));

            expect(setVolume).toHaveBeenCalledWith(RoomNotifState.Mute);
            expect(onFinished).toHaveBeenCalled();
        });

        it("ticks the notification level the room has now", () => {
            vi.spyOn(EchoChamber.forRoom(room), "notificationVolume", "get").mockReturnValue(RoomNotifState.Mute);
            renderMenu();

            expect(screen.getByRole("menuitemradio", { name: "Mute channel" })).toHaveAttribute("aria-checked", "true");
            expect(screen.getByRole("menuitemradio", { name: "All messages" })).toHaveAttribute(
                "aria-checked",
                "false",
            );
        });

        it("marks the room as read and as unread", () => {
            const clear = vi.spyOn(notifications, "clearRoomNotification").mockResolvedValue({});
            const setUnread = vi.spyOn(notifications, "setMarkedUnreadState").mockResolvedValue();
            renderMenu();

            fireEvent.click(screen.getByRole("menuitem", { name: "Mark as read" }));
            expect(clear).toHaveBeenCalledWith(room, client);
            fireEvent.click(screen.getByRole("menuitem", { name: "Mark as unread" }));
            expect(setUnread).toHaveBeenCalledWith(room, client, true);
        });

        it.each([
            ["Invite", { action: "view_invite", roomId: "!room:example.org" }],
            ["Copy link", { action: "copy_room", room_id: "!room:example.org" }],
            ["Settings", { action: "open_room_settings", room_id: "!room:example.org" }],
            ["Leave", { action: "leave_room", room_id: "!room:example.org" }],
        ])("%s dispatches the upstream action and closes", (name, payload) => {
            vi.spyOn(room, "getMyMembership").mockReturnValue("join");
            vi.spyOn(room, "canInvite").mockReturnValue(true);
            const dispatch = vi.spyOn(defaultDispatcher, "dispatch").mockImplementation(() => {});
            renderMenu();

            fireEvent.click(screen.getByRole("menuitem", { name }));

            expect(dispatch).toHaveBeenCalledWith(payload);
            expect(onFinished).toHaveBeenCalled();
        });

        it("stars a chat", () => {
            dmPartner = "@bob:example.org";
            const tagRoom = vi.spyOn(tagRoomUtils, "tagRoom").mockImplementation(() => {});
            renderMenu();

            fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "Favourite" }));

            expect(tagRoom).toHaveBeenCalledWith(room, DefaultTagID.Favourite);
        });

        it("closes on Escape", () => {
            renderMenu();

            fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });

            expect(onFinished).toHaveBeenCalled();
        });
    });

    describe("YapSectionMenu", () => {
        it("offers only collapse for a built-in section without rooms", () => {
            const onToggle = vi.fn();
            render(<YapSectionMenu collapsed={false} onToggle={onToggle} onFinished={onFinished} left={1} top={1} />);

            expect(entries()).toEqual(["Collapse"]);
            fireEvent.click(screen.getByRole("menuitem", { name: "Collapse" }));
            expect(onToggle).toHaveBeenCalled();
            expect(onFinished).toHaveBeenCalled();
        });

        it("lists the entries of a group in order and runs them", () => {
            const onRename = vi.fn();
            const onDelete = vi.fn();
            const onMarkAllRead = vi.fn();
            render(
                <YapSectionMenu
                    collapsed={true}
                    onToggle={vi.fn()}
                    onMarkAllRead={onMarkAllRead}
                    onRename={onRename}
                    onDelete={onDelete}
                    onFinished={onFinished}
                    left={1}
                    top={1}
                />,
            );

            expect(entries()).toEqual(["Rename group", "Delete group", "Expand", "Mark all as read"]);
            fireEvent.click(screen.getByRole("menuitem", { name: "Rename group" }));
            expect(onRename).toHaveBeenCalled();
            fireEvent.click(screen.getByRole("menuitem", { name: "Delete group" }));
            expect(onDelete).toHaveBeenCalled();
            fireEvent.click(screen.getByRole("menuitem", { name: "Mark all as read" }));
            expect(onMarkAllRead).toHaveBeenCalled();
        });
    });
});
