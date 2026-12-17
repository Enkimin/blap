/*
Copyright 2026 Blap contributors

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// Tests for Blap's patch to matrix-js-sdk (patches/matrix-js-sdk@*.patch): the key backup upload loop must back off
// further and further while uploads keep failing, and must report that state.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CryptoEvent, type KeyBackupUploadFailingInfo } from "matrix-js-sdk/src/crypto-api";
import { ConnectionError, MatrixError } from "matrix-js-sdk/src/matrix";
import { logger } from "matrix-js-sdk/src/logger";
// The patched code is internal to matrix-js-sdk: there is no public export to test it through.
// oxlint-disable-next-line no-restricted-imports
import {
    BACKUP_UPLOAD_FAILING_THRESHOLD,
    BACKUP_UPLOAD_RETRY_DELAYS_MS,
    RustBackupManager,
} from "matrix-js-sdk/src/rust-crypto/backup";

describe("matrix-js-sdk patch: key backup upload back-off", () => {
    const request = { id: "req", type: 0, version: "1", body: JSON.stringify({ rooms: {} }) };
    let backupRoomKeys: ReturnType<typeof vi.fn>;
    let makeOutgoingRequest: ReturnType<typeof vi.fn>;
    let manager: RustBackupManager;
    let events: KeyBackupUploadFailingInfo[];
    const originalStartDelay = RustBackupManager.maxBackupLoopStartDelayMillis;

    /** Start the upload loop as if backup had just been enabled for version 1. */
    async function startLoop(): Promise<void> {
        // `activeBackupVersion` is private: it is normally set after checking the backup with the server.
        (manager as unknown as { activeBackupVersion: string }).activeBackupVersion = "1";
        await manager.maybeUploadKey();
        await vi.advanceTimersByTimeAsync(0);
    }

    beforeEach(() => {
        vi.useFakeTimers();
        // 0.5 makes the +/-20% jitter a factor of exactly 1.
        vi.spyOn(Math, "random").mockReturnValue(0.5);
        (RustBackupManager as unknown as { maxBackupLoopStartDelayMillis: number }).maxBackupLoopStartDelayMillis = 0;

        backupRoomKeys = vi.fn().mockResolvedValue(request);
        makeOutgoingRequest = vi.fn();
        const olmMachine = {
            backupRoomKeys,
            isBackupEnabled: vi.fn().mockResolvedValue(true),
            roomKeyCounts: vi.fn().mockResolvedValue({ total: 1, backedUp: 0 }),
        };
        // The manager only uses the members mocked above, so the casts are safe here.
        manager = new RustBackupManager(logger, olmMachine as any, {} as any, { makeOutgoingRequest } as any);
        events = [];
        manager.on(CryptoEvent.KeyBackupUploadFailing, (info) => events.push(info));
    });

    afterEach(() => {
        manager.stop();
        (RustBackupManager as unknown as { maxBackupLoopStartDelayMillis: number }).maxBackupLoopStartDelayMillis =
            originalStartDelay;
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it("uses the documented delays", () => {
        expect(BACKUP_UPLOAD_RETRY_DELAYS_MS).toEqual([
            1000, 2000, 4000, 8000, 16000, 60_000, 300_000, 900_000, 3_600_000,
        ]);
        expect(BACKUP_UPLOAD_FAILING_THRESHOLD).toBe(5);
    });

    it("waits longer and longer on a permanent 500, reports it, and recovers", async () => {
        makeOutgoingRequest.mockRejectedValue(
            new MatrixError({ errcode: "M_UNKNOWN", error: "Internal server error" }, 500),
        );
        await startLoop();
        expect(makeOutgoingRequest).toHaveBeenCalledTimes(1);

        // After failure n the loop waits delays[n-1] (capped at the last one) before pass n+1.
        const delays = [...BACKUP_UPLOAD_RETRY_DELAYS_MS, 3_600_000, 3_600_000];
        for (let i = 0; i < delays.length; i++) {
            const passes = i + 1;
            expect(events.length).toBe(passes >= BACKUP_UPLOAD_FAILING_THRESHOLD ? 1 : 0);

            // nothing is sent before the delay is over...
            await vi.advanceTimersByTimeAsync(delays[i] - 1);
            expect(makeOutgoingRequest).toHaveBeenCalledTimes(passes);
            // ...and the next pass starts when it is.
            await vi.advanceTimersByTimeAsync(1);
            expect(makeOutgoingRequest).toHaveBeenCalledTimes(passes + 1);
        }

        expect(events).toEqual([
            {
                failing: true,
                httpStatus: 500,
                errcode: "M_UNKNOWN",
                message: expect.stringContaining("Internal server error"),
            },
        ]);

        // The server is repaired: the next pass succeeds, and there is nothing left to upload.
        makeOutgoingRequest.mockResolvedValue(undefined);
        backupRoomKeys.mockResolvedValueOnce(request).mockResolvedValue(null);
        await vi.advanceTimersByTimeAsync(3_600_000);
        expect(events).toEqual([expect.objectContaining({ failing: true }), { failing: false }]);

        // The loop has ended: no more requests.
        const calls = makeOutgoingRequest.mock.calls.length;
        await vi.advanceTimersByTimeAsync(24 * 3_600_000);
        expect(makeOutgoingRequest).toHaveBeenCalledTimes(calls);
    });

    it("applies +/-20% jitter", async () => {
        makeOutgoingRequest.mockRejectedValue(new ConnectionError("offline"));
        vi.mocked(Math.random).mockReturnValue(0); // start delay 0, jitter factor 0.8
        await startLoop();
        await vi.advanceTimersByTimeAsync(799);
        expect(makeOutgoingRequest).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(1);
        expect(makeOutgoingRequest).toHaveBeenCalledTimes(2);
    });

    it("treats Retry-After on a 5xx as a minimum delay", async () => {
        makeOutgoingRequest.mockRejectedValue(
            new MatrixError({ errcode: "M_UNKNOWN" }, 503, undefined, undefined, new Headers({ "Retry-After": "120" })),
        );
        await startLoop();
        await vi.advanceTimersByTimeAsync(119_999);
        expect(makeOutgoingRequest).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(1);
        expect(makeOutgoingRequest).toHaveBeenCalledTimes(2);
    });

    it("retries at once when asked, without forgetting the failures", async () => {
        makeOutgoingRequest.mockRejectedValue(new MatrixError({ errcode: "M_UNKNOWN" }, 500));
        await startLoop();
        // 6 failed passes: now waiting one minute.
        await vi.advanceTimersByTimeAsync(1000 + 2000 + 4000 + 8000 + 16000);
        expect(makeOutgoingRequest).toHaveBeenCalledTimes(6);
        expect(events).toHaveLength(1);

        manager.retryUploadNow();
        await vi.advanceTimersByTimeAsync(0);
        expect(makeOutgoingRequest).toHaveBeenCalledTimes(7);

        // It failed again: the next wait is the 5 minute one, not a restart from 1 second.
        await vi.advanceTimersByTimeAsync(299_999);
        expect(makeOutgoingRequest).toHaveBeenCalledTimes(7);
        await vi.advanceTimersByTimeAsync(1);
        expect(makeOutgoingRequest).toHaveBeenCalledTimes(8);
        // Still one event: listeners are only told about changes.
        expect(events).toHaveLength(1);
    });

    it("stops waiting when the client stops", async () => {
        makeOutgoingRequest.mockRejectedValue(new MatrixError({ errcode: "M_UNKNOWN" }, 500));
        await startLoop();
        manager.stop();
        await vi.advanceTimersByTimeAsync(24 * 3_600_000);
        expect(makeOutgoingRequest).toHaveBeenCalledTimes(1);
        expect(vi.getTimerCount()).toBe(0);
    });
});
