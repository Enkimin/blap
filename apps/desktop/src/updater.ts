/*
Copyright 2016-2024 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { app, ipcMain } from "electron";
// electron-updater is CommonJS; this is the documented ESM interop form.
import electronUpdater, { type UpdateInfo } from "electron-updater";

const { autoUpdater } = electronUpdater;

const UPDATE_POLL_INTERVAL_MS = 60 * 60 * 1000;
const INITIAL_UPDATE_DELAY_MS = 30 * 1000;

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

/**
 * Start the auto-updater.
 *
 * Uses electron-updater, which reads its feed from `app-update.yml` baked in at
 * package time from the electron-builder `publish` config (a Codeberg release
 * "latest/download" URL). No runtime feed URL is needed.
 *
 * Notes:
 *  - Only works for packaged builds (dev has no app-update.yml).
 *  - On Linux, electron-updater only supports AppImage; deb/flatpak update via
 *    their own channels, so this no-ops there.
 *  - macOS would need a signed build + zip target to update.
 */
export async function start(): Promise<void> {
    if (!app.isPackaged) {
        console.log("Auto update disabled: app is not packaged");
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
ipcMain.on("check_updates", pollForUpdates);
