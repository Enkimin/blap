/*
Copyright 2026 Blap contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

/**
 * In-place updates for the Flatpak build, from Blap's Flatpak repository
 * (https://blap.utn.lol/flatpak/, published by scripts/release-site.mjs).
 *
 * Installing goes through Flatpak's own update portal (org.freedesktop.portal.Flatpak),
 * which every sandboxed app may use, so the sandbox keeps all its restrictions. The first
 * time, the desktop asks the user whether Blap may update itself. When the update is
 * installed we start the new version with `flatpak-spawn --latest-version` and quit.
 *
 * Installs made from a downloaded .flatpak file have no update source, so the portal finds
 * nothing to do; those are shown how to move onto the repository (HOW-TO-UPDATE.md).
 */

import type { ClientInterface } from "@particle/dbus-next";
import { app } from "electron";
import { spawn } from "node:child_process";
import path from "node:path";

const APP_ID = "lol.utn.blap";
const PORTAL = "org.freedesktop.portal.Flatpak";
const PORTAL_PATH = "/org/freedesktop/portal/Flatpak";

/** Moves an install made from a .flatpak file onto Blap's Flatpak repository; chats and settings are kept. */
export const FLATPAK_SWITCH_COMMANDS =
    "flatpak remote-add --user --if-not-exists blap https://blap.utn.lol/flatpak/blap.flatpakrepo\n" +
    `flatpak install --user --reinstall blap ${APP_ID}`;

/** True when this is the Flatpak build of Blap (`flatpak run` sets FLATPAK_ID). */
export function isFlatpak(): boolean {
    return process.platform === "linux" && process.env.FLATPAK_ID === APP_ID;
}

/** How an in-place Flatpak update ended. */
export type FlatpakUpdateResult =
    | { status: "done" }
    /** Flatpak found nothing to install: an install from a .flatpak file, or the repo doesn't have the release yet. */
    | { status: "nothing" }
    | { status: "failed"; message: string };

/** Call a D-Bus method by name (their names are capitalised, which reads as a constructor to linters). */
function call<T = void>(iface: ClientInterface, method: string, ...args: unknown[]): Promise<T> {
    return iface[method]<T>(...args);
}

/**
 * Ask Flatpak to update the running app from the repository it was installed from.
 * `onProgress` gets 0–100 for the whole update.
 */
export async function runFlatpakUpdate(onProgress: (percent: number) => void): Promise<FlatpakUpdateResult> {
    // Loaded here so other platforms and builds never load the D-Bus client.
    const dbus = (await import("@particle/dbus-next")).default;
    const bus = dbus.sessionBus();
    try {
        const portal = (await bus.getProxyObject(PORTAL, PORTAL_PATH)).getInterface(PORTAL);
        const monitorPath = await call<string>(portal, "CreateUpdateMonitor", {});
        const monitor = (await bus.getProxyObject(PORTAL, monitorPath)).getInterface(`${PORTAL}.UpdateMonitor`);
        try {
            const finished = new Promise<FlatpakUpdateResult>((resolve) => {
                // Progress: { n_ops, op, progress (0-100 for the current op), status, error, error_message }.
                // status 0 = running, 1 = nothing to do, 2 = done, 3 = failed. It always ends
                // with one signal whose status isn't 0.
                (monitor as unknown as NodeJS.EventEmitter).on(
                    "Progress",
                    (info: Record<string, { value: unknown }>) => {
                        const get = <T>(key: string): T | undefined => info[key]?.value as T | undefined;
                        const status = get<number>("status") ?? 0;
                        const nOps = Math.max(1, get<number>("n_ops") ?? 1);
                        const op = get<number>("op") ?? 0;
                        const progress = get<number>("progress") ?? 0;
                        if (status === 0) {
                            onProgress(Math.min(100, Math.round(((op + progress / 100) / nOps) * 100)));
                        } else if (status === 1) {
                            resolve({ status: "nothing" });
                        } else if (status === 2) {
                            onProgress(100);
                            resolve({ status: "done" });
                        } else {
                            resolve({
                                status: "failed",
                                message: get<string>("error_message") || get<string>("error") || "unknown error",
                            });
                        }
                    },
                );
            });
            await call(monitor, "Update", "", {});
            return await finished;
        } finally {
            await call(monitor, "Close").catch(() => {});
        }
    } catch (e) {
        return { status: "failed", message: e instanceof Error ? e.message : String(e) };
    } finally {
        bus.disconnect();
    }
}

/**
 * Start the newly installed version and let the caller quit this one.
 *
 * The new copy is started through the Flatpak portal (so it gets the new deployment, not
 * the one this sandbox is running from) and waits for this instance's single-instance lock
 * to go away first, or it would hand its arguments to us and exit.
 */
export function relaunchLatest(): void {
    const lock = path.join(app.getPath("userData"), "SingletonLock");
    const script =
        'i=0; while { [ -e "$1" ] || [ -L "$1" ]; } && [ "$i" -lt 150 ]; do sleep 0.2; i=$((i+1)); done; ' +
        "exec electron-wrapper";
    const child = spawn("flatpak-spawn", ["--latest-version", "sh", "-c", script, "sh", lock], {
        detached: true,
        stdio: "ignore",
    });
    child.unref();
}
