/*
Copyright 2026 Blap contributors

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type MatrixClient } from "matrix-js-sdk/src/matrix";
import { CryptoEvent, type KeyBackupUploadFailingInfo } from "matrix-js-sdk/src/crypto-api";
import { logger } from "matrix-js-sdk/src/logger";

import { hideToast, showToast } from "../toasts/KeyBackupFailingToast";

/**
 * Shows a toast while this device keeps failing to upload its message keys to the key backup, and removes it when
 * uploads work again.
 *
 * The state comes from `CryptoEvent.KeyBackupUploadFailing`, which Blap adds to matrix-js-sdk with a patch
 * (`patches/matrix-js-sdk@*.patch`). Before that the failure was silent: the backup just stopped advancing, and
 * messages became undecryptable on the user's other devices.
 */
export class KeyBackupFailingListener {
    private static instance?: KeyBackupFailingListener;

    public static sharedInstance(): KeyBackupFailingListener {
        if (!KeyBackupFailingListener.instance) KeyBackupFailingListener.instance = new KeyBackupFailingListener();
        return KeyBackupFailingListener.instance;
    }

    private client?: MatrixClient;

    public start(client: MatrixClient): void {
        this.stop();
        this.client = client;
        client.on(CryptoEvent.KeyBackupUploadFailing, this.onKeyBackupUploadFailing);
    }

    public stop(): void {
        this.client?.off(CryptoEvent.KeyBackupUploadFailing, this.onKeyBackupUploadFailing);
        this.client = undefined;
        hideToast();
    }

    private onKeyBackupUploadFailing = (info: KeyBackupUploadFailingInfo): void => {
        if (!info.failing) {
            hideToast();
            return;
        }
        logger.warn("Key backup upload is failing", info);
        showToast(info, this.onRetry);
    };

    private onRetry = (): void => {
        this.client?.getCrypto()?.retryKeyBackupUpload();
    };
}
