/*
Copyright 2024 New Vector Ltd.
Copyright 2019-2023 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import React from "react";

import Notifications from "../../Notifications";
import NotificationSettings2 from "../../notifications/NotificationSettings2";
import { SettingsSection } from "../../shared/SettingsSection";
import SettingsTab from "../SettingsTab";

export default class NotificationUserSettingsTab extends React.Component {
    public render(): React.ReactNode {
        // Blap: always the reworked tab. Upstream's "Notification Settings" beta is not offered
        // (see LabsUserSettingsTab), and an account that joined it earlier must not be left on a
        // page it can no longer switch away from.
        const newNotificationSettingsEnabled = false as boolean;

        return (
            <SettingsTab>
                {newNotificationSettingsEnabled ? (
                    <NotificationSettings2 />
                ) : (
                    <SettingsSection>
                        <Notifications />
                    </SettingsSection>
                )}
            </SettingsTab>
        );
    }
}
