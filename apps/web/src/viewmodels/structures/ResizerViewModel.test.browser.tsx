/*
Copyright 2026 Blap contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// Whether the panel is open is decided by react-resizable-panels from real layout, which happy-dom
// does not have, so these run in a browser.

import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "test-utils-rtl";
import { userEvent } from "vitest/browser";
import { TooltipProvider } from "@vector-im/compound-web";
import {
    GroupView,
    I18nApi,
    I18nContext,
    LeftResizablePanelView,
    MockViewModel,
    Panel,
    RoomListHeaderView,
    type RoomListHeaderViewModel,
    type RoomListHeaderViewSnapshot,
    SeparatorView,
} from "@element-hq/web-shared-components";

import { ResizerViewModel } from "./ResizerViewModel";
import SettingsStore from "../../settings/SettingsStore";
import defaultDispatcher from "../../dispatcher/dispatcher";
import { Action } from "../../dispatcher/actions";

// Webpack provides `process`, which some dependencies read as they load.
vi.hoisted(() => {
    Object.assign(globalThis, { process: { env: {} } });
});

const headerSnapshot: RoomListHeaderViewSnapshot = {
    title: "A space with quite a long name",
    displaySpaceMenu: true,
    canCreateRoom: true,
    canCreateVideoRoom: true,
    canInviteInSpace: true,
    canAccessSpaceSettings: true,
    activeSortOption: "recent",
    isMessagePreviewEnabled: false,
    areSectionsEnabled: true,
    collapseSections: "collapse",
    displaySectionReleaseAnnouncement: false,
};

const i18n = new I18nApi();

describe("the left panel", () => {
    let vm: ResizerViewModel;

    beforeEach(() => {
        vm = new ResizerViewModel();
        const headerVm = Object.assign(new MockViewModel(headerSnapshot), {
            collapsePanel: () => defaultDispatcher.fire(Action.CollapseLeftPanel),
        }) as unknown as RoomListHeaderViewModel;

        render(
            <I18nContext.Provider value={i18n}>
                <TooltipProvider>
                    <div style={{ width: 900, height: 600 }}>
                        <GroupView vm={vm}>
                            <LeftResizablePanelView vm={vm} minSize="200px" maxSize="370px" defaultSize="370px">
                                <div data-testid="left">
                                    <RoomListHeaderView vm={headerVm} />
                                </div>
                            </LeftResizablePanelView>
                            <SeparatorView vm={vm} />
                            <Panel>Room</Panel>
                        </GroupView>
                    </div>
                </TooltipProvider>
            </I18nContext.Provider>,
        );
    });

    afterEach(() => {
        cleanup();
        vm.dispose();
        localStorage.clear();
        SettingsStore.reset();
    });

    const panelWidth = (): number => document.getElementById("left-panel")!.getBoundingClientRect().width;
    const separator = (): HTMLElement => document.querySelector<HTMLElement>("[data-separator-type]")!;
    const collapseButton = (): HTMLElement =>
        [...document.querySelectorAll<HTMLElement>("[data-testid=room-list-header] button")].at(-1)!;

    it("collapses from its button and comes back at the same width from the bar", async () => {
        await expect.poll(panelWidth).toBe(370);

        await userEvent.click(collapseButton());
        await expect.poll(panelWidth).toBe(0);
        await expect.poll(() => separator().dataset.separatorType).toBe("bar");
        expect(SettingsStore.getValue("RoomList.isPanelCollapsed")).toBe(true);

        await userEvent.click(separator());
        await expect.poll(panelWidth).toBe(370);
    });
});
