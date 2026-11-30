/*
Copyright 2024 New Vector Ltd.
Copyright 2024 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "test-utils-rtl";
import userEvent from "@testing-library/user-event";

import RoomSearchAuxPanel from "./RoomSearchAuxPanel";
import { type SearchInfo, SearchScope } from "../../../Searching";

describe("RoomSearchAuxPanel", () => {
    it("should render the count of results", () => {
        render(
            <RoomSearchAuxPanel
                searchInfo={{
                    searchId: 1234,
                    count: 5,
                    term: "abcd",
                    scope: SearchScope.Room,
                    promise: new Promise(() => {}),
                }}
                isRoomEncrypted={false}
                onSearchScopeChange={vi.fn()}
                onBlapSearchFilterChange={vi.fn()}
                onCancelClick={vi.fn()}
            />,
        );

        expect(screen.getByText("5 results found for", { exact: false })).toHaveTextContent(
            "5 results found for “abcd”",
        );
    });

    it("should allow the user to toggle to all rooms search", async () => {
        const onSearchScopeChange = vi.fn();

        render(
            <RoomSearchAuxPanel
                isRoomEncrypted={false}
                onSearchScopeChange={onSearchScopeChange}
                onBlapSearchFilterChange={vi.fn()}
                onCancelClick={vi.fn()}
            />,
        );

        screen.getByText("Search all rooms").click();
        expect(onSearchScopeChange).toHaveBeenCalledWith(SearchScope.All);
    });

    it("should allow the user to toggle back to room-specific search", async () => {
        const onSearchScopeChange = vi.fn();

        render(
            <RoomSearchAuxPanel
                searchInfo={{
                    searchId: 1234,
                    term: "abcd",
                    scope: SearchScope.All,
                    promise: new Promise(() => {}),
                }}
                isRoomEncrypted={false}
                onSearchScopeChange={onSearchScopeChange}
                onBlapSearchFilterChange={vi.fn()}
                onCancelClick={vi.fn()}
            />,
        );

        screen.getByText("Search this room").click();
        expect(onSearchScopeChange).toHaveBeenCalledWith(SearchScope.Room);
    });

    it("should allow the user to cancel a search", async () => {
        const onCancelClick = vi.fn();

        render(
            <RoomSearchAuxPanel
                isRoomEncrypted={false}
                onSearchScopeChange={vi.fn()}
                onBlapSearchFilterChange={vi.fn()}
                onCancelClick={onCancelClick}
            />,
        );

        screen.getByRole("button", { name: "Cancel" }).click();
        expect(onCancelClick).toHaveBeenCalled();
    });

    // Blap: Text / Images / Links tabs over the results
    describe("filter tabs", () => {
        const renderPanel = (
            searchInfo: Partial<SearchInfo> = {},
            onBlapSearchFilterChange = vi.fn(),
        ): ReturnType<typeof render> =>
            render(
                <RoomSearchAuxPanel
                    searchInfo={{
                        searchId: 1234,
                        term: "",
                        scope: SearchScope.Room,
                        promise: new Promise(() => {}),
                        ...searchInfo,
                    }}
                    isRoomEncrypted={false}
                    onSearchScopeChange={vi.fn()}
                    onBlapSearchFilterChange={onBlapSearchFilterChange}
                    onCancelClick={vi.fn()}
                />,
            );
        const selectedTabs = (): string[] =>
            screen
                .getAllByRole("tab")
                .filter((tab) => tab.getAttribute("aria-selected") === "true")
                .map((tab) => tab.textContent!);

        it("offers Text, Images and Links, with Text selected to begin with", () => {
            renderPanel();

            expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Text", "Images", "Links"]);
            expect(selectedTabs()).toEqual(["Text"]);
        });

        it.each([
            ["images", "Images"],
            ["links", "Links"],
            ["text", "Text"],
        ] as const)("marks the %s tab as selected", (blapFilter, label) => {
            renderPanel({ blapFilter });
            expect(selectedTabs()).toEqual([label]);
        });

        it.each([
            ["Images", "images"],
            ["Links", "links"],
            ["Text", "text"],
        ])("asks for the %s filter when its tab is clicked", async (label, filter) => {
            const onBlapSearchFilterChange = vi.fn();
            renderPanel({}, onBlapSearchFilterChange);

            await userEvent.click(screen.getByRole("tab", { name: label }));

            expect(onBlapSearchFilterChange).toHaveBeenCalledWith(filter);
        });

        it.each([
            ["text", "Type to search…"],
            ["images", "Browsing images"],
            ["links", "Browsing links"],
        ] as const)("with an empty search box on the %s tab, says %j", (blapFilter, text) => {
            // browsing: `term` holds the stand-in query, the user typed nothing
            renderPanel({ blapFilter, blapUserTerm: "", term: "jpg OR png", count: 12 });

            expect(screen.getByText(text)).toBeInTheDocument();
            expect(screen.queryByText("results found for", { exact: false })).toBeNull();
        });

        it("shows what the user typed, not the query that was sent", () => {
            renderPanel({ blapFilter: "images", blapUserTerm: "holiday", term: "holiday", count: 3 });

            expect(screen.getByText("3 results found for", { exact: false })).toHaveTextContent(
                "3 results found for “holiday”",
            );
        });
    });
});
