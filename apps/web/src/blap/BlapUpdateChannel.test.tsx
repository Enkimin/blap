/*
Copyright 2026 Blap contributors

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "test-utils-rtl";
import userEvent from "@testing-library/user-event";

import type BasePlatform from "../BasePlatform";
import PlatformPeg from "../PlatformPeg";
import { BlapUpdateChannel, UPDATE_CHANNEL_SETTING } from "./BlapUpdateChannel";

function mockPlatform(stored: unknown, supported = true): { setSettingValue: ReturnType<typeof vi.fn> } {
    const platform = {
        supportsSetting: vi.fn((name: string) => supported && name === UPDATE_CHANNEL_SETTING),
        getSettingValue: vi.fn(async () => stored),
        setSettingValue: vi.fn(async () => {}),
    };
    vi.spyOn(PlatformPeg, "get").mockReturnValue(platform as unknown as BasePlatform);
    return platform;
}

describe("<BlapUpdateChannel />", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("draws nothing where the platform has no update channel setting", () => {
        mockPlatform("stable", false);
        const { container } = render(<BlapUpdateChannel />);
        expect(container.firstChild).toBeNull();
    });

    it.each([
        ["stable", "Stable"],
        ["dev", "Dev"],
        [undefined, "Stable"],
    ])("shows a stored value of %s as %s", async (stored, label) => {
        mockPlatform(stored);
        render(<BlapUpdateChannel />);
        await waitFor(() => expect(screen.getByRole("radio", { name: new RegExp(`^${label}`) })).toBeChecked());
    });

    it("saves the channel the user picks", async () => {
        const platform = mockPlatform("stable");
        render(<BlapUpdateChannel />);
        await userEvent.click(await screen.findByRole("radio", { name: /^Dev/ }));

        expect(platform.setSettingValue).toHaveBeenCalledWith(UPDATE_CHANNEL_SETTING, "dev");
        expect(screen.getByRole("radio", { name: /^Dev/ })).toBeChecked();
    });
});
