/*
Copyright 2026 Blap contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    spawn: vi.fn(),
    sessionBus: vi.fn(),
}));

vi.mock("electron", () => ({ app: { getPath: (): string => "/home/me/.var/app/lol.utn.blap/config/Blap" } }));
vi.mock("node:child_process", () => ({ spawn: mocks.spawn }));
vi.mock("@particle/dbus-next", () => ({ default: { sessionBus: mocks.sessionBus } }));

const MONITOR_PATH = "/org/freedesktop/portal/Flatpak/update_monitor/1_5/713";

/** A fake session bus with the Flatpak portal on it. `onUpdate` plays the portal's side of Update(). */
function fakePortal(onUpdate: (emit: (info: Record<string, unknown>) => void) => void) {
    const monitor = Object.assign(new EventEmitter(), {
        Update: vi.fn(async () => {
            // the portal answers the call first and reports progress afterwards
            setTimeout(() =>
                onUpdate((info) =>
                    monitor.emit(
                        "Progress",
                        Object.fromEntries(Object.entries(info).map(([k, value]) => [k, { value }])),
                    ),
                ),
            );
        }),
        Close: vi.fn(async () => {}),
    });
    const portal = { CreateUpdateMonitor: vi.fn(async () => MONITOR_PATH) };
    const bus = {
        getProxyObject: vi.fn(async (_name: string, path: string) => ({
            getInterface: () => (path === MONITOR_PATH ? monitor : portal),
        })),
        disconnect: vi.fn(),
    };
    mocks.sessionBus.mockReturnValue(bus);
    return { bus, portal, monitor };
}

describe("flatpak-update", () => {
    let flatpak: typeof import("./flatpak-update.js");

    beforeEach(async () => {
        vi.useFakeTimers();
        vi.resetModules();
        vi.clearAllMocks();
        vi.spyOn(console, "log").mockImplementation(() => {});
        flatpak = await import("./flatpak-update.js");
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
        vi.unstubAllEnvs();
        vi.restoreAllMocks();
    });

    describe("isFlatpak", () => {
        it("is true inside Blap's Flatpak sandbox", () => {
            vi.stubEnv("FLATPAK_ID", "lol.utn.blap");
            expect(flatpak.isFlatpak()).toBe(process.platform === "linux");
        });

        it.each([undefined, "org.other.App"])("is false with FLATPAK_ID=%s", (id) => {
            vi.stubEnv("FLATPAK_ID", id);
            expect(flatpak.isFlatpak()).toBe(false);
        });
    });

    describe("runFlatpakUpdate", () => {
        const run = async (onProgress = vi.fn()) => {
            const result = flatpak.runFlatpakUpdate(onProgress);
            await vi.runAllTimersAsync();
            return result;
        };

        it("asks the portal to update and reports overall progress until done", async () => {
            const { bus, portal, monitor } = fakePortal((emit) => {
                emit({ n_ops: 2, op: 0, progress: 50, status: 0 });
                emit({ n_ops: 2, op: 1, progress: 0, status: 0 });
                emit({ n_ops: 2, op: 1, progress: 100, status: 0 });
                emit({ n_ops: 2, op: 1, progress: 100, status: 2 });
            });
            const onProgress = vi.fn();

            await expect(run(onProgress)).resolves.toEqual({ status: "done" });

            expect(portal.CreateUpdateMonitor).toHaveBeenCalledWith({});
            expect(monitor.Update).toHaveBeenCalledWith("", {});
            expect(onProgress.mock.calls.map(([p]) => p)).toEqual([25, 50, 100, 100]);
            expect(monitor.Close).toHaveBeenCalled();
            expect(bus.disconnect).toHaveBeenCalled();
        });

        it("reports when there is nothing to update (a .flatpak-file install)", async () => {
            fakePortal((emit) => emit({ status: 1 }));
            await expect(run()).resolves.toEqual({ status: "nothing" });
        });

        it("reports the portal's error message when the update fails", async () => {
            fakePortal((emit) =>
                emit({ status: 3, error: "org.freedesktop.DBus.Error.Failed", error_message: "No space left" }),
            );
            await expect(run()).resolves.toEqual({ status: "failed", message: "No space left" });
        });

        it("falls back to the error name when there is no message", async () => {
            fakePortal((emit) => emit({ status: 3, error: "org.freedesktop.portal.Error.NotAllowed" }));
            await expect(run()).resolves.toEqual({
                status: "failed",
                message: "org.freedesktop.portal.Error.NotAllowed",
            });
        });

        it("reports a failure to reach the portal, and still disconnects", async () => {
            const { bus, portal } = fakePortal(() => {});
            portal.CreateUpdateMonitor.mockRejectedValue(new Error("The name is not activatable"));

            await expect(run()).resolves.toEqual({ status: "failed", message: "The name is not activatable" });
            expect(bus.disconnect).toHaveBeenCalled();
        });
    });

    describe("relaunchLatest", () => {
        it("starts the newest installed version once this one has let go of its lock", () => {
            const unref = vi.fn();
            mocks.spawn.mockReturnValue({ unref });

            flatpak.relaunchLatest();

            const [command, args, options] = mocks.spawn.mock.calls[0];
            expect(command).toBe("flatpak-spawn");
            expect(args.slice(0, 3)).toEqual(["--latest-version", "sh", "-c"]);
            expect(args[3]).toContain("exec electron-wrapper");
            expect(args.slice(4)).toEqual(["sh", "/home/me/.var/app/lol.utn.blap/config/Blap/SingletonLock"]);
            expect(options).toEqual({ detached: true, stdio: "ignore" });
            expect(unref).toHaveBeenCalled();
        });
    });

    it("gives the same switch-over commands as HOW-TO-UPDATE.md", async () => {
        const { readFile } = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
        const howto = await readFile(new URL("../../../HOW-TO-UPDATE.md", import.meta.url), "utf8");
        for (const command of flatpak.FLATPAK_SWITCH_COMMANDS.split("\n")) {
            expect(howto).toContain(command);
        }
    });
});
