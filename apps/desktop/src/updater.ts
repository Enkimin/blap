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

// Blap update source (git.utn.lol Gitea). NOTE: Gitea/Forgejo does NOT support the
// `/releases/latest/download/<file>` alias (it 404s) — only tag-specific
// `/releases/download/<tag>/<file>` URLs work. So we resolve "latest" via the API
// and build tag-specific URLs from that, instead of relying on the broken alias.
const FORGE_BASE = "https://git.utn.lol/enki/blap";
const FORGE_API = "https://git.utn.lol/api/v1/repos/enki/blap";
const HOWTO_UPDATE_URL = `${FORGE_BASE}/src/branch/main/HOW-TO-UPDATE.md`;

/** Resolve the newest published release via the API. Returns its tag and numeric version. */
async function getLatestRelease(): Promise<{ tag: string; version: string } | null> {
    try {
        const res = await fetch(`${FORGE_API}/releases/latest?t=${Date.now()}`);
        if (!res.ok) return null;
        const rel = (await res.json()) as { tag_name?: string };
        const tag = rel.tag_name;
        if (!tag) return null;
        return { tag, version: tag.replace(/^v/, "") };
    } catch (e) {
        console.log("Couldn't resolve latest release", e);
        return null;
    }
}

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
        // Point electron-updater at the latest release's tag-specific download folder
        // (the baked app-update.yml uses the broken /latest/download/ alias, so we
        // override it here each poll). electron-updater then fetches <url>/latest.yml.
        const latest = await getLatestRelease();
        if (latest) {
            autoUpdater.setFeedURL({
                provider: "generic",
                url: `${FORGE_BASE}/releases/download/${latest.tag}`,
            });
        }
        await autoUpdater.checkForUpdates();
    } catch (e) {
        console.log("Couldn't check for update", e);
        ipcChannelSendUpdateStatus(false);
    }
}

/**
 * Compare dotted numeric versions; true if `latest` is strictly newer than `current`.
 * Pre-release aware: "1.0.6" is newer than "1.0.6-devtest", so a beta install offers
 * the matching full release (parseInt silently truncated "6-devtest" to 6 before).
 */
function isNewer(latest: string, current: string): boolean {
    const l = latest.split("-")[0].split(".").map((n) => parseInt(n, 10) || 0);
    const c = current.split("-")[0].split(".").map((n) => parseInt(n, 10) || 0);
    for (let i = 0; i < Math.max(l.length, c.length); i++) {
        const a = l[i] ?? 0;
        const b = c[i] ?? 0;
        if (a !== b) return a > b;
    }
    // Same numbers: a full release is newer than a pre-release build.
    return current.includes("-") && !latest.includes("-");
}

let lastLinuxNotifiedVersion: string | undefined;

/**
 * Linux notify-only update check.
 *
 * Linux builds can't self-install (deb/pacman are package-manager owned, flatpak
 * is sandboxed), so instead of updating in place we read the same release feed
 * the Windows updater uses and, if there's a newer version, show a desktop
 * notification that opens HOW-TO-UPDATE.md (which has the per-format commands).
 */
async function checkLinuxUpdate(): Promise<void> {
    try {
        const latest = await getLatestRelease();
        if (!latest || !isNewer(latest.version, app.getVersion())) return;
        if (latest.version === lastLinuxNotifiedVersion) return; // don't nag every poll
        lastLinuxNotifiedVersion = latest.version;
        if (!Notification.isSupported()) return;
        const notification = new Notification({
            title: `Blap ${latest.version} is available`,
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
 * in at package time from the electron-builder `publish` config), which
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
