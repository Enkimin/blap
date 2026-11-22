/*
Copyright 2026 Blap contributors

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from "vitest";

import { SettingLevel } from "../settings/SettingLevel";
import SettingsStore from "../settings/SettingsStore";
import { applyBlapSkin, BLAP_SKINS, getBlapSkin, watchBlapSkin } from "./BlapSkin";

describe("BlapSkin", () => {
    afterEach(async () => {
        await SettingsStore.setValue("blapSkin", null, SettingLevel.DEVICE, null);
        delete document.documentElement.dataset.blapSkin;
    });

    it("uses the default skin, with no attribute, when nothing is chosen", () => {
        applyBlapSkin();
        expect(getBlapSkin()).toBe("blap");
        expect(document.documentElement.dataset.blapSkin).toBeUndefined();
    });

    it("writes a chosen skin onto the root element", async () => {
        await SettingsStore.setValue("blapSkin", null, SettingLevel.DEVICE, "terminal");
        applyBlapSkin();
        expect(document.documentElement.dataset.blapSkin).toBe("terminal");
    });

    it("falls back to the default skin for a value it does not know", async () => {
        await SettingsStore.setValue("blapSkin", null, SettingLevel.DEVICE, "no-such-skin");
        applyBlapSkin();
        expect(getBlapSkin()).toBe("blap");
        expect(document.documentElement.dataset.blapSkin).toBeUndefined();
    });

    it("follows the setting once watching", async () => {
        watchBlapSkin();
        await SettingsStore.setValue("blapSkin", null, SettingLevel.DEVICE, "vampire");
        expect(document.documentElement.dataset.blapSkin).toBe("vampire");
        await SettingsStore.setValue("blapSkin", null, SettingLevel.DEVICE, "blap");
        expect(document.documentElement.dataset.blapSkin).toBeUndefined();
    });

    it("gives every skin a unique id", () => {
        const ids = BLAP_SKINS.map((skin) => skin.id);
        expect(new Set(ids).size).toBe(ids.length);
    });
});
