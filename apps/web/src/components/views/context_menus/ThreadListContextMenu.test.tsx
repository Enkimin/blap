/*
Copyright 2024 New Vector Ltd.
Copyright 2022 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { getByTestId, render, screen } from "test-utils-rtl";
import userEvent from "@testing-library/user-event";
import { type MatrixClient, PendingEventOrdering, type MatrixEvent, Room } from "matrix-js-sdk/src/matrix";
import React from "react";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { stubClient, clientAndSDKContextRenderOptions } from "test-utils";
import { mkThread } from "test-utils/threads";

import ThreadListContextMenu, { type ThreadListContextMenuProps } from "./ThreadListContextMenu";
import { MatrixClientPeg } from "../../../MatrixClientPeg";
import { RoomPermalinkCreator } from "../../../utils/permalinks/Permalinks";
import { SDKContextClass } from "../../../contexts/SDKContextClass.ts";
import dis from "../../../dispatcher/dispatcher";
import { Action } from "../../../dispatcher/actions";
import { setBlapCenteredThread } from "../../../stores/BlapThreadFocus";

describe("ThreadListContextMenu", () => {
    const ROOM_ID = "!123:matrix.org";

    let room: Room;
    let mockClient: MatrixClient;
    let event: MatrixEvent;

    function getComponent(props: Partial<ThreadListContextMenuProps>) {
        return render(
            <ThreadListContextMenu mxEvent={event} {...props} />,
            clientAndSDKContextRenderOptions(mockClient, SDKContextClass.instance),
        );
    }

    beforeEach(() => {
        vi.clearAllMocks();

        stubClient();
        mockClient = vi.mocked(MatrixClientPeg.safeGet());

        room = new Room(ROOM_ID, mockClient, mockClient.getUserId() ?? "", {
            pendingEventOrdering: PendingEventOrdering.Detached,
        });

        const res = mkThread({
            room,
            client: mockClient,
            authorId: mockClient.getUserId()!,
            participantUserIds: [mockClient.getUserId()!],
        });

        event = res.rootEvent;
    });

    it("does not render the permalink", async () => {
        const { container } = getComponent({});

        const btn = getByTestId(container, "threadlist-dropdown-button");
        await userEvent.click(btn);
        expect(screen.queryByTestId("copy-thread-link")).toBeNull();
    });

    describe("View in room", () => {
        beforeEach(() => {
            vi.spyOn(mockClient, "getRoom").mockReturnValue(room);
            vi.spyOn(dis, "dispatch").mockImplementation(() => {});
        });

        afterEach(() => {
            setBlapCenteredThread(null);
        });

        it("highlights the root in the room from the side panel", async () => {
            const { container } = getComponent({});
            await userEvent.click(getByTestId(container, "threadlist-dropdown-button"));
            await userEvent.click(screen.getByText("View in room"));

            expect(dis.dispatch).toHaveBeenCalledWith({
                action: Action.ViewRoom,
                event_id: event.getId(),
                highlighted: true,
                room_id: ROOM_ID,
                metricsTrigger: undefined,
            });
        });

        it("leaves the page view when the thread fills the main pane", async () => {
            setBlapCenteredThread(ROOM_ID, event.getId());
            const { container } = getComponent({});
            await userEvent.click(getByTestId(container, "threadlist-dropdown-button"));
            await userEvent.click(screen.getByText("View in room"));

            expect(dis.dispatch).toHaveBeenCalledWith({ action: "blap_uncenter_thread", event_id: event.getId() });
            expect(dis.dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ action: Action.ViewRoom }));
        });
    });

    it("does render the permalink", async () => {
        const { container } = getComponent({
            permalinkCreator: new RoomPermalinkCreator(room, room.roomId, false),
        });

        const btn = getByTestId(container, "threadlist-dropdown-button");
        await userEvent.click(btn);
        expect(screen.queryByTestId("copy-thread-link")).not.toBeNull();
    });
});
