/*
Copyright 2026 Blap contributors

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// @vitest-environment happy-dom

import { describe, expect, it } from "vitest";

import { SettingLevel } from "../settings/SettingLevel";
import { type SettingKey, SETTINGS } from "../settings/Settings";
import SettingsStore from "../settings/SettingsStore";
import { BLAP_SETTING_TEXT } from "./BlapSettingHelp";

const entries = Object.entries(BLAP_SETTING_TEXT) as [SettingKey, { label?: string; why?: string }][];

describe("BLAP_SETTING_TEXT", () => {
    // The text is keyed by setting name, away from Settings.tsx. If upstream renames or removes a
    // setting, its entry here silently stops applying; this is what notices.
    it.each(entries.map(([name]) => name))("%s is a setting that exists", (name) => {
        expect(SETTINGS[name]).toBeDefined();
    });

    it.each(entries)("%s says something", (_name, text) => {
        expect(text.label || text.why).toBeTruthy();
        if (text.label !== undefined) expect(text.label.trim()).not.toBe("");
        if (text.why !== undefined) expect(text.why.trim()).not.toBe("");
    });

    it.each(entries.filter(([, text]) => text.label))("%s's label has something to replace", (name) => {
        // getDisplayName returns nothing at all for a setting with no upstream name, so a
        // Blap label on one would never be seen
        expect(SETTINGS[name].displayName).toBeTruthy();
    });
});

describe("SettingsStore with Blap's wording", () => {
    describe("getDisplayName", () => {
        it("uses Blap's label where there is one", () => {
            expect(SettingsStore.getDisplayName("alwaysShowTimestamps")).toBe("Always show the time");
        });

        it.each([SettingLevel.DEVICE, SettingLevel.ACCOUNT, SettingLevel.CONFIG, SettingLevel.DEFAULT])(
            "uses Blap's label at the %s level",
            (level) => {
                expect(SettingsStore.getDisplayName("showJoinLeaves", level)).toBe("Show joins and leaves");
            },
        );

        it.each([SettingLevel.ROOM, SettingLevel.ROOM_ACCOUNT, SettingLevel.ROOM_DEVICE])(
            "keeps upstream's label at the %s level, where it speaks about one room",
            (level) => {
                const label = SettingsStore.getDisplayName("showJoinLeaves", level);
                expect(label).toBeTruthy();
                expect(label).not.toBe("Show joins and leaves");
            },
        );

        it("keeps upstream's label where Blap has only a description", () => {
            expect(BLAP_SETTING_TEXT["sendReadReceipts"].label).toBeUndefined();
            expect(SettingsStore.getDisplayName("sendReadReceipts")).toBe("Send read receipts");
        });

        it("keeps upstream's label for a setting Blap says nothing about", () => {
            expect(BLAP_SETTING_TEXT["showHiddenEventsInTimeline"]).toBeUndefined();
            expect(SettingsStore.getDisplayName("showHiddenEventsInTimeline")).toBe("Show hidden events in timeline");
        });

        it("still has no name for a setting upstream gives none", () => {
            // Blap's own setting: its label is given where the switch is drawn
            expect(SettingsStore.getDisplayName("blapJoinCameraOff")).toBeNull();
        });
    });

    describe("getDescription", () => {
        it("uses Blap's line where upstream has no description", () => {
            expect(SettingsStore.getDescription("showTwelveHourTimestamps")).toBe(
                "Shows times as 2:30 pm instead of 14:30.",
            );
        });

        it("keeps upstream's description where it has one", () => {
            expect(SETTINGS["MessageComposerInput.useMarkdown"].description).toBeTruthy();
            const description = SettingsStore.getDescription("MessageComposerInput.useMarkdown");
            expect(description).toBeTruthy();
            expect(description).not.toBe(BLAP_SETTING_TEXT["MessageComposerInput.useMarkdown"].why);
        });

        it("has none for a setting neither explains", () => {
            expect(SettingsStore.getDescription("showHiddenEventsInTimeline")).toBeNull();
        });
    });
});
