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
    /**
     * The built-in Element theme the skin sits on. It decides everything the skin's
     * own tokens do not: status colours, code highlighting, form controls, scrollbars.
     */
    base: "dark" | "light";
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
        base: "dark",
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
        base: "dark",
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
        base: "dark",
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
        base: "dark",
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
        id: "midnight",
        name: "Midnight",
        description: "Deep navy blues with a bright blue accent.",
        base: "dark",
        preview: {
            rail: "#080d18",
            list: "#0c1322",
            main: "#111a2c",
            text: "#b0bdd2",
            muted: "#24324f",
            accent: "#4c8dff",
        },
    },
    {
        id: "blap-light",
        name: "Blap Light",
        description: "The Blap look on a light ground: soft lavender-white with the violet accent.",
        base: "light",
        preview: {
            rail: "#e7e3f1",
            list: "#f0edf7",
            main: "#fbfaff",
            text: "#474357",
            muted: "#d5d0e2",
            accent: "#6750d6",
        },
    },
    {
        id: "solarized-light",
        name: "Solarized Light",
        description: "The light half of Solarized: warm cream with a teal accent.",
        base: "light",
        preview: {
            rail: "#e6dfc8",
            list: "#eee8d5",
            main: "#fdf6e3",
            text: "#43606a",
            muted: "#d6cfb8",
            accent: "#1a827a",
        },
    },
    {
        id: "graphite-light",
        name: "Graphite",
        description: "Neutral greys with a dark graphite accent. No colour, just contrast.",
        base: "light",
        preview: {
            rail: "#e1e1e4",
            list: "#ececee",
            main: "#f6f6f7",
            text: "#45454b",
            muted: "#cfcfd4",
            accent: "#3f3f46",
        },
    },
    {
        id: "rose",
        name: "Rose",
        description: "Warm blush pinks with a deep rose accent.",
        base: "light",
        preview: {
            rail: "#f4dce2",
            list: "#fbeaee",
            main: "#fff7f8",
            text: "#5a3f49",
            muted: "#ecc9d3",
            accent: "#c2336a",
        },
    },
    {
        id: "lavender",
        name: "Lavender",
        description: "Soft purple all the way through, stronger than Blap Light.",
        base: "light",
        preview: {
            rail: "#ded4f6",
            list: "#ebe4fb",
            main: "#f6f2ff",
            text: "#4b3f6b",
            muted: "#cfc3ee",
            accent: "#7548cc",
        },
    },
    {
        id: "sky",
        name: "Sky",
        description: "Pale blue with a clear sky-blue accent.",
        base: "light",
        preview: {
            rail: "#d4e6f8",
            list: "#e3f0fc",
            main: "#f3f9ff",
            text: "#3a5068",
            muted: "#bfd9f1",
            accent: "#1a70c7",
        },
    },
    {
        id: "cyberpunk",
        name: "Cyberpunk",
        description: "Black and neon green, set in monospace type throughout.",
        base: "dark",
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

/** The built-in theme the chosen skin sits on: what `ThemeWatcher` reports as the effective theme. */
export function getBlapSkinBase(): "dark" | "light" {
    const chosen = getBlapSkin();
    return BLAP_SKINS.find((skin) => skin.id === chosen)?.base ?? "dark";
}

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

/**
 * Apply the skin now and again whenever the setting changes. Safe to call more than once.
 *
 * @param onChange called after a change of skin, so the caller can load the other
 *   built-in theme when the new skin sits on a different one. Only the first call's is kept.
 */
export function watchBlapSkin(onChange?: () => void): void {
    applyBlapSkin();
    if (watching) return;
    watching = true;
    SettingsStore.watchSetting("blapSkin", null, () => {
        applyBlapSkin();
        onChange?.();
    });
}
