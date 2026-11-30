/*
Copyright 2024 New Vector Ltd.
Copyright 2022 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen } from "test-utils-rtl";
import {
    Room,
    type MatrixClient,
    type IEvent,
    MatrixEvent,
    EventType,
    SearchResult,
    type ISearchResults,
} from "matrix-js-sdk/src/matrix";

import { clientAndSDKContextRenderOptions, stubClient, TestSDKContext } from "test-utils";
import { blapMatchesFilter, RoomSearchView } from "./RoomSearchView";
import MatrixClientContext from "../../contexts/MatrixClientContext";
import { MatrixClientPeg } from "../../MatrixClientPeg";
import { type BlapSearchFilter, searchPagination, SearchScope } from "../../Searching";
import SettingsStore from "../../settings/SettingsStore.ts";
import { SettingLevel } from "../../settings/SettingLevel.ts";
import type * as Searching from "../../Searching";

vi.mock("../../Searching", async () => ({
    searchPagination: vi.fn(),
    SearchScope: (await vi.importActual<typeof Searching>("../../Searching")).SearchScope,
}));

describe("<RoomSearchView/>", () => {
    const eventMapper = (obj: Partial<IEvent>) => new MatrixEvent(obj);
    let client: MatrixClient;
    let sdkContext: TestSDKContext;
    let room: Room;

    beforeEach(async () => {
        stubClient();
        client = MatrixClientPeg.safeGet();
        sdkContext = new TestSDKContext();
        client.supportsThreads = vi.fn().mockReturnValue(true);
        room = new Room("!room:server", client, client.getSafeUserId());
        vi.mocked(client.getRoom).mockReturnValue(room);

        vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(100);
    });

    afterEach(async () => {
        vi.restoreAllMocks();
    });

    it("should show a spinner before the promise resolves", async () => {
        const deferred = Promise.withResolvers<ISearchResults>();

        render(
            <RoomSearchView
                inProgress={true}
                term="search term"
                scope={SearchScope.All}
                promise={deferred.promise}
                className="someClass"
                onUpdate={vi.fn()}
            />,
        );

        await expect(screen.findByTestId("messagePanelSearchSpinner")).resolves.toBeVisible();
    });

    it("should render results when the promise resolves", async () => {
        render(
            <RoomSearchView
                inProgress={false}
                term="search term"
                scope={SearchScope.All}
                promise={Promise.resolve<ISearchResults>({
                    results: [
                        SearchResult.fromJson(
                            {
                                rank: 1,
                                result: {
                                    room_id: room.roomId,
                                    event_id: "$2",
                                    sender: client.getSafeUserId(),
                                    origin_server_ts: 1,
                                    content: { body: "Foo Test Bar", msgtype: "m.text" },
                                    type: EventType.RoomMessage,
                                },
                                context: {
                                    profile_info: {},
                                    events_before: [
                                        {
                                            room_id: room.roomId,
                                            event_id: "$1",
                                            sender: client.getSafeUserId(),
                                            origin_server_ts: 1,
                                            content: { body: "Before", msgtype: "m.text" },
                                            type: EventType.RoomMessage,
                                        },
                                    ],
                                    events_after: [
                                        {
                                            room_id: room.roomId,
                                            event_id: "$3",
                                            sender: client.getSafeUserId(),
                                            origin_server_ts: 1,
                                            content: { body: "After", msgtype: "m.text" },
                                            type: EventType.RoomMessage,
                                        },
                                    ],
                                },
                            },
                            eventMapper,
                        ),
                    ],
                    highlights: [],
                    count: 1,
                })}
                className="someClass"
                onUpdate={vi.fn()}
            />,
            clientAndSDKContextRenderOptions(client, sdkContext),
        );

        await expect(screen.findByText("Before")).resolves.toBeVisible();
        await expect(screen.findByText("Foo Test Bar")).resolves.toBeVisible();
        await expect(screen.findByText("After")).resolves.toBeVisible();
    });

    it("should highlight words correctly", async () => {
        render(
            <RoomSearchView
                inProgress={false}
                term="search term"
                scope={SearchScope.Room}
                promise={Promise.resolve<ISearchResults>({
                    results: [
                        SearchResult.fromJson(
                            {
                                rank: 1,
                                result: {
                                    room_id: room.roomId,
                                    event_id: "$2",
                                    sender: client.getSafeUserId(),
                                    origin_server_ts: 1,
                                    content: { body: "Foo Test Bar", msgtype: "m.text" },
                                    type: EventType.RoomMessage,
                                },
                                context: {
                                    profile_info: {},
                                    events_before: [],
                                    events_after: [],
                                },
                            },
                            eventMapper,
                        ),
                    ],
                    highlights: ["test"],
                    count: 1,
                })}
                className="someClass"
                onUpdate={vi.fn()}
            />,
            clientAndSDKContextRenderOptions(client, sdkContext),
        );

        const text = await screen.findByText("Test");
        expect(text).toHaveClass("mx_EventTile_searchHighlight");
    });

    it("should show spinner above results when backpaginating", async () => {
        const searchResults: ISearchResults = {
            results: [
                SearchResult.fromJson(
                    {
                        rank: 1,
                        result: {
                            room_id: room.roomId,
                            event_id: "$2",
                            sender: client.getSafeUserId(),
                            origin_server_ts: 1,
                            content: { body: "Foo Test Bar", msgtype: "m.text" },
                            type: EventType.RoomMessage,
                        },
                        context: {
                            profile_info: {},
                            events_before: [],
                            events_after: [],
                        },
                    },
                    eventMapper,
                ),
            ],
            highlights: ["test"],
            next_batch: "next_batch",
            count: 2,
        };

        vi.mocked(searchPagination).mockResolvedValue({
            ...searchResults,
            results: [
                ...searchResults.results,
                SearchResult.fromJson(
                    {
                        rank: 1,
                        result: {
                            room_id: room.roomId,
                            event_id: "$4",
                            sender: client.getSafeUserId(),
                            origin_server_ts: 4,
                            content: { body: "Potato", msgtype: "m.text" },
                            type: EventType.RoomMessage,
                        },
                        context: {
                            profile_info: {},
                            events_before: [],
                            events_after: [],
                        },
                    },
                    eventMapper,
                ),
            ],
            next_batch: undefined,
        });
        const onUpdate = vi.fn();

        const { rerender } = render(
            <RoomSearchView
                inProgress={true}
                term="search term"
                scope={SearchScope.All}
                promise={Promise.resolve(searchResults)}
                className="someClass"
                onUpdate={onUpdate}
            />,
            clientAndSDKContextRenderOptions(client, sdkContext),
        );

        await screen.findByRole("progressbar");
        await screen.findByText("Potato");
        expect(onUpdate).toHaveBeenCalledWith(false, expect.objectContaining({}), null);

        rerender(
            <RoomSearchView
                inProgress={false}
                term="search term"
                scope={SearchScope.All}
                promise={Promise.resolve(searchResults)}
                className="someClass"
                onUpdate={vi.fn()}
            />,
        );

        expect(screen.queryByRole("progressbar")).toBeFalsy();
    });

    // oxlint-disable-next-line vitest/expect-expect
    it("should handle resolutions after unmounting sanely", async () => {
        const deferred = Promise.withResolvers<ISearchResults>();

        const { unmount } = render(
            <MatrixClientContext.Provider value={client}>
                <RoomSearchView
                    inProgress={false}
                    term="search term"
                    scope={SearchScope.All}
                    promise={deferred.promise}
                    className="someClass"
                    onUpdate={vi.fn()}
                />
            </MatrixClientContext.Provider>,
        );

        unmount();
        deferred.resolve({
            results: [],
            highlights: [],
        });
    });

    // oxlint-disable-next-line vitest/expect-expect
    it("should handle rejections after unmounting sanely", async () => {
        const deferred = Promise.withResolvers<ISearchResults>();

        const { unmount } = render(
            <MatrixClientContext.Provider value={client}>
                <RoomSearchView
                    inProgress={false}
                    term="search term"
                    scope={SearchScope.All}
                    promise={deferred.promise}
                    className="someClass"
                    onUpdate={vi.fn()}
                />
            </MatrixClientContext.Provider>,
        );

        unmount();
        deferred.reject({
            results: [],
            highlights: [],
        });
    });

    it("report error if one is encountered", async () => {
        const onUpdate = vi.fn();
        const deferred = Promise.withResolvers<ISearchResults>();

        render(
            <MatrixClientContext.Provider value={client}>
                <RoomSearchView
                    inProgress={false}
                    term="search term"
                    scope={SearchScope.All}
                    promise={deferred.promise}
                    className="someClass"
                    onUpdate={onUpdate}
                />
            </MatrixClientContext.Provider>,
        );
        deferred.reject("Some error");
        try {
            // Wait for RoomSearchView to process the promise
            await deferred.promise;
        } catch {}

        expect(onUpdate).toHaveBeenCalledWith(false, null, "Some error");
        expect(onUpdate).toHaveBeenCalledTimes(2);
    });

    it("does not report an aborted search as an error", async () => {
        const onUpdate = vi.fn();
        const deferred = Promise.withResolvers<ISearchResults>();

        render(
            <MatrixClientContext.Provider value={client}>
                <RoomSearchView
                    inProgress={false}
                    term="search term"
                    scope={SearchScope.All}
                    promise={deferred.promise}
                    className="someClass"
                    onUpdate={onUpdate}
                />
            </MatrixClientContext.Provider>,
        );
        // What fetch rejects with when RoomView aborts the search to open one of its results.
        deferred.reject(new DOMException("signal is aborted without reason", "AbortError"));
        try {
            // Wait for RoomSearchView to process the promise
            await deferred.promise;
        } catch {}

        expect(onUpdate).toHaveBeenCalledTimes(1);
        expect(onUpdate).toHaveBeenCalledWith(true, null, null);
    });

    it("should combine search results when the query is present in multiple sucessive messages", async () => {
        const searchResults: ISearchResults = {
            results: [
                SearchResult.fromJson(
                    {
                        rank: 1,
                        result: {
                            room_id: room.roomId,
                            event_id: "$4",
                            sender: client.getUserId() ?? "",
                            origin_server_ts: 1,
                            content: { body: "Foo2", msgtype: "m.text" },
                            type: EventType.RoomMessage,
                        },
                        context: {
                            profile_info: {},
                            events_before: [
                                {
                                    room_id: room.roomId,
                                    event_id: "$3",
                                    sender: client.getUserId() ?? "",
                                    origin_server_ts: 1,
                                    content: { body: "Between", msgtype: "m.text" },
                                    type: EventType.RoomMessage,
                                },
                            ],
                            events_after: [
                                {
                                    room_id: room.roomId,
                                    event_id: "$5",
                                    sender: client.getUserId() ?? "",
                                    origin_server_ts: 1,
                                    content: { body: "After", msgtype: "m.text" },
                                    type: EventType.RoomMessage,
                                },
                            ],
                        },
                    },
                    eventMapper,
                ),
                SearchResult.fromJson(
                    {
                        rank: 1,
                        result: {
                            room_id: room.roomId,
                            event_id: "$2",
                            sender: client.getUserId() ?? "",
                            origin_server_ts: 1,
                            content: { body: "Foo", msgtype: "m.text" },
                            type: EventType.RoomMessage,
                        },
                        context: {
                            profile_info: {},
                            events_before: [
                                {
                                    room_id: room.roomId,
                                    event_id: "$1",
                                    sender: client.getUserId() ?? "",
                                    origin_server_ts: 1,
                                    content: { body: "Before", msgtype: "m.text" },
                                    type: EventType.RoomMessage,
                                },
                            ],
                            events_after: [
                                {
                                    room_id: room.roomId,
                                    event_id: "$3",
                                    sender: client.getUserId() ?? "",
                                    origin_server_ts: 1,
                                    content: { body: "Between", msgtype: "m.text" },
                                    type: EventType.RoomMessage,
                                },
                            ],
                        },
                    },
                    eventMapper,
                ),
            ],
            highlights: [],
            next_batch: "",
            count: 1,
        };

        render(
            <RoomSearchView
                inProgress={false}
                term="search term"
                scope={SearchScope.All}
                promise={Promise.resolve(searchResults)}
                className="someClass"
                onUpdate={vi.fn()}
            />,
            clientAndSDKContextRenderOptions(client, sdkContext),
        );

        const beforeNode = await screen.findByText("Before");
        const fooNode = await screen.findByText("Foo");
        const betweenNode = await screen.findByText("Between");
        const foo2Node = await screen.findByText("Foo2");
        const afterNode = await screen.findByText("After");

        expect((await screen.findAllByText("Between")).length).toBe(1);

        expect(beforeNode.compareDocumentPosition(fooNode) == Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(fooNode.compareDocumentPosition(betweenNode) == Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(betweenNode.compareDocumentPosition(foo2Node) == Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(foo2Node.compareDocumentPosition(afterNode) == Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it("should pass appropriate permalink creator for all rooms search", async () => {
        await SettingsStore.setValue("alwaysShowTimestamps", null, SettingLevel.DEVICE, true);
        const room2 = new Room("!room2:server", client, client.getSafeUserId());
        const room3 = new Room("!room3:server", client, client.getSafeUserId());
        vi.mocked(client.getRoom).mockImplementation(
            (roomId) => [room, room2, room3].find((r) => r.roomId === roomId) ?? null,
        );

        render(
            <RoomSearchView
                inProgress={false}
                term="search term"
                scope={SearchScope.All}
                promise={Promise.resolve<ISearchResults>({
                    results: [
                        SearchResult.fromJson(
                            {
                                rank: 1,
                                result: {
                                    room_id: room.roomId,
                                    event_id: "$2",
                                    sender: client.getSafeUserId(),
                                    origin_server_ts: 1,
                                    content: { body: "Room 1", msgtype: "m.text" },
                                    type: EventType.RoomMessage,
                                },
                                context: {
                                    profile_info: {},
                                    events_before: [],
                                    events_after: [],
                                },
                            },
                            eventMapper,
                        ),
                        SearchResult.fromJson(
                            {
                                rank: 2,
                                result: {
                                    room_id: room2.roomId,
                                    event_id: "$22",
                                    sender: client.getSafeUserId(),
                                    origin_server_ts: 1,
                                    content: { body: "Room 2", msgtype: "m.text" },
                                    type: EventType.RoomMessage,
                                },
                                context: {
                                    profile_info: {},
                                    events_before: [],
                                    events_after: [],
                                },
                            },
                            eventMapper,
                        ),
                        SearchResult.fromJson(
                            {
                                rank: 2,
                                result: {
                                    room_id: room2.roomId,
                                    event_id: "$23",
                                    sender: client.getSafeUserId(),
                                    origin_server_ts: 2,
                                    content: { body: "Room 2 message 2", msgtype: "m.text" },
                                    type: EventType.RoomMessage,
                                },
                                context: {
                                    profile_info: {},
                                    events_before: [],
                                    events_after: [],
                                },
                            },
                            eventMapper,
                        ),
                        SearchResult.fromJson(
                            {
                                rank: 3,
                                result: {
                                    room_id: room3.roomId,
                                    event_id: "$32",
                                    sender: client.getSafeUserId(),
                                    origin_server_ts: 1,
                                    content: { body: "Room 3", msgtype: "m.text" },
                                    type: EventType.RoomMessage,
                                },
                                context: {
                                    profile_info: {},
                                    events_before: [],
                                    events_after: [],
                                },
                            },
                            eventMapper,
                        ),
                    ],
                    highlights: [],
                    count: 1,
                })}
                className="someClass"
                onUpdate={vi.fn()}
            />,
            clientAndSDKContextRenderOptions(client, sdkContext),
        );

        const event1 = await screen.findByText("Room 1");
        expect(event1.closest(".mx_EventTile_line")!.querySelector("a")).toHaveAttribute(
            "href",
            `https://matrix.to/#/${room.roomId}/$2`,
        );

        const event2 = await screen.findByText("Room 2");
        expect(event2.closest(".mx_EventTile_line")!.querySelector("a")).toHaveAttribute(
            "href",
            `https://matrix.to/#/${room2.roomId}/$22`,
        );

        const event2Message2 = await screen.findByText("Room 2 message 2");
        expect(event2Message2.closest(".mx_EventTile_line")!.querySelector("a")).toHaveAttribute(
            "href",
            `https://matrix.to/#/${room2.roomId}/$23`,
        );

        const event3 = await screen.findByText("Room 3");
        expect(event3.closest(".mx_EventTile_line")!.querySelector("a")).toHaveAttribute(
            "href",
            `https://matrix.to/#/${room3.roomId}/$32`,
        );
    });

    // Blap: the Text / Images / Links tabs narrow the results on the client
    describe("filter tabs", () => {
        const mkResult = (eventId: string, type: string, content: Record<string, unknown>): SearchResult =>
            SearchResult.fromJson(
                {
                    rank: 1,
                    result: {
                        room_id: room.roomId,
                        event_id: eventId,
                        sender: client.getSafeUserId(),
                        origin_server_ts: 1,
                        content,
                        type,
                    },
                    context: { profile_info: {}, events_before: [], events_after: [] },
                },
                eventMapper,
            );

        const renderWithFilter = (blapFilter?: BlapSearchFilter): ReturnType<typeof render> =>
            render(
                <RoomSearchView
                    inProgress={false}
                    term="cat"
                    scope={SearchScope.All}
                    blapFilter={blapFilter}
                    promise={Promise.resolve<ISearchResults>({
                        results: [
                            mkResult("$text", EventType.RoomMessage, { body: "plain cat words", msgtype: "m.text" }),
                            mkResult("$image", EventType.RoomMessage, {
                                body: "cat.png",
                                msgtype: "m.image",
                                url: "mxc://server/cat",
                            }),
                            mkResult("$video", EventType.RoomMessage, {
                                body: "cat.mp4",
                                msgtype: "m.video",
                                url: "mxc://server/catvideo",
                            }),
                            mkResult("$sticker", EventType.Sticker, {
                                body: "cat sticker",
                                url: "mxc://server/sticker",
                            }),
                            mkResult("$file", EventType.RoomMessage, {
                                body: "cat.pdf",
                                msgtype: "m.file",
                                url: "mxc://server/pdf",
                            }),
                        ],
                        highlights: [],
                        count: 5,
                    })}
                    className="someClass"
                    onUpdate={vi.fn()}
                />,
                clientAndSDKContextRenderOptions(client, sdkContext),
            );

        /** Wait for exactly these results (by event id, in any order) to be on screen. */
        const expectResults = (container: HTMLElement, expected: string[]): Promise<void> =>
            vi.waitFor(() =>
                expect(
                    Array.from(container.querySelectorAll("[data-event-id]"))
                        .map((tile) => tile.getAttribute("data-event-id")!)
                        .sort(),
                ).toEqual([...expected].sort()),
            );

        it("shows every result when no tab is given", async () => {
            const { container } = renderWithFilter(undefined);
            await expectResults(container, ["$file", "$image", "$sticker", "$text", "$video"]);
        });

        it("keeps everything but pictures, videos and stickers on the Text tab", async () => {
            const { container } = renderWithFilter("text");
            await expectResults(container, ["$file", "$text"]);
            expect(container.querySelector(".mx_RoomView_searchResultsPanel")).not.toHaveClass(
                "mx_BlapSearchImagesGrid",
            );
        });

        it("keeps only pictures, videos and stickers on the Images tab, laid out as a grid", async () => {
            const { container } = renderWithFilter("images");
            await expectResults(container, ["$image", "$sticker", "$video"]);
            expect(container.querySelector(".mx_RoomView_searchResultsPanel")).toHaveClass("mx_BlapSearchImagesGrid");
        });

        it("shows nothing on the Links tab when no result has a link", async () => {
            const { container } = renderWithFilter("links");
            // let the results arrive before concluding that none are shown
            await screen.findByRole("list");
            await expectResults(container, []);
        });

        describe("when a message and a picture next to each other both match", () => {
            type RawEvent = Parameters<typeof SearchResult.fromJson>[0]["result"];
            const event = (eventId: string, content: Record<string, unknown>): RawEvent => ({
                room_id: room.roomId,
                event_id: eventId,
                sender: client.getSafeUserId(),
                origin_server_ts: 1,
                content,
                type: EventType.RoomMessage,
            });

            // Newest first, as the server returns them. The two neighbours share the message between them as
            // context, which is what makes the results list merge them into one tile.
            const renderNeighbours = (blapFilter?: BlapSearchFilter): ReturnType<typeof render> => {
                const text = event("$words", { body: "cat words", msgtype: "m.text" });
                const image = event("$picture", { body: "cat.png", msgtype: "m.image", url: "mxc://server/cat" });
                const between = event("$between", { body: "something else", msgtype: "m.text" });
                const earlier = event("$earlier", { body: "an earlier cat", msgtype: "m.text" });
                return render(
                    <RoomSearchView
                        inProgress={false}
                        term="cat"
                        scope={SearchScope.Room}
                        blapFilter={blapFilter}
                        promise={Promise.resolve<ISearchResults>({
                            results: [
                                SearchResult.fromJson(
                                    {
                                        rank: 1,
                                        result: image,
                                        context: { profile_info: {}, events_before: [between], events_after: [] },
                                    },
                                    eventMapper,
                                ),
                                SearchResult.fromJson(
                                    {
                                        rank: 1,
                                        result: text,
                                        context: { profile_info: {}, events_before: [], events_after: [between] },
                                    },
                                    eventMapper,
                                ),
                                SearchResult.fromJson(
                                    {
                                        rank: 1,
                                        result: earlier,
                                        context: { profile_info: {}, events_before: [], events_after: [] },
                                    },
                                    eventMapper,
                                ),
                            ],
                            highlights: [],
                            count: 3,
                        })}
                        className="someClass"
                        onUpdate={vi.fn()}
                    />,
                    clientAndSDKContextRenderOptions(client, sdkContext),
                );
            };

            /** The event ids on screen, one list per result tile. */
            const tiles = (container: HTMLElement): string[][] =>
                Array.from(container.querySelectorAll("li[data-scroll-tokens] > ol")).map((tile) =>
                    Array.from(tile.querySelectorAll("[data-event-id]")).map((ev) => ev.getAttribute("data-event-id")!),
                );

            it("merges them into one tile when no tab is given", async () => {
                const { container } = renderNeighbours(undefined);
                await vi.waitFor(() =>
                    expect(tiles(container)).toEqual([["$earlier"], ["$words", "$between", "$picture"]]),
                );
            });

            it("still shows the message on the Text tab", async () => {
                const { container } = renderNeighbours("text");
                await vi.waitFor(() => expect(tiles(container)).toEqual([["$earlier"], ["$words", "$between"]]));
            });

            it("shows only the picture's own result on the Images tab", async () => {
                const { container } = renderNeighbours("images");
                await vi.waitFor(() => expect(tiles(container)).toEqual([["$between", "$picture"]]));
            });
        });
    });
});

// Blap: which tab a search result belongs under
describe("blapMatchesFilter", () => {
    const mkEvent = (type: string, content: Record<string, unknown>): MatrixEvent =>
        new MatrixEvent({ type, content, event_id: "$event", room_id: "!room:server" });
    const message = (body: unknown, msgtype = "m.text"): MatrixEvent =>
        mkEvent(EventType.RoomMessage, { body, msgtype });

    it.each([
        ["a picture", message("cat.png", "m.image")],
        ["a video", message("cat.mp4", "m.video")],
        ["a sticker", mkEvent(EventType.Sticker, { body: "cat" })],
        // media stays media even when its name or caption has a link in it
        ["a picture captioned with a link", message("from https://example.org", "m.image")],
    ])("puts %s under Images only", (_name, event) => {
        expect(blapMatchesFilter(event, "images")).toBe(true);
        expect(blapMatchesFilter(event, "text")).toBe(false);
        expect(blapMatchesFilter(event, "links")).toBe(false);
    });

    it.each([
        ["an https link", "see https://example.org/cat here"],
        ["an http link", "http://example.org"],
        ["a www address", "try www.example.org"],
        ["a link in capitals", "HTTPS://EXAMPLE.ORG"],
        ["a link after a line break", "first line\nhttps://example.org"],
        ["a link in brackets", "(https://example.org)"],
    ])("puts a message with %s under Links and Text", (_name, body) => {
        const event = message(body);
        expect(blapMatchesFilter(event, "links")).toBe(true);
        expect(blapMatchesFilter(event, "text")).toBe(true);
        expect(blapMatchesFilter(event, "images")).toBe(false);
    });

    it.each([
        ["plain words", "plain cat words"],
        ["a bare domain", "example.org is nice"],
        ["the word http", "http is a protocol"],
        ["an address with no www", "mail me at cat@example.org"],
        ["a scheme glued to a word", "nothttps://example.org"],
        ["no body at all", undefined],
    ])("puts a message with %s under Text only", (_name, body) => {
        const event = message(body);
        expect(blapMatchesFilter(event, "text")).toBe(true);
        expect(blapMatchesFilter(event, "links")).toBe(false);
        expect(blapMatchesFilter(event, "images")).toBe(false);
    });

    it.each([
        ["a file", "m.file"],
        ["audio", "m.audio"],
    ])("treats %s as text, not as an image", (_name, msgtype) => {
        const event = message("recording.ogg", msgtype);
        expect(blapMatchesFilter(event, "text")).toBe(true);
        expect(blapMatchesFilter(event, "images")).toBe(false);
    });
});
