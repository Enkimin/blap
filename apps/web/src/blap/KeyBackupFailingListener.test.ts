/*
Copyright 2026 Blap contributors

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// @vitest-environment happy-dom

import { type ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type MatrixClient, TypedEventEmitter } from "matrix-js-sdk/src/matrix";
import { CryptoEvent, type KeyBackupUploadFailingInfo } from "matrix-js-sdk/src/crypto-api";

import type { GenericToast } from "@element-hq/web-shared-components";
import ToastStore from "../stores/ToastStore";
import { KeyBackupFailingListener } from "./KeyBackupFailingListener";

/** Stands in for the client: it only has to emit the one event. */
class ClientEmitter extends TypedEventEmitter<
    CryptoEvent.KeyBackupUploadFailing,
    { [CryptoEvent.KeyBackupUploadFailing]: (info: KeyBackupUploadFailingInfo) => void }
> {}

describe("KeyBackupFailingListener", () => {
    const retryKeyBackupUpload = vi.fn();
    let client: ClientEmitter & { getCrypto: () => { retryKeyBackupUpload: () => void } };
    const listener = KeyBackupFailingListener.sharedInstance();

    const toasts = (): ReturnType<ToastStore["getToasts"]> => ToastStore.sharedInstance().getToasts();
    const toastProps = (): ComponentProps<typeof GenericToast> =>
        toasts()[0].props as ComponentProps<typeof GenericToast>;

    beforeEach(() => {
        ToastStore.sharedInstance().reset();
        retryKeyBackupUpload.mockClear();
        client = Object.assign(new ClientEmitter(), { getCrypto: () => ({ retryKeyBackupUpload }) });
        // Only `on`, `off` and `getCrypto` are used.
        listener.start(client as unknown as MatrixClient);
    });

    afterEach(() => {
        listener.stop();
    });

    it("shows a toast while key backup uploads are failing and removes it when they work again", () => {
        expect(toasts()).toHaveLength(0);

        client.emit(CryptoEvent.KeyBackupUploadFailing, { failing: true, httpStatus: 500, errcode: "M_UNKNOWN" });
        expect(toasts()).toHaveLength(1);
        expect(toasts()[0].title).toBe("Key backup is failing");
        expect(toastProps().description).toContain("HTTP 500 M_UNKNOWN");
        expect(toastProps().description).toContain("unreadable on your other devices");

        client.emit(CryptoEvent.KeyBackupUploadFailing, { failing: false });
        expect(toasts()).toHaveLength(0);
    });

    it("says so when the server did not answer at all", () => {
        client.emit(CryptoEvent.KeyBackupUploadFailing, { failing: true, message: "fetch failed" });
        expect(toastProps().description).toContain("did not respond");
    });

    it("retries when asked, and leaves the toast up until an upload succeeds", () => {
        client.emit(CryptoEvent.KeyBackupUploadFailing, { failing: true, httpStatus: 500 });
        expect(toastProps().primaryLabel).toBe("Retry now");

        toastProps().onPrimaryClick!();
        expect(retryKeyBackupUpload).toHaveBeenCalledTimes(1);
        expect(toasts()).toHaveLength(1);
    });

    it("can be dismissed", () => {
        client.emit(CryptoEvent.KeyBackupUploadFailing, { failing: true, httpStatus: 500 });
        expect(toastProps().secondaryLabel).toBe("Dismiss");

        toastProps().onSecondaryClick!();
        expect(toasts()).toHaveLength(0);
    });

    it("removes the toast and stops listening when stopped", () => {
        client.emit(CryptoEvent.KeyBackupUploadFailing, { failing: true, httpStatus: 500 });
        listener.stop();
        expect(toasts()).toHaveLength(0);

        client.emit(CryptoEvent.KeyBackupUploadFailing, { failing: true, httpStatus: 500 });
        expect(toasts()).toHaveLength(0);
    });
});
