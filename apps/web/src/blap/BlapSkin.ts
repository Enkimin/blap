/*
Copyright 2026 Blap contributors

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import SettingsStore from "../settings/SettingsStore";

/** A built-in Blap skin: a named set of colour and font tokens, defined in `res/css/yap/_skins.pcss`. */
export interface BlapSkin {
    /** Value stored in the `blapSkin` setting and written to `<html data-blap-skin>`. */
    id: string;
    /** Name shown on the Themes tab. */
    name: string;
    /** One line shown under the name on the Themes tab. */
    description: string;
    /** Colours for the small preview on the Themes tab. They mirror the skin's tokens. */
    preview: { rail: string; list: string; main: string; text: string; muted: string; accent: string };
}

/** The skin used when nothing is chosen. It is the base token block in `_yap.pcss`. */
export const DEFAULT_BLAP_SKIN = "blap";

export const BLAP_SKINS: BlapSkin[] = [
    {
        id: "blap",
        name: "Blap",
        description: "The default. Deep purple-grey with a violet accent.",
        preview: {
            rail: "#101017",
            list: "#1a1922",
            main: "#201e29",
            text: "#b8b4c6",
            muted: "#35323f",
            accent: "#7c66e0",
        },
    },
    {
        id: "terminal",
        name: "Terminal",
        description: "Pure black and light grey in monospace type. Red is kept only for warnings and mentions.",
        preview: {
            rail: "#000000",
            list: "#000000",
            main: "#000000",
            text: "#bdbdbd",
            muted: "#262626",
            accent: "#d6d6d6",
        },
    },
    {
        id: "solarized",
        name: "Solarized",
        description: "The classic blue-green dark palette with a teal accent.",
        preview: {
            rail: "#00212b",
            list: "#002b36",
            main: "#002b36",
            text: "#a9b6b6",
            muted: "#0f4654",
            accent: "#2aa198",
        },
    },
    {
        id: "vampire",
        name: "Vampire",
        description: "Near-black wine tones with a blood-red accent.",
        preview: {
            rail: "#0a0406",
            list: "#11070b",
            main: "#170a0f",
            text: "#cbb0b6",
            muted: "#341923",
            accent: "#c2183a",
        },
    },
    {
        id: "cyberpunk",
        name: "Cyberpunk",
        description: "Black and neon green, set in monospace type throughout.",
        preview: {
            rail: "#000000",
            list: "#020503",
            main: "#040805",
            text: "#86dba0",
            muted: "#0f2616",
            accent: "#00ff66",
        },
    },
];

/** The skin currently chosen on this device, falling back to the default for an unknown value. */
export function getBlapSkin(): string {
    const chosen = SettingsStore.getValue("blapSkin");
    return BLAP_SKINS.some((skin) => skin.id === chosen) ? chosen : DEFAULT_BLAP_SKIN;
}

/** Write the chosen skin onto `<html>` so the skin stylesheet takes effect. */
export function applyBlapSkin(): void {
    const skin = getBlapSkin();
    if (skin === DEFAULT_BLAP_SKIN) {
        delete document.documentElement.dataset.blapSkin;
    } else {
        document.documentElement.dataset.blapSkin = skin;
    }
}

let watching = false;

/** Apply the skin now and again whenever the setting changes. Safe to call more than once. */
export function watchBlapSkin(): void {
    applyBlapSkin();
    if (watching) return;
    watching = true;
    SettingsStore.watchSetting("blapSkin", null, () => applyBlapSkin());
}
