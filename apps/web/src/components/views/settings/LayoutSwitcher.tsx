/*
 * Copyright 2024 New Vector Ltd.
 * Copyright 2024 The Matrix.org Foundation C.I.C.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React, { type JSX } from "react";
import { Field, HelpMessage, InlineField, Label, RadioControl, Root, ToggleControl } from "@vector-im/compound-web";

import { SettingsSubsection } from "./shared/SettingsSubsection";
import { _t } from "../../../languageHandler";
import SettingsStore from "../../../settings/SettingsStore";
import { SettingLevel } from "../../../settings/SettingLevel";
import { useSettingValue } from "../../../hooks/useSettings";
import { Layout } from "../../../settings/enums/Layout";

/**
 * A section to switch between different message layouts.
 */
export function LayoutSwitcher(): JSX.Element {
    return (
        <SettingsSubsection heading={_t("common|message_layout")} legacy={false} data-testid="layoutPanel">
            <LayoutSelector />
            <ToggleCompactLayout />
        </SettingsSubsection>
    );
}

/**
 * A selector to choose the layout of the messages.
 *
 * Blap: drawn as a row of cards like the theme presets above it. Each card has a
 * small drawing of the layout in the current theme's colours instead of upstream's
 * live message preview, which does not fit a card a third of the dialog wide.
 */
function LayoutSelector(): JSX.Element {
    return (
        <Root
            className="mx_LayoutSwitcher_LayoutSelector"
            onChange={async (evt) => {
                // We don't have any file in the form, we can cast it as Layout safely
                const newLayout = new FormData(evt.currentTarget).get("layout") as Layout;
                await SettingsStore.setValue("layout", null, SettingLevel.DEVICE, newLayout);
            }}
        >
            <LayoutRadio
                layout={Layout.Group}
                label={_t("common|modern")}
                description="Names above messages, everything lined up on the left. The Blap default."
            />
            <LayoutRadio
                layout={Layout.Bubble}
                label={_t("settings|appearance|layout_bubbles")}
                description="Chat bubbles like a phone messenger: yours on the right, everyone else on the left."
            />
            <LayoutRadio
                layout={Layout.IRC}
                label={_t("settings|appearance|layout_irc")}
                description="One tight line per message with names in a column. Fits the most on screen."
            />
        </Root>
    );
}

interface LayoutRadioProps {
    /**
     * The value of the layout.
     */
    layout: Layout;
    /**
     * The label to display for the layout.
     */
    label: string;
    /**
     * One line saying what the layout looks like.
     */
    description: string;
}

/**
 * A card to select a layout. The radio input is kept for keyboard and screen
 * reader users but is not drawn; the card's border and "In use" pill show the choice.
 */
function LayoutRadio({ layout, label, description }: LayoutRadioProps): JSX.Element {
    const currentLayout = useSettingValue("layout");

    return (
        <Field name="layout" className="mxLayoutSwitcher_LayoutSelector_LayoutRadio mx_BlapLayoutCard">
            <Label aria-label={label}>
                <LayoutDrawing layout={layout} />
                <div className="mxLayoutSwitcher_LayoutSelector_LayoutRadio_inline">
                    <RadioControl name="layout" value={layout} defaultChecked={currentLayout === layout} />
                    <span className="mx_BlapLayoutCard_name">{label}</span>
                    {currentLayout === layout && <span className="mx_BlapSkinPanel_inUse">In use</span>}
                </div>
                <span className="mx_BlapLayoutCard_description">{description}</span>
            </Label>
        </Field>
    );
}

/**
 * A miniature of a layout: two messages from someone else, then one of yours.
 * `i` is an avatar, `b` a name, `u` a line of text; _skins.pcss arranges them per layout.
 */
function LayoutDrawing({ layout }: { layout: Layout }): JSX.Element {
    return (
        <div className="mx_BlapLayoutCard_drawing" data-layout={layout} aria-hidden="true">
            <div className="mx_BlapLayoutCard_msg">
                <i />
                <b />
                <u style={{ width: "62%" }} />
                <u style={{ width: "44%" }} />
            </div>
            <div className="mx_BlapLayoutCard_msg mx_BlapLayoutCard_msg_own">
                <i />
                <b />
                <u style={{ width: "50%" }} />
            </div>
            <div className="mx_BlapLayoutCard_msg">
                <i />
                <b />
                <u style={{ width: "36%" }} />
            </div>
        </div>
    );
}

/**
 * A toggleable setting to enable or disable the compact layout.
 */
function ToggleCompactLayout(): JSX.Element {
    const compactLayoutEnabled = useSettingValue("useCompactLayout");
    const layout = useSettingValue("layout");

    return (
        <Root
            onChange={async (evt) => {
                const checked = new FormData(evt.currentTarget).get("compactLayout") === "on";
                await SettingsStore.setValue("useCompactLayout", null, SettingLevel.DEVICE, checked);
            }}
        >
            <InlineField
                className="mx_SettingsFlag_blapRow"
                name="compactLayout"
                control={
                    <ToggleControl
                        disabled={layout !== Layout.Group}
                        name="compactLayout"
                        defaultChecked={compactLayoutEnabled}
                    />
                }
            >
                <Label>{_t("settings|appearance|compact_layout")}</Label>
                <HelpMessage>{_t("settings|appearance|compact_layout_description")}</HelpMessage>
            </InlineField>
        </Root>
    );
}
