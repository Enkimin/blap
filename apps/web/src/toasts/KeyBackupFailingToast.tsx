/*
Copyright 2026 Blap contributors

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React from "react";
import { ErrorSolidIcon } from "@vector-im/compound-design-tokens/assets/web/icons";
import { GenericToast } from "@element-hq/web-shared-components";
import { type KeyBackupUploadFailingInfo } from "matrix-js-sdk/src/crypto-api";

import { _t } from "../languageHandler";
import ToastStore from "../stores/ToastStore";

const TOAST_KEY = "keybackupfailing";

/**
 * Show a toast telling the user that this device cannot upload its message keys to the key backup.
 *
 * @param info - what went wrong, from `CryptoEvent.KeyBackupUploadFailing`.
 * @param onRetry - called when the user asks to try again now.
 */
export const showToast = (info: KeyBackupUploadFailingInfo, onRetry: () => void): void => {
    const error = [info.httpStatus ? `HTTP ${info.httpStatus}` : undefined, info.errcode].filter(Boolean).join(" ");

    ToastStore.sharedInstance().addOrReplaceToast({
        key: TOAST_KEY,
        title: _t("encryption|key_backup_failing_toast|title"),
        icon: <ErrorSolidIcon color="var(--cpd-color-icon-critical-primary)" />,
        props: {
            description: error
                ? _t("encryption|key_backup_failing_toast|description", { error })
                : _t("encryption|key_backup_failing_toast|description_no_response"),
            primaryLabel: _t("encryption|key_backup_failing_toast|retry_now"),
            // The toast stays up: it is removed when an upload succeeds.
            onPrimaryClick: onRetry,
            secondaryLabel: _t("action|dismiss"),
            onSecondaryClick: hideToast,
        },
        component: GenericToast,
        priority: 40,
    });
};

export const hideToast = (): void => {
    ToastStore.sharedInstance().dismissToast(TOAST_KEY);
};
