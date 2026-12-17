/*
Copyright 2026 Blap contributors

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// Tests for Blap's patch to matrix-js-sdk (patches/matrix-js-sdk@*.patch): a key that is not in the key backup yet
// must be asked for again later, and a failed backup version request must not switch downloads off until restart.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConnectionError, MatrixError, TypedEventEmitter } from "matrix-js-sdk/src/matrix";
import { logger } from "matrix-js-sdk/src/logger";
// The patched code is internal to matrix-js-sdk: there is no public export to test it through.
// oxlint-disable-next-line no-restricted-imports
import {
    MAX_SESSIONS_AWAITING_RETRY,
    PerSessionKeyBackupDownloader,
    SESSION_RETRY_DELAYS_MS,
} from "matrix-js-sdk/src/rust-crypto/PerSessionKeyBackupDownloader";

const ROOM = "!room:example.org";
const BACKUP_INFO = {
    algorithm: "m.megolm_backup.v1.curve25519-aes-sha2",
    version: "1",
    auth_data: { public_key: "pubkey" },
};

/** Stands in for the backup manager, which the downloader listens to. No event is emitted in these tests. */
class BackupManagerEmitter extends TypedEventEmitter<string, Record<string, () => void>> {}

describe("matrix-js-sdk patch: key backup download retries", () => {
    let authedRequest: ReturnType<typeof vi.fn>;
    let backupManager: BackupManagerEmitter &
        Record<
            | "getServerBackupInfo"
            | "getActiveBackupVersion"
            | "checkKeyBackupAndEnable"
            | "importBackedUpRoomKeys"
            | "createBackupDecryptor",
            ReturnType<typeof vi.fn>
        >;
    let downloader: PerSessionKeyBackupDownloader;

    const notFound = (): MatrixError => new MatrixError({ errcode: "M_NOT_FOUND", error: "No room_keys found" }, 404);
    /** The backup lookups made so far, as session IDs. */
    const lookups = (): string[] =>
        authedRequest.mock.calls.map(([, path]) => decodeURIComponent((path as string).split("/").pop()!));

    beforeEach(() => {
        vi.useFakeTimers();
        // 0.5 makes the +/-20% jitter a factor of exactly 1.
        vi.spyOn(Math, "random").mockReturnValue(0.5);

        authedRequest = vi.fn();
        backupManager = Object.assign(new BackupManagerEmitter(), {
            getServerBackupInfo: vi.fn().mockResolvedValue(BACKUP_INFO),
            getActiveBackupVersion: vi.fn().mockResolvedValue("1"),
            checkKeyBackupAndEnable: vi.fn().mockResolvedValue(null),
            importBackedUpRoomKeys: vi.fn().mockResolvedValue(undefined),
            createBackupDecryptor: vi.fn().mockReturnValue({
                decryptSessions: vi.fn(async (sessions: Record<string, unknown>) =>
                    Object.keys(sessions).map((session_id) => ({ session_id })),
                ),
            }),
        });
        const olmMachine = {
            getBackupKeys: vi.fn().mockResolvedValue({
                backupVersion: "1",
                decryptionKey: { megolmV1PublicKey: { publicKeyBase64: "pubkey" } },
            }),
        };
        // The downloader only uses the members mocked above, so the casts are safe here.
        downloader = new PerSessionKeyBackupDownloader(
            logger,
            olmMachine as any,
            { authedRequest } as any,
            backupManager as any,
        );
    });

    afterEach(() => {
        downloader.stop();
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it("asks again for a session that was not in backup, and imports the key when it turns up", async () => {
        authedRequest.mockRejectedValueOnce(notFound()).mockResolvedValue({ session_data: {} });

        downloader.onDecryptionKeyMissingError(ROOM, "s1");
        await vi.advanceTimersByTimeAsync(0);
        expect(lookups()).toEqual(["s1"]);
        expect(backupManager.importBackedUpRoomKeys).not.toHaveBeenCalled();

        // More undecryptable events for the same session do not cause more requests.
        await vi.advanceTimersByTimeAsync(10_000);
        downloader.onDecryptionKeyMissingError(ROOM, "s1");
        await vi.advanceTimersByTimeAsync(19_999);
        expect(lookups()).toEqual(["s1"]);

        // 30 seconds after the first answer, the session is asked for again.
        await vi.advanceTimersByTimeAsync(1);
        expect(lookups()).toEqual(["s1", "s1"]);
        expect(backupManager.importBackedUpRoomKeys).toHaveBeenCalledWith([{ session_id: "s1", room_id: ROOM }], "1");

        // ...and that is the end of it.
        await vi.advanceTimersByTimeAsync(24 * 3_600_000);
        expect(lookups()).toEqual(["s1", "s1"]);
        expect(vi.getTimerCount()).toBe(0);
    });

    it("spaces the retries out as documented", async () => {
        expect(SESSION_RETRY_DELAYS_MS).toEqual([
            30_000, 120_000, 600_000, 1_800_000, 1_800_000, 1_800_000, 1_800_000, 7_200_000,
        ]);
        authedRequest.mockImplementation(async () => {
            throw notFound();
        });

        downloader.onDecryptionKeyMissingError(ROOM, "s1");
        await vi.advanceTimersByTimeAsync(0);
        const delays = [...SESSION_RETRY_DELAYS_MS, 7_200_000];
        for (let i = 0; i < delays.length; i++) {
            await vi.advanceTimersByTimeAsync(delays[i] - 1);
            expect(authedRequest).toHaveBeenCalledTimes(i + 1);
            await vi.advanceTimersByTimeAsync(1);
            expect(authedRequest).toHaveBeenCalledTimes(i + 2);
        }
    });

    it("stops asking when no event is waiting for the session any more", async () => {
        authedRequest.mockImplementation(async () => {
            throw notFound();
        });
        const stillNeeded = vi.fn().mockReturnValue(false);
        downloader.setSessionStillNeededCheck(stillNeeded);

        downloader.onDecryptionKeyMissingError(ROOM, "s1");
        await vi.advanceTimersByTimeAsync(24 * 3_600_000);
        expect(stillNeeded).toHaveBeenCalledWith(ROOM, "s1");
        expect(lookups()).toEqual(["s1"]);
        expect(vi.getTimerCount()).toBe(0);
    });

    it("stops asking when the key arrives another way", async () => {
        authedRequest.mockImplementation(async () => {
            throw notFound();
        });
        downloader.onDecryptionKeyMissingError(ROOM, "s1");
        await vi.advanceTimersByTimeAsync(0);

        downloader.onRoomKeyReceived(ROOM, "s1");
        await vi.advanceTimersByTimeAsync(24 * 3_600_000);
        expect(lookups()).toEqual(["s1"]);
    });

    it("comes back later to a session whose request failed, without holding up the others", async () => {
        authedRequest
            .mockRejectedValueOnce(new ConnectionError("offline"))
            .mockRejectedValueOnce(new MatrixError({ errcode: "M_UNKNOWN" }, 500))
            .mockResolvedValue({ session_data: {} });

        downloader.onDecryptionKeyMissingError(ROOM, "s1");
        downloader.onDecryptionKeyMissingError(ROOM, "s2");
        await vi.advanceTimersByTimeAsync(0);
        expect(lookups()).toEqual(["s1"]);

        // 5 seconds between requests while they are failing.
        await vi.advanceTimersByTimeAsync(5000);
        expect(lookups()).toEqual(["s1", "s2"]);

        await vi.advanceTimersByTimeAsync(25_000);
        expect(lookups()).toEqual(["s1", "s2", "s1"]);
        await vi.advanceTimersByTimeAsync(5000);
        expect(lookups()).toEqual(["s1", "s2", "s1", "s2"]);
        expect(backupManager.importBackedUpRoomKeys).toHaveBeenCalledTimes(2);
    });

    it("keeps at most a fixed number of sessions waiting", async () => {
        authedRequest.mockImplementation(async () => {
            throw notFound();
        });
        for (let i = 0; i < MAX_SESSIONS_AWAITING_RETRY + 5; i++) {
            downloader.onDecryptionKeyMissingError(ROOM, `s${i}`);
        }
        await vi.advanceTimersByTimeAsync(0);
        expect(authedRequest).toHaveBeenCalledTimes(MAX_SESSIONS_AWAITING_RETRY + 5);
        expect(vi.getTimerCount()).toBe(MAX_SESSIONS_AWAITING_RETRY);
    });

    it("re-checks the backup after a transient failure instead of giving up until restart", async () => {
        // `undefined` is what the backup manager returns when its request to the server failed.
        backupManager.getServerBackupInfo.mockResolvedValueOnce(undefined).mockResolvedValueOnce(undefined);
        authedRequest.mockResolvedValue({ session_data: {} });

        downloader.onDecryptionKeyMissingError(ROOM, "s1");
        await vi.advanceTimersByTimeAsync(0);
        expect(downloader.isKeyBackupDownloadConfigured()).toBe(false);
        expect(backupManager.getServerBackupInfo).toHaveBeenCalledTimes(1);

        // While waiting for the re-check, more failures do not cause more requests to the server.
        downloader.onDecryptionKeyMissingError(ROOM, "s2");
        await vi.advanceTimersByTimeAsync(29_999);
        expect(backupManager.getServerBackupInfo).toHaveBeenCalledTimes(1);
        expect(backupManager.checkKeyBackupAndEnable).not.toHaveBeenCalled();

        // First re-check after 30 seconds: still failing.
        await vi.advanceTimersByTimeAsync(1);
        expect(backupManager.checkKeyBackupAndEnable).toHaveBeenCalledWith(true);
        expect(backupManager.getServerBackupInfo).toHaveBeenCalledTimes(2);
        expect(authedRequest).not.toHaveBeenCalled();

        // Second re-check a minute later: the server answers, and the queued sessions are fetched.
        await vi.advanceTimersByTimeAsync(60_000);
        expect(downloader.isKeyBackupDownloadConfigured()).toBe(true);
        expect(lookups()).toEqual(["s1", "s2"]);
        expect(backupManager.importBackedUpRoomKeys).toHaveBeenCalledTimes(2);
    });

    it("still gives up until the backup changes when there is no backup on the server", async () => {
        backupManager.getServerBackupInfo.mockResolvedValue(null);

        downloader.onDecryptionKeyMissingError(ROOM, "s1");
        await vi.advanceTimersByTimeAsync(24 * 3_600_000);
        expect(backupManager.getServerBackupInfo).toHaveBeenCalledTimes(1);
        expect(backupManager.checkKeyBackupAndEnable).not.toHaveBeenCalled();
        expect(authedRequest).not.toHaveBeenCalled();
    });
});
