/*
Copyright 2024 New Vector Ltd.
Copyright 2021 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { describe, it, expect } from "vitest";
import { tearDownAfterTest } from "test-utils";

import SettingsStore from "../SettingsStore";
import ThemeWatcher from "./ThemeWatcher";
import { type SettingLevel } from "../SettingLevel";
import { type SettingKey, type Settings } from "../Settings.tsx";

function makeMatchMedia(values: any) {
    class FakeMediaQueryList {
        matches: false;
        media?: null;
        onchange?: null;
        addListener() {}
        removeListener() {}
        addEventListener() {}
        removeEventListener() {}
        dispatchEvent() {
            return true;
        }

        constructor(query: string) {
            this.matches = values[query];
        }
    }

    return function matchMedia(query: string) {
        return new FakeMediaQueryList(query) as unknown as MediaQueryList;
    };
}

function makeGetValue(values: any): any {
    return function getValue<S extends SettingKey>(
        settingName: S,
        _roomId: string | null = null,
        _excludeDefault = false,
    ): Settings[S] {
        return values[settingName];
    };
}

function makeGetValueAt(values: any) {
    return function getValueAt(
        _level: SettingLevel,
        settingName: string,
        _roomId: string | null = null,
        _explicit = false,
        _excludeDefault = false,
    ): any {
        return values[settingName];
    };
}

// Blap: the chosen skin decides the built-in theme (see `getEffectiveTheme`). Upstream's
// "theme", "use_system_theme" and high-contrast handling are not offered, so every case
// upstream tested here now has the same answer: the base of the skin.
describe("ThemeWatcher", function () {
    const systemPreferences: [string, Record<string, boolean>][] = [
        ["nothing", {}],
        ["light", { "(prefers-color-scheme: light)": true }],
        ["dark", { "(prefers-color-scheme: dark)": true }],
        ["light high contrast", { "(prefers-contrast: more)": true, "(prefers-color-scheme: light)": true }],
        ["dark high contrast", { "(prefers-contrast: more)": true, "(prefers-color-scheme: dark)": true }],
    ];
    const themeSettings: Record<string, unknown>[] = [
        {},
        { theme: "light" },
        { theme: "dark" },
        { theme: "light-high-contrast" },
        { use_system_theme: true },
        { use_system_theme: true, theme: "light" },
    ];

    describe.each(systemPreferences)("when the system prefers %s", (_name, mediaQueries) => {
        it.each(themeSettings)("should sit the default skin on the dark theme with settings %j", (settings) => {
            global.matchMedia = makeMatchMedia(mediaQueries);
            SettingsStore.getValueAt = makeGetValueAt(settings);
            SettingsStore.getValue = makeGetValue(settings);

            const themeWatcher = tearDownAfterTest(new ThemeWatcher());
            expect(themeWatcher.getEffectiveTheme()).toBe("dark");
            expect(themeWatcher.isUserOnDarkTheme()).toBe(true);
        });

        it.each(themeSettings)("should sit a light skin on the light theme with settings %j", (settings) => {
            global.matchMedia = makeMatchMedia(mediaQueries);
            SettingsStore.getValueAt = makeGetValueAt(settings);
            SettingsStore.getValue = makeGetValue({ ...settings, blapSkin: "blap-light" });

            const themeWatcher = tearDownAfterTest(new ThemeWatcher());
            expect(themeWatcher.getEffectiveTheme()).toBe("light");
            expect(themeWatcher.isUserOnDarkTheme()).toBe(false);
        });
    });

    it("should not hand out a custom theme even if one is selected", () => {
        global.matchMedia = makeMatchMedia({});
        SettingsStore.getValueAt = makeGetValueAt({ use_system_theme: false, theme: "custom-darkula" });
        SettingsStore.getValue = makeGetValue({
            custom_themes: [
                {
                    name: "darkula",
                    is_dark: true,
                },
            ],
        });

        const themeWatcher = tearDownAfterTest(new ThemeWatcher());
        expect(themeWatcher.getEffectiveTheme()).toBe("dark");
        expect(themeWatcher.isUserOnDarkTheme()).toBe(true);
    });
});
