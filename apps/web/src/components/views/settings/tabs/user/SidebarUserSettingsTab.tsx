/*
Copyright 2024,2025 New Vector Ltd.
Copyright 2021-2023 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import React, { type ChangeEvent, useMemo } from "react";
import { Form, SettingsToggleInput } from "@vector-im/compound-web";

import { _t } from "../../../../../languageHandler";
import SettingsStore from "../../../../../settings/SettingsStore";
import { SettingLevel } from "../../../../../settings/SettingLevel";
import { useSettingValue } from "../../../../../hooks/useSettings";
import { MetaSpace } from "../../../../../stores/spaces";
import PosthogTrackers from "../../../../../PosthogTrackers";
import SettingsTab from "../SettingsTab";
import { SettingsSection } from "../../shared/SettingsSection";
import { SettingsSubsection } from "../../shared/SettingsSubsection";
import SdkConfig from "../../../../../SdkConfig";

type InteractionName = "WebSettingsSidebarTabSpacesCheckbox" | "WebQuickSettingsPinToSidebarCheckbox";

export const onMetaSpaceChangeFactory =
    (metaSpace: MetaSpace, interactionName: InteractionName) => async (e: ChangeEvent<HTMLInputElement>) => {
        const currentValue = SettingsStore.getValue("Spaces.enabledMetaSpaces");
        await SettingsStore.setValue("Spaces.enabledMetaSpaces", null, SettingLevel.ACCOUNT, {
            ...currentValue,
            [metaSpace]: e.target.checked,
        });

        PosthogTrackers.trackInteraction(
            interactionName,
            e,
            [MetaSpace.Home, null, MetaSpace.Orphans, MetaSpace.VideoRooms].indexOf(metaSpace),
        );
    };

const SidebarUserSettingsTab: React.FC = () => {
    const {
        [MetaSpace.Home]: homeEnabled,
        [MetaSpace.Orphans]: orphansEnabled,
        [MetaSpace.VideoRooms]: videoRoomsEnabled,
    } = useSettingValue("Spaces.enabledMetaSpaces");
    const allRoomsInHome = useSettingValue("Spaces.allRoomsInHome");
    const guestSpaUrl = useMemo(() => {
        return SdkConfig.get("element_call").guest_spa_url;
    }, []);
    const conferenceSubsectionText =
        _t("settings|sidebar|metaspaces_video_rooms_description") +
        (guestSpaUrl ? " " + _t("settings|sidebar|metaspaces_video_rooms_description_invite_extension") : "");

    const onAllRoomsInHomeToggle = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
        await SettingsStore.setValue("Spaces.allRoomsInHome", null, SettingLevel.ACCOUNT, event.target.checked);
        PosthogTrackers.trackInteraction("WebSettingsSidebarTabSpacesCheckbox", event, 1);
    };

    return (
        <SettingsTab>
            <SettingsSection>
                <SettingsSubsection
                    heading={_t("settings|sidebar|metaspaces_subsection")}
                    description={_t("settings|sidebar|spaces_explainer")}
                >
                    {/* Blap: drawn as switch rows, like every other setting. */}
                    <Form.Root
                        onSubmit={(evt) => {
                            evt.preventDefault();
                            evt.stopPropagation();
                        }}
                    >
                        <SettingsToggleInput
                            className="mx_SettingsFlag_blapRow"
                            name="sidebar-home"
                            checked={!!homeEnabled}
                            onChange={onMetaSpaceChangeFactory(MetaSpace.Home, "WebSettingsSidebarTabSpacesCheckbox")}
                            disabled={homeEnabled}
                            label={_t("common|home")}
                            helpMessage={_t("settings|sidebar|metaspaces_home_description")}
                        />
                        <SettingsToggleInput
                            className="mx_SettingsFlag_blapRow"
                            name="sidebar-home-all-rooms"
                            checked={allRoomsInHome}
                            disabled={!homeEnabled}
                            onChange={onAllRoomsInHomeToggle}
                            data-testid="mx_SidebarUserSettingsTab_homeAllRoomsCheckbox"
                            label={_t("settings|sidebar|metaspaces_home_all_rooms")}
                            helpMessage={_t("settings|sidebar|metaspaces_home_all_rooms_description")}
                        />
                        <SettingsToggleInput
                            className="mx_SettingsFlag_blapRow"
                            name="sidebar-orphans"
                            checked={!!orphansEnabled}
                            onChange={onMetaSpaceChangeFactory(
                                MetaSpace.Orphans,
                                "WebSettingsSidebarTabSpacesCheckbox",
                            )}
                            label={_t("settings|sidebar|metaspaces_orphans")}
                            helpMessage={_t("settings|sidebar|metaspaces_orphans_description")}
                        />
                        {SettingsStore.getValue("feature_video_rooms") && (
                            <SettingsToggleInput
                                className="mx_SettingsFlag_blapRow"
                                name="sidebar-video-rooms"
                                checked={!!videoRoomsEnabled}
                                onChange={onMetaSpaceChangeFactory(
                                    MetaSpace.VideoRooms,
                                    "WebSettingsSidebarTabSpacesCheckbox",
                                )}
                                label={_t("settings|sidebar|metaspaces_video_rooms")}
                                helpMessage={conferenceSubsectionText}
                            />
                        )}
                    </Form.Root>
                </SettingsSubsection>
            </SettingsSection>
        </SettingsTab>
    );
};

export default SidebarUserSettingsTab;
