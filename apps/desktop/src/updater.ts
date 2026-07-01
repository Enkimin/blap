/*
Copyright 2016-2024 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { app, ipcMain, Notification, shell } from "electron";
// electron-updater is CommonJS; this is the documented ESM interop form.
import electronUpdater, { type UpdateInfo } from "electron-updater";

const { autoUpdater } = electronUpdater;

const UPDATE_POLL_INTERVAL_MS = 60 * 60 * 1000;
const INITIAL_UPDATE_DELAY_MS = 30 * 1000;

// Blap update feed (same Codeberg release the electron-builder `publish` config points at).
const CODEBERG_BASE = "https://codeberg.org/Enkisu/Blap";
const LINUX_FEED_URL = `${CODEBERG_BASE}/releases/latest/download/latest-linux.yml`;
const HOWTO_UPDATE_URL = `${CODEBERG_BASE}/src/branch/main/HOW-TO-UPDATE.md`;

function ipcChannelSendUpdateStatus(status: boolean | string): void {
    global.mainWindow?.webContents.send("check_updates", status);
}

function installUpdate(): void {
    // for some reason, quitAndInstall does not fire the
    // before-quit event, so we need to set the flag here.
    global.appQuitting = true;
    autoUpdater.quitAndInstall();
}

async function pollForUpdates(): Promise<void> {
    try {
        await autoUpdater.checkForUpdates();
    } catch (e) {
        console.log("Couldn't check for update", e);
        ipcChannelSendUpdateStatus(false);
    }
}

/** Compare dotted numeric versions; true if `latest` is strictly newer than `current`. */
function isNewer(latest: string, current: string): boolean {
    const l = latest.split(".").map((n) => parseInt(n, 10) || 0);
    const c = current.split(".").map((n) => parseInt(n, 10) || 0);
    for (let i = 0; i < Math.max(l.length, c.length); i++) {
        const a = l[i] ?? 0;
        const b = c[i] ?? 0;
        if (a !== b) return a > b;
    }
    return false;
}

let lastLinuxNotifiedVersion: string | undefined;

/**
 * Linux notify-only update check.
 *
 * Linux builds can't self-install (deb/pacman are package-manager owned, flatpak
 * is sandboxed), so instead of updating in place we read the same Codeberg feed
 * the Windows updater uses and, if there's a newer version, show a desktop
 * notification that opens HOW-TO-UPDATE.md (which has the per-format commands).
 */
async function checkLinuxUpdate(): Promise<void> {
    try {
        const res = await fetch(`${LINUX_FEED_URL}?t=${Date.now()}`);
        if (!res.ok) return;
        const text = await res.text();
        const latest = /^version:\s*(.+)$/m.exec(text)?.[1]?.trim();
        if (!latest || !isNewer(latest, app.getVersion())) return;
        if (latest === lastLinuxNotifiedVersion) return; // don't nag every poll
        lastLinuxNotifiedVersion = latest;
        if (!Notification.isSupported()) return;
        const notification = new Notification({
            title: `Blap ${latest} is available`,
            body: "Click to see how to update.",
        });
        notification.on("click", () => void shell.openExternal(HOWTO_UPDATE_URL));
        notification.show();
    } catch (e) {
        console.log("Couldn't check for Linux update", e);
    }
}

/**
 * Start the auto-updater.
 *
 * Windows/macOS use electron-updater (reads its feed from `app-update.yml`, baked
 * in at package time from the electron-builder Codeberg `publish` config), which
 * downloads and installs in place. Linux uses a notify-only check (see above).
 * Only runs for packaged builds (dev has no app-update.yml).
 */
export async function start(): Promise<void> {
    if (!app.isPackaged) {
        console.log("Auto update disabled: app is not packaged");
        return;
    }

    if (process.platform === "linux") {
        console.log("Starting Linux update notifier (notify-only)");
        setTimeout(checkLinuxUpdate, INITIAL_UPDATE_DELAY_MS);
        setInterval(checkLinuxUpdate, UPDATE_POLL_INTERVAL_MS);
        return;
    }

    console.log("Starting auto update via electron-updater");

    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    // We do our own hourly polling; don't let electron-updater log noisily.
    autoUpdater.logger = null;

    autoUpdater
        .on("update-available", () => {
            // an update is available and (with autoDownload) is being fetched
            ipcChannelSendUpdateStatus(true);
        })
        .on("update-not-available", () => {
            ipcChannelSendUpdateStatus(false);
        })
        .on("error", (error: Error) => {
            ipcChannelSendUpdateStatus(error.message);
        })
        .on("update-downloaded", (info: UpdateInfo) => {
            // forward to renderer in the same shape the Squirrel path used, so
            // ElectronPlatform's existing "New update" toast keeps working.
            global.mainWindow?.webContents.send("update-downloaded", {
                releaseNotes: typeof info.releaseNotes === "string" ? info.releaseNotes : "",
                releaseName: info.version,
                releaseDate: info.releaseDate,
                updateURL: "",
            });
        });

    // We check on a slow cadence (every hour is plenty for a desktop app), after
    // a short initial delay to let the app settle.
    setTimeout(pollForUpdates, INITIAL_UPDATE_DELAY_MS);
    setInterval(pollForUpdates, UPDATE_POLL_INTERVAL_MS);
}

ipcMain.on("install_update", installUpdate);
ipcMain.on("check_updates", () => {
    // Manual "check for updates" from the renderer.
    if (process.platform === "linux") void checkLinuxUpdate();
    else void pollForUpdates();
});
