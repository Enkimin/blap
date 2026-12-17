/*
Copyright 2026 Blap contributors

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EventType, MatrixEvent, Room, type Thread } from "matrix-js-sdk/src/matrix";
import { stubClient } from "test-utils";

import DMRoomMap from "../../../../utils/DMRoomMap";
import { DefaultTagID } from "../../../../stores/room-list-v3/skip-list/tag";
import {
    applyManualOrder,
    computeRoomDrop,
    isValidRoomDropTarget,
    nearestDropTarget,
    BUILTIN_LABELS,
    BUILTIN_SECTIONS,
    getCollapsed,
    getDmStarredOnly,
    getGroups,
    getRoomGroups,
    getRoomOrder,
    getSectionOrder,
    getSeenRooms,
    isCustomSection,
    isFavourite,
    markRoomsSeen,
    matchProtocol,
    newGroupId,
    PLATFORM_META,
    reorderIds,
    roomPlatform,
    SECTION_CHANNELS,
    SECTION_DMS,
    SECTION_VOICE,
    setCollapsed,
    setDmStarredOnly,
    setGroups,
    setRoomGroups,
    setRoomOrder,
    setSectionOrder,
    spaceChildRoomIds,
    threadLabel,
} from "./YapRoomListModel";

const SPACE = "!space:example.org";
const OTHER_SPACE = "!other:example.org";

describe("YapRoomListModel", () => {
    let room: Room;
    /** Who each room is a DM with, as the DM map would report it. */
    let dmPartners: Record<string, string>;

    const addState = (target: Room, type: string, stateKey: string, content: Record<string, unknown>): void => {
        target.currentState.setStateEvents([
            new MatrixEvent({
                type,
                state_key: stateKey,
                content,
                room_id: target.roomId,
                sender: "@admin:example.org",
                event_id: `$${type}-${stateKey}-${Math.random()}`,
            }),
        ]);
    };

    beforeEach(() => {
        localStorage.clear();
        const client = stubClient();
        room = new Room("!room:example.org", client, client.getSafeUserId());
        dmPartners = {};
        vi.spyOn(DMRoomMap, "shared").mockReturnValue({
            getUserIdForRoomId: (roomId: string) => dmPartners[roomId],
        } as unknown as DMRoomMap);
    });

    afterEach(() => {
        vi.restoreAllMocks();
        localStorage.clear();
    });

    describe("matchProtocol", () => {
        it.each([
            ["telegram", "telegram"],
            ["telegram_123456", "telegram"],
            ["discord", "discord"],
            ["_discord_987", "discord"],
            ["instagram", "instagram"],
            ["messenger", "messenger"],
            ["facebook", "messenger"],
            ["meta", "messenger"],
            ["whatsapp", "whatsapp"],
            ["whatsapp_15551234", "whatsapp"],
            ["signal", "signal"],
            ["signal_abc", "signal"],
        ])("reads %j as %s", (id, platform) => {
            expect(matchProtocol(id)).toBe(platform);
        });

        it.each(["", "alice", "matrix", "irc", "slack", "metadata", "metal_fan"])(
            "does not take %j for a bridged network",
            (id) => {
                expect(matchProtocol(id)).toBeNull();
            },
        );

        it("has a badge for every network it can name", () => {
            for (const id of ["telegram", "discord", "instagram", "messenger", "whatsapp", "signal"]) {
                const platform = matchProtocol(id)!;
                expect(PLATFORM_META[platform as keyof typeof PLATFORM_META]).toEqual({
                    label: expect.stringMatching(/^[A-Z]{2}$/),
                    color: expect.stringMatching(/^#[0-9A-Fa-f]{6}$/),
                    name: expect.any(String),
                });
            }
        });
    });

    describe("roomPlatform", () => {
        it("is matrix for an ordinary room", () => {
            expect(roomPlatform(room)).toBe("matrix");
        });

        it.each(["m.bridge", "uk.half-shot.bridge"])("reads the network from a %s state event", (type) => {
            addState(room, type, "bridge-key", { protocol: { id: "telegram", displayname: "Telegram" } });
            expect(roomPlatform(room)).toBe("telegram");
        });

        it("ignores letter case in the bridge's network id", () => {
            addState(room, "m.bridge", "bridge-key", { protocol: { id: "WhatsApp" } });
            expect(roomPlatform(room)).toBe("whatsapp");
        });

        it("skips a bridge event it cannot place and uses one it can", () => {
            addState(room, "m.bridge", "first", { protocol: { id: "irc" } });
            addState(room, "m.bridge", "second", { protocol: { id: "signal" } });
            expect(roomPlatform(room)).toBe("signal");
        });

        it.each([{}, { protocol: {} }, { protocol: { id: 42 } }, { protocol: null }])(
            "is matrix for a bridge event with content %j",
            (content) => {
                addState(room, "m.bridge", "bridge-key", content as Record<string, unknown>);
                expect(roomPlatform(room)).toBe("matrix");
            },
        );

        it("falls back to the DM partner's user id when there is no bridge event", () => {
            dmPartners[room.roomId] = "@telegram_123456:example.org";
            expect(roomPlatform(room)).toBe("telegram");
        });

        it("looks only at the part of the partner's id before the server name", () => {
            // a real person on a server that happens to be named after a network
            dmPartners[room.roomId] = "@alice:discord.example.org";
            expect(roomPlatform(room)).toBe("matrix");
        });

        it("is matrix for a DM with an ordinary user", () => {
            dmPartners[room.roomId] = "@bob:example.org";
            expect(roomPlatform(room)).toBe("matrix");
        });

        it("prefers the bridge event over the partner's user id", () => {
            addState(room, "m.bridge", "bridge-key", { protocol: { id: "discord" } });
            dmPartners[room.roomId] = "@telegram_123456:example.org";
            expect(roomPlatform(room)).toBe("discord");
        });
    });

    describe("spaceChildRoomIds", () => {
        it.each([null, undefined])("is empty when there is no space (%s)", (space) => {
            expect(spaceChildRoomIds(space)).toEqual([]);
        });

        it("lists the rooms the space points at", () => {
            addState(room, EventType.SpaceChild, "!one:example.org", { via: ["example.org"] });
            addState(room, EventType.SpaceChild, "!two:example.org", { via: ["example.org"] });

            expect(spaceChildRoomIds(room).sort()).toEqual(["!one:example.org", "!two:example.org"]);
        });

        it("leaves out a room that was removed from the space", () => {
            addState(room, EventType.SpaceChild, "!kept:example.org", { via: ["example.org"] });
            // removing a child leaves the state event behind with empty content
            addState(room, EventType.SpaceChild, "!removed:example.org", {});

            expect(spaceChildRoomIds(room)).toEqual(["!kept:example.org"]);
        });
    });

    describe("seen rooms", () => {
        it("is empty for a space that was never opened", () => {
            expect(getSeenRooms(SPACE)).toEqual(new Set());
        });

        it("remembers the rooms marked as seen, per space", () => {
            markRoomsSeen(SPACE, ["!a", "!b"]);
            markRoomsSeen(OTHER_SPACE, ["!c"]);

            expect(getSeenRooms(SPACE)).toEqual(new Set(["!a", "!b"]));
            expect(getSeenRooms(OTHER_SPACE)).toEqual(new Set(["!c"]));
        });

        it("replaces the earlier list rather than adding to it", () => {
            markRoomsSeen(SPACE, ["!a", "!b"]);
            markRoomsSeen(SPACE, ["!b", "!c"]);

            expect(getSeenRooms(SPACE)).toEqual(new Set(["!b", "!c"]));
        });

        it("is empty when what was stored cannot be read", () => {
            localStorage.setItem(`yap_seen_rooms_${SPACE}`, "{not json");
            expect(getSeenRooms(SPACE)).toEqual(new Set());
        });
    });

    describe("manual room order", () => {
        it("is empty to begin with", () => {
            expect(getRoomOrder(SPACE)).toEqual([]);
        });

        it("is remembered per space", () => {
            setRoomOrder(SPACE, ["!b", "!a"]);
            setRoomOrder(OTHER_SPACE, ["!z"]);

            expect(getRoomOrder(SPACE)).toEqual(["!b", "!a"]);
            expect(getRoomOrder(OTHER_SPACE)).toEqual(["!z"]);
        });

        it("is empty when what was stored cannot be read", () => {
            localStorage.setItem(`yap_room_order_${SPACE}`, "[oops");
            expect(getRoomOrder(SPACE)).toEqual([]);
        });
    });

    describe("applyManualOrder", () => {
        const mkRooms = (...ids: string[]): Room[] => ids.map((roomId) => ({ roomId }) as Room);
        const ids = (rooms: Room[]): string[] => rooms.map((r) => r.roomId);

        it("keeps the default order when nothing was placed by hand", () => {
            expect(ids(applyManualOrder(mkRooms("!a", "!b", "!c"), []))).toEqual(["!a", "!b", "!c"]);
        });

        it("puts rooms in the order they were placed", () => {
            expect(ids(applyManualOrder(mkRooms("!a", "!b", "!c"), ["!c", "!a", "!b"]))).toEqual(["!c", "!a", "!b"]);
        });

        it("puts rooms that were never placed after the placed ones, in their default order", () => {
            expect(ids(applyManualOrder(mkRooms("!new1", "!a", "!new2", "!b"), ["!b", "!a"]))).toEqual([
                "!b",
                "!a",
                "!new1",
                "!new2",
            ]);
        });

        it("ignores placed rooms that are no longer in the list", () => {
            expect(ids(applyManualOrder(mkRooms("!a", "!b"), ["!gone", "!b", "!a"]))).toEqual(["!b", "!a"]);
        });

        it("does not change the list it was given", () => {
            const rooms = mkRooms("!a", "!b");
            applyManualOrder(rooms, ["!b", "!a"]);
            expect(ids(rooms)).toEqual(["!a", "!b"]);
        });
    });

    describe("reorderIds", () => {
        const list = ["!a", "!b", "!c", "!d"];

        it.each([
            // dragged, target, after, result
            ["!d", "!a", false, ["!d", "!a", "!b", "!c"]],
            ["!d", "!b", false, ["!a", "!d", "!b", "!c"]],
            ["!a", "!c", false, ["!b", "!a", "!c", "!d"]],
            ["!a", "!d", false, ["!b", "!c", "!a", "!d"]],
            // dropping after the target is what reaches the last slot
            ["!a", "!d", true, ["!b", "!c", "!d", "!a"]],
            ["!a", "!b", true, ["!b", "!a", "!c", "!d"]],
            ["!d", "!a", true, ["!a", "!d", "!b", "!c"]],
            // dropped where it already is
            ["!b", "!c", false, ["!a", "!b", "!c", "!d"]],
            ["!b", "!a", true, ["!a", "!b", "!c", "!d"]],
        ])("moving %s to %s (after: %s)", (dragged, target, after, expected) => {
            expect(reorderIds(list, dragged, target, after)).toEqual(expected);
        });

        it("adds a room that was not in the list yet, at the drop position", () => {
            expect(reorderIds(list, "!new", "!b", false)).toEqual(["!a", "!new", "!b", "!c", "!d"]);
        });

        it("puts the room at the end when the target is not in the list", () => {
            expect(reorderIds(list, "!a", "!nowhere", false)).toEqual(["!b", "!c", "!d", "!a"]);
            expect(reorderIds([], "!a", "!nowhere", true)).toEqual(["!a"]);
        });

        it("puts the room at the end when it is dropped on itself", () => {
            // the dragged row is taken out first, so it is no longer there to be a target
            expect(reorderIds(list, "!b", "!b", false)).toEqual(["!a", "!c", "!d", "!b"]);
        });

        it("does not change the list it was given", () => {
            reorderIds(list, "!d", "!a", false);
            expect(list).toEqual(["!a", "!b", "!c", "!d"]);
        });
    });

    describe("DM view", () => {
        it("shows every DM to begin with", () => {
            expect(getDmStarredOnly(SPACE)).toBe(false);
        });

        it("remembers the starred-only choice per space", () => {
            setDmStarredOnly(SPACE, true);

            expect(getDmStarredOnly(SPACE)).toBe(true);
            expect(getDmStarredOnly(OTHER_SPACE)).toBe(false);
        });

        it("can be switched back", () => {
            setDmStarredOnly(SPACE, true);
            setDmStarredOnly(SPACE, false);
            expect(getDmStarredOnly(SPACE)).toBe(false);
        });
    });

    describe("isFavourite", () => {
        it("is true for a room tagged as a favourite", () => {
            room.tags = { [DefaultTagID.Favourite]: { order: 0.5 } };
            expect(isFavourite(room)).toBe(true);
        });

        it("is false for a room with other tags or none", () => {
            expect(isFavourite(room)).toBe(false);
            room.tags = { [DefaultTagID.LowPriority]: { order: 0.5 } };
            expect(isFavourite(room)).toBe(false);
        });
    });

    describe("sections", () => {
        it("has the three built-in sections, each with a heading", () => {
            expect(BUILTIN_SECTIONS).toEqual([SECTION_CHANNELS, SECTION_VOICE, SECTION_DMS]);
            expect(BUILTIN_SECTIONS.map((id) => BUILTIN_LABELS[id])).toEqual([
                "Text Channels",
                "Voice Channels",
                "Direct Messages",
            ]);
        });

        it("tells user-made groups from built-in sections", () => {
            for (const id of BUILTIN_SECTIONS) expect(isCustomSection(id)).toBe(false);
            expect(isCustomSection(newGroupId())).toBe(true);
        });

        it("makes a different id for each new group", () => {
            const made = new Set(Array.from({ length: 50 }, () => newGroupId()));
            expect(made.size).toBe(50);
        });

        describe("collapsed state", () => {
            it("has nothing collapsed to begin with", () => {
                expect(getCollapsed(SPACE)).toEqual({});
            });

            it("remembers each section on its own, per space", () => {
                setCollapsed(SPACE, SECTION_VOICE, true);
                setCollapsed(SPACE, SECTION_DMS, true);
                setCollapsed(SPACE, SECTION_DMS, false);

                expect(getCollapsed(SPACE)).toEqual({ [SECTION_VOICE]: true, [SECTION_DMS]: false });
                expect(getCollapsed(OTHER_SPACE)).toEqual({});
            });

            it("starts again when what was stored cannot be read", () => {
                localStorage.setItem(`yap_sections_collapsed_${SPACE}`, "nonsense");
                expect(getCollapsed(SPACE)).toEqual({});

                setCollapsed(SPACE, SECTION_VOICE, true);
                expect(getCollapsed(SPACE)).toEqual({ [SECTION_VOICE]: true });
            });
        });

        describe("groups", () => {
            it("has none to begin with", () => {
                expect(getGroups(SPACE)).toEqual([]);
                expect(getRoomGroups(SPACE)).toEqual({});
            });

            it("remembers the groups and which room is in which, per space", () => {
                const groups = [
                    { id: "g:one", name: "Work" },
                    { id: "g:two", name: "Games" },
                ];
                setGroups(SPACE, groups);
                setRoomGroups(SPACE, { "!a": "g:one", "!b": "g:two" });

                expect(getGroups(SPACE)).toEqual(groups);
                expect(getRoomGroups(SPACE)).toEqual({ "!a": "g:one", "!b": "g:two" });
                expect(getGroups(OTHER_SPACE)).toEqual([]);
                expect(getRoomGroups(OTHER_SPACE)).toEqual({});
            });

            it("has none when what was stored cannot be read", () => {
                localStorage.setItem(`yap_groups_${SPACE}`, "{{");
                localStorage.setItem(`yap_room_groups_${SPACE}`, "{{");

                expect(getGroups(SPACE)).toEqual([]);
                expect(getRoomGroups(SPACE)).toEqual({});
            });
        });

        describe("section order", () => {
            const groups = [
                { id: "g:one", name: "Work" },
                { id: "g:two", name: "Games" },
            ];

            it("is the built-in sections when nothing was arranged", () => {
                expect(getSectionOrder(SPACE, [])).toEqual([SECTION_CHANNELS, SECTION_VOICE, SECTION_DMS]);
            });

            it("puts groups after the built-in sections until they are arranged", () => {
                expect(getSectionOrder(SPACE, groups)).toEqual([
                    SECTION_CHANNELS,
                    SECTION_VOICE,
                    SECTION_DMS,
                    "g:one",
                    "g:two",
                ]);
            });

            it("keeps the arrangement the user made", () => {
                const arranged = ["g:two", SECTION_DMS, SECTION_CHANNELS, "g:one", SECTION_VOICE];
                setSectionOrder(SPACE, arranged);

                expect(getSectionOrder(SPACE, groups)).toEqual(arranged);
                expect(getSectionOrder(OTHER_SPACE, groups)).not.toEqual(arranged);
            });

            it("drops a group that was deleted and adds one that is new", () => {
                setSectionOrder(SPACE, ["g:two", SECTION_DMS, SECTION_CHANNELS, "g:one", SECTION_VOICE]);

                const now = [
                    { id: "g:one", name: "Work" },
                    { id: "g:three", name: "Family" },
                ];
                expect(getSectionOrder(SPACE, now)).toEqual([
                    SECTION_DMS,
                    SECTION_CHANNELS,
                    "g:one",
                    SECTION_VOICE,
                    "g:three",
                ]);
            });

            it("never loses a built-in section, even from a stored order that lacks one", () => {
                setSectionOrder(SPACE, [SECTION_DMS]);
                expect(getSectionOrder(SPACE, [])).toEqual([SECTION_DMS, SECTION_CHANNELS, SECTION_VOICE]);
            });
        });
    });

    describe("isValidRoomDropTarget", () => {
        it("lets a room into any user group", () => {
            expect(isValidRoomDropTarget("g:abc", SECTION_CHANNELS)).toBe(true);
            expect(isValidRoomDropTarget("g:abc", SECTION_DMS)).toBe(true);
        });

        it("lets a room into the built-in section it belongs to", () => {
            expect(isValidRoomDropTarget(SECTION_VOICE, SECTION_VOICE)).toBe(true);
        });

        it.each([
            [SECTION_VOICE, SECTION_CHANNELS],
            [SECTION_DMS, SECTION_CHANNELS],
            [SECTION_CHANNELS, SECTION_DMS],
        ])("refuses the built-in section %s for a room that belongs to %s", (target, natural) => {
            expect(isValidRoomDropTarget(target, natural)).toBe(false);
        });
    });

    describe("computeRoomDrop", () => {
        const order = ["!a", "!b", "!c", "!d"];

        it("moves the room next to the row it is dropped on", () => {
            expect(
                computeRoomDrop({
                    order,
                    roomGroups: {},
                    draggedId: "!a",
                    naturalSection: SECTION_CHANNELS,
                    targetSection: SECTION_CHANNELS,
                    targetRoomId: "!c",
                    after: true,
                }),
            ).toEqual({ order: ["!b", "!c", "!a", "!d"], roomGroups: {} });
        });

        it("puts the room into the group of the row it is dropped on", () => {
            expect(
                computeRoomDrop({
                    order,
                    roomGroups: { "!c": "g:one" },
                    draggedId: "!a",
                    naturalSection: SECTION_CHANNELS,
                    targetSection: "g:one",
                    targetRoomId: "!c",
                    after: false,
                }),
            ).toEqual({ order: ["!b", "!a", "!c", "!d"], roomGroups: { "!a": "g:one", "!c": "g:one" } });
        });

        it("takes the room out of its group when dropped back into its own section", () => {
            expect(
                computeRoomDrop({
                    order,
                    roomGroups: { "!a": "g:one" },
                    draggedId: "!a",
                    naturalSection: SECTION_CHANNELS,
                    targetSection: SECTION_CHANNELS,
                    targetRoomId: "!d",
                    after: true,
                }),
            ).toEqual({ order: ["!b", "!c", "!d", "!a"], roomGroups: {} });
        });

        it("lands at the end of the section when dropped on its header", () => {
            expect(
                computeRoomDrop({
                    order,
                    roomGroups: { "!b": "g:one", "!c": "g:one" },
                    draggedId: "!d",
                    naturalSection: SECTION_VOICE,
                    targetSection: "g:one",
                    sectionRoomIds: ["!b", "!c"],
                }),
            ).toEqual({
                order: ["!a", "!b", "!c", "!d"],
                roomGroups: { "!b": "g:one", "!c": "g:one", "!d": "g:one" },
            });
        });

        it("keeps the order when dropped into an empty group", () => {
            expect(
                computeRoomDrop({
                    order,
                    roomGroups: {},
                    draggedId: "!b",
                    naturalSection: SECTION_CHANNELS,
                    targetSection: "g:empty",
                    sectionRoomIds: [],
                }),
            ).toEqual({ order, roomGroups: { "!b": "g:empty" } });
        });

        it("refuses a built-in section the room does not belong to and changes nothing", () => {
            const roomGroups = { "!a": "g:one" };
            expect(
                computeRoomDrop({
                    order,
                    roomGroups,
                    draggedId: "!a",
                    naturalSection: SECTION_CHANNELS,
                    targetSection: SECTION_VOICE,
                    targetRoomId: "!c",
                    after: true,
                }),
            ).toBeNull();
            expect(roomGroups).toEqual({ "!a": "g:one" });
            expect(order).toEqual(["!a", "!b", "!c", "!d"]);
        });

        it("refuses a drop of a room on itself", () => {
            expect(
                computeRoomDrop({
                    order,
                    roomGroups: {},
                    draggedId: "!a",
                    naturalSection: SECTION_CHANNELS,
                    targetSection: SECTION_CHANNELS,
                    targetRoomId: "!a",
                }),
            ).toBeNull();
        });
    });

    describe("nearestDropTarget", () => {
        const boxes = [
            { id: "first", top: 0, bottom: 30 },
            { id: "second", top: 31, bottom: 61 },
            { id: "third", top: 120, bottom: 150 },
        ];

        it("returns nothing without candidates", () => {
            expect(nearestDropTarget([], 10)).toBeNull();
        });

        it("picks the target under the pointer and the half it is in", () => {
            expect(nearestDropTarget(boxes, 5)).toEqual({ id: "first", after: false });
            expect(nearestDropTarget(boxes, 55)).toEqual({ id: "second", after: true });
        });

        it("picks the closest target for a pointer in a gap", () => {
            expect(nearestDropTarget(boxes, 30.5)).toEqual({ id: "first", after: true });
            expect(nearestDropTarget(boxes, 70)).toEqual({ id: "second", after: true });
            expect(nearestDropTarget(boxes, 110)).toEqual({ id: "third", after: false });
        });

        it("picks the last target for a pointer below everything", () => {
            expect(nearestDropTarget(boxes, 900)).toEqual({ id: "third", after: true });
        });
    });

    describe("threadLabel", () => {
        const mkThread = (body: unknown): Thread =>
            ({
                rootEvent:
                    body === null
                        ? undefined
                        : new MatrixEvent({ type: EventType.RoomMessage, content: { msgtype: "m.text", body } }),
            }) as unknown as Thread;

        it("uses the first message of the thread", () => {
            expect(threadLabel(mkThread("Who is bringing snacks?"))).toBe("Who is bringing snacks?");
        });

        it("flattens line breaks and runs of spaces into single spaces", () => {
            expect(threadLabel(mkThread("  Plans\n\nfor   the\tweekend  "))).toBe("Plans for the weekend");
        });

        it.each([
            ["an empty message", ""],
            ["a message of only spaces", "  \n "],
            ["a message with no text", undefined],
            ["a thread whose first message is not loaded", null],
        ])("says Thread for %s", (_name, body) => {
            expect(threadLabel(mkThread(body))).toBe("Thread");
        });

        const mkThreadFrom = (content: Record<string, unknown>, type: string = EventType.RoomMessage): Thread =>
            ({ rootEvent: new MatrixEvent({ type, content }) }) as unknown as Thread;

        it("drops the quoted message of a reply", () => {
            const thread = mkThreadFrom({
                "msgtype": "m.text",
                "body": "> <@bob:example.org> earlier message\n\nMy answer",
                "m.relates_to": { "m.in_reply_to": { event_id: "$earlier" } },
            });
            expect(threadLabel(thread)).toBe("My answer");
        });

        it("strips markdown marks from a plain message", () => {
            const thread = mkThreadFrom({
                msgtype: "m.text",
                body: "# Plan: **bold** and `code` with a [link](https://example.org), snake_case_name stays",
            });
            expect(threadLabel(thread)).toBe("Plan: bold and code with a link, snake_case_name stays");
        });

        it("uses the text of a formatted message, without tags, reply quote or spoilers", () => {
            const thread = mkThreadFrom({
                msgtype: "m.text",
                body: "ignored",
                format: "org.matrix.custom.html",
                formatted_body:
                    "<mx-reply><blockquote>earlier</blockquote></mx-reply>" +
                    "<strong>Bold</strong> &amp; <em>plain</em><br/>next <span data-mx-spoiler>secret</span>",
            });
            expect(threadLabel(thread)).toBe("Bold & plain next");
        });

        it.each([
            ["m.image", "Image"],
            ["m.video", "Video"],
            ["m.audio", "Audio"],
            ["m.file", "File"],
        ])("names the kind of a %s message without a caption", (msgtype, kind) => {
            expect(threadLabel(mkThreadFrom({ msgtype, body: "holiday.bin" }))).toBe(kind);
            expect(threadLabel(mkThreadFrom({ msgtype, body: "holiday.bin", filename: "holiday.bin" }))).toBe(kind);
        });

        it("uses the caption of a media message", () => {
            const thread = mkThreadFrom({ msgtype: "m.image", body: "Look at **this**", filename: "holiday.jpg" });
            expect(threadLabel(thread)).toBe("Look at this");
        });

        it("names a sticker", () => {
            expect(threadLabel(mkThreadFrom({ body: "party parrot" }, EventType.Sticker))).toBe("Sticker");
        });

        it("says so when the first message cannot be decrypted", () => {
            const undecrypted = mkThreadFrom({ algorithm: "m.megolm.v1.aes-sha2" }, EventType.RoomMessageEncrypted);
            expect(threadLabel(undecrypted)).toBe("Encrypted message");

            const failed = mkThreadFrom({ msgtype: "m.bad.encrypted", body: "** Unable to decrypt **" });
            vi.spyOn(failed.rootEvent!, "isDecryptionFailure").mockReturnValue(true);
            expect(threadLabel(failed)).toBe("Encrypted message");
        });
    });
});
