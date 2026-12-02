/*
Copyright 2026 Blap contributors

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React, { type JSX, useEffect, useState } from "react";
import { logger } from "matrix-js-sdk/src/logger";

import PlatformPeg from "../PlatformPeg";
import StyledRadioGroup from "../components/views/elements/StyledRadioGroup";
import { SettingsSubsectionText } from "../components/views/settings/shared/SettingsSubsection";

/** The desktop setting holding the channel; the updater in the main process reads it. */
export const UPDATE_CHANNEL_SETTING = "Electron.updateChannel";

type Channel = "stable" | "dev";

/**
 * Lets the user choose which Blap releases the app offers as updates: full releases
 * only, or the dev builds as well. Draws nothing where the platform has no such
 * setting (the web build, or a desktop build older than the setting).
 */
export function BlapUpdateChannel(): JSX.Element | null {
    const platform = PlatformPeg.get();
    const supported = !!platform?.supportsSetting(UPDATE_CHANNEL_SETTING);
    const [channel, setChannel] = useState<Channel>();

    useEffect(() => {
        if (!supported) return;
        let stale = false;
        platform
            ?.getSettingValue(UPDATE_CHANNEL_SETTING)
            .then((value) => {
                if (!stale) setChannel(value === "dev" ? "dev" : "stable");
            })
            .catch((e) => logger.error("Could not read the update channel", e));
        return () => {
            stale = true;
        };
    }, [platform, supported]);

    if (!supported || !channel) return null;

    const onChange = (value: Channel): void => {
        setChannel(value);
        platform?.setSettingValue(UPDATE_CHANNEL_SETTING, value).catch((e) => {
            logger.error("Could not save the update channel", e);
        });
    };

    return (
        <div className="mx_BlapUpdateChannel">
            <SettingsSubsectionText>Updates to follow</SettingsSubsectionText>
            <StyledRadioGroup<Channel>
                name="blapUpdateChannel"
                value={channel}
                onChange={onChange}
                definitions={[
                    {
                        value: "stable",
                        label: "Stable",
                        description: "Finished releases only.",
                    },
                    {
                        value: "dev",
                        label: "Dev",
                        description:
                            "Test builds as they are made, before they are released. Expect rough edges; " +
                            "you can switch back at any time.",
                    },
                ]}
            />
        </div>
    );
}
