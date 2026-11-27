/*
Copyright 2026 Blap contributors

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React, { type JSX } from "react";
import classNames from "classnames";

import { BLAP_SKINS, type BlapSkin, DEFAULT_BLAP_SKIN } from "../../../blap/BlapSkin";
import { useSettingValue } from "../../../hooks/useSettings";
import { SettingLevel } from "../../../settings/SettingLevel";
import SettingsStore from "../../../settings/SettingsStore";
import { SettingsSubsection, SettingsSubsectionText } from "./shared/SettingsSubsection";

/** A small drawing of the app (rail, room list, timeline, composer) in a skin's own colours. */
function SkinPreview({ skin }: { skin: BlapSkin }): JSX.Element {
    const { rail, list, main, text, muted, accent } = skin.preview;
    return (
        <span className="mx_BlapSkinPanel_preview" aria-hidden="true" style={{ background: main }}>
            <span className="mx_BlapSkinPanel_previewRail" style={{ background: rail }}>
                <i style={{ background: accent }} />
                <i style={{ background: muted }} />
                <i style={{ background: muted }} />
            </span>
            <span className="mx_BlapSkinPanel_previewList" style={{ background: list }}>
                <i style={{ background: accent, opacity: 0.35, height: 12 }} />
                <i style={{ background: muted, width: "70%" }} />
                <i style={{ background: muted, width: "55%" }} />
                <i style={{ background: muted, width: "75%" }} />
            </span>
            <span className="mx_BlapSkinPanel_previewMain">
                <i style={{ background: accent, width: "34%" }} />
                <i style={{ background: text, width: "72%" }} />
                <i style={{ background: text, width: "50%" }} />
                <span className="mx_BlapSkinPanel_previewComposer" style={{ borderColor: muted }}>
                    <i style={{ background: muted }} />
                    <b style={{ background: accent }} />
                </span>
            </span>
        </span>
    );
}

/**
 * The preset picker on the Themes tab. Choosing a preset stores it in the
 * `blapSkin` setting, and the whole app restyles at once.
 */
export function BlapSkinPanel(): JSX.Element {
    const stored = useSettingValue("blapSkin");
    const current = BLAP_SKINS.some((skin) => skin.id === stored) ? stored : DEFAULT_BLAP_SKIN;

    const card = (skin: BlapSkin): JSX.Element => {
        const selected = skin.id === current;
        return (
            <button
                key={skin.id}
                type="button"
                role="radio"
                aria-checked={selected}
                className={classNames("mx_BlapSkinPanel_card", {
                    mx_BlapSkinPanel_card_selected: selected,
                })}
                onClick={() => void SettingsStore.setValue("blapSkin", null, SettingLevel.DEVICE, skin.id)}
            >
                <SkinPreview skin={skin} />
                <span className="mx_BlapSkinPanel_cardHead">
                    <span className="mx_BlapSkinPanel_cardName">{skin.name}</span>
                    {selected && <span className="mx_BlapSkinPanel_inUse">In use</span>}
                </span>
                <span className="mx_BlapSkinPanel_cardDescription">{skin.description}</span>
            </button>
        );
    };

    return (
        <SettingsSubsection heading="Presets" legacy={false} data-testid="blapSkinPanel">
            <SettingsSubsectionText>
                Pick how Blap looks. A theme changes colours everywhere, straight away, on this device only.
            </SettingsSubsectionText>
            {/* one radio group: a single preset is in use across both sections */}
            <div className="mx_BlapSkinPanel_groups" role="radiogroup" aria-label="Theme presets">
                <h4 className="mx_BlapSkinPanel_groupHeading">Dark</h4>
                <div className="mx_BlapSkinPanel_grid">
                    {BLAP_SKINS.filter((skin) => skin.base === "dark").map(card)}
                </div>
                <h4 className="mx_BlapSkinPanel_groupHeading">Light</h4>
                <p className="mx_BlapSkinPanel_groupNote">
                    For the insane only. Who really likes light themes anyway?
                </p>
                <div className="mx_BlapSkinPanel_grid">
                    {BLAP_SKINS.filter((skin) => skin.base === "light").map(card)}
                </div>
            </div>
        </SettingsSubsection>
    );
}
