/*
Copyright 2016-2024 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { app, ipcMain, Notification, shell } from "electron";
// electron-updater is CommonJS; this is the documented ESM interop form.
import electronUpdater, { type UpdateInfo } from "electron-updater";

import {
    type ReleaseEntry,
    type UpdateChannel,
    isPrerelease,
    releaseToOffer,
    toUpdateChannel,
    versionOfTag,
} from "./update-channel.js";

const { autoUpdater } = electronUpdater;

const UPDATE_POLL_INTERVAL_MS = 60 * 60 * 1000;
const INITIAL_UPDATE_DELAY_MS = 30 * 1000;

// Blap update source: the GitHub releases of Enkimin/blap (moved off git.utn.lol in
// 1.2.1 to take download traffic off the self-hosted forge). We resolve "latest" via
// the API, because that also gives us the release notes, and point electron-updater
// at that release's tag-specific download folder. If the API can't be reached (it is
// rate-limited to 60 unauthenticated requests an hour per address), electron-updater
// falls back to the feed baked into app-update.yml, GitHub's /releases/latest/download/.
const FORGE_BASE = "https://github.com/Enkimin/blap";
const FORGE_API = "https://api.github.com/repos/Enkimin/blap";
const HOWTO_UPDATE_URL = `${FORGE_BASE}/blob/main/HOW-TO-UPDATE.md`;

const LINUX_RELEASE_NOTES =
    "Blap can't update itself on Linux (the package is owned by your package manager " +
    "or the Flatpak sandbox). Click Update to open the one-command instructions for " +
    "your format.";

/**
 * The release's notes as written on the forge, minus the "Install" section: that one
 * lists installer file names, which mean nothing inside the app.
 */
export function notesForApp(body: string | undefined): string {
    if (!body) return "";
    const lines = body.replace(/\r\n/g, "\n").split("\n");
    const kept: string[] = [];
    let skipping = false;
    for (const line of lines) {
        const heading = /^#{1,6}\s+(.*)$/.exec(line);
        if (heading) skipping = /^install\b/i.test(heading[1].trim());
        if (!skipping) kept.push(line);
    }
    return kept.join("\n").trim();
}

/** What the Linux "update ready" dialog shows: what's new, then how to get it. */
function linuxReleaseNotes(notes: string): string {
    return `${notes ? notes + "\n\n" : ""}### How to update\n${LINUX_RELEASE_NOTES}`;
}

/** The newest release's notes, kept for the Windows path, whose installer feed carries none. */
let latestReleaseNotes = "";

/** Which releases to follow; set from the stored setting before start() and whenever it changes. */
let updateChannel: UpdateChannel = "stable";

/**
 * Follow a different update channel from now on, and look for an update on it right away
 * (someone who just picked "dev" expects the dev build to turn up, not to wait an hour).
 */
export function setUpdateChannel(value: unknown, checkNow = false): void {
    updateChannel = toUpdateChannel(value);
    if (checkNow && app.isPackaged) {
        if (process.platform === "linux") void checkLinuxUpdate();
        else void pollForUpdates();
    }
}

interface ForgeRelease {
    tag_name?: string;
    body?: string;
    draft?: boolean;
}

/**
 * The releases the current channel chooses from, or null when the forge can't be reached.
 * Stable asks for the one "latest" release, which the forge never answers with a
 * pre-release; dev reads the list of recent releases, pre-releases included.
 */
async function fetchReleases(): Promise<ReleaseEntry[] | null> {
    try {
        const path = updateChannel === "dev" ? "/releases?per_page=30" : "/releases/latest";
        const res = await fetch(`${FORGE_API}${path}`, {
            headers: { "Accept": "application/vnd.github+json", "User-Agent": "Blap-Desktop" },
            cache: "no-store",
        });
        if (!res.ok) return null;
        const answer = (await res.json()) as ForgeRelease | ForgeRelease[];
        // A "latest" answer without a tag is not a release at all: treat it like no answer.
        if (!Array.isArray(answer) && !answer?.tag_name) return null;
        return (Array.isArray(answer) ? answer : [answer])
            .filter((r) => r.tag_name && !r.draft)
            .map((r) => ({ tag: r.tag_name!, body: r.body }));
    } catch (e) {
        console.log("Couldn't resolve the newest release", e);
        return null;
    }
}

/** Resolve the newest published release on the stable channel. Returns its tag, version and notes. */
async function getLatestRelease(): Promise<{ tag: string; version: string; notes: string } | null> {
    const release = (await fetchReleases())?.[0];
    if (!release) return null;
    latestReleaseNotes = notesForApp(release.body);
    return { tag: release.tag, version: versionOfTag(release.tag), notes: latestReleaseNotes };
}

/** Where the Linux "Update" button leads: the how-to for a full release, the release page for a dev build. */
let linuxUpdateUrl = HOWTO_UPDATE_URL;

/**
 * Reply to the renderer's update check. `true` = downloading, `false` = up to date,
 * a string = error detail. (Settings > Help & About shows a spinner until one of
 * these arrives — every check path MUST end in one of them.)
 */
function ipcChannelSendUpdateStatus(status: boolean | string): void {
    global.mainWindow?.webContents.send("check_updates", status);
}

/** Tell the renderer an update is ready; it shows the "New update" toast + Settings link. */
function ipcChannelSendUpdateReady(version: string, releaseNotes = "", releaseDate = ""): void {
    global.mainWindow?.webContents.send("update-downloaded", {
        releaseNotes,
        releaseName: version,
        releaseDate,
        updateURL: "",
    });
}

function installUpdate(): void {
    if (process.platform === "linux") {
        // Nothing to install in place — hand the user the per-format commands.
        void shell.openExternal(linuxUpdateUrl);
        return;
    }
    // for some reason, quitAndInstall does not fire the
    // before-quit event, so we need to set the flag here.
    global.appQuitting = true;
    // Silent install (the NSIS wizard otherwise pops up on every update) and
    // relaunch Blap once it's done.
    autoUpdater.quitAndInstall(true, true);
}

async function pollForUpdates(): Promise<void> {
    try {
        if (updateChannel === "dev") {
            // On the dev channel we decide here what to offer and only then involve
            // electron-updater: left to its baked feed it would offer the full release to
            // someone on a dev build of it. No list, or nothing newer in it: no update.
            const offer = releaseToOffer((await fetchReleases()) ?? [], app.getVersion(), "dev");
            if (!offer) {
                ipcChannelSendUpdateStatus(false);
                return;
            }
            latestReleaseNotes = notesForApp(offer.body);
            autoUpdater.setFeedURL({ provider: "generic", url: `${FORGE_BASE}/releases/download/${offer.tag}` });
            await autoUpdater.checkForUpdates();
            return;
        }
        // Point electron-updater at the latest release's tag-specific download folder;
        // it then fetches <url>/latest.yml. When the API lookup fails we leave the feed
        // alone, so the baked app-update.yml (/releases/latest/download/) is used.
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

let lastLinuxNotifiedVersion: string | undefined;

/**
 * Linux notify-only update check.
 *
 * Linux builds can't self-install (deb/pacman are package-manager owned, flatpak
 * is sandboxed), so instead of updating in place we read the same release feed
 * the Windows updater uses and, if there's a newer version, tell the renderer
 * (same "update ready" path as Windows → the in-app toast + Settings link, whose
 * Update button opens HOW-TO-UPDATE.md with the per-format commands). When the
 * window isn't focused we also raise a desktop notification, once per version.
 *
 * @param manual true for Settings > "Check for update" — always report a result.
 */
async function checkLinuxUpdate(manual = false): Promise<void> {
    try {
        const releases = await fetchReleases();
        if (!releases) {
            if (manual) ipcChannelSendUpdateStatus("couldn't reach GitHub");
            return;
        }
        const offer = releaseToOffer(releases, app.getVersion(), updateChannel);
        if (!offer) {
            ipcChannelSendUpdateStatus(false);
            return;
        }
        const latest = { tag: offer.tag, version: versionOfTag(offer.tag), notes: notesForApp(offer.body) };
        latestReleaseNotes = latest.notes;
        // The how-to describes full releases (apt, pacman, file names); a dev build is fetched from its own page.
        linuxUpdateUrl = isPrerelease(latest.version) ? `${FORGE_BASE}/releases/tag/${latest.tag}` : HOWTO_UPDATE_URL;
        const updateUrl = linuxUpdateUrl;
        ipcChannelSendUpdateReady(latest.version, linuxReleaseNotes(latest.notes));
        const windowVisible = global.mainWindow?.isVisible() && global.mainWindow?.isFocused();
        if (!manual && !windowVisible && latest.version !== lastLinuxNotifiedVersion && Notification.isSupported()) {
            lastLinuxNotifiedVersion = latest.version;
            const notification = new Notification({
                title: `Blap ${latest.version} is available`,
                body: "Click to see how to update.",
            });
            notification.on("click", () => void shell.openExternal(updateUrl));
            notification.show();
        }
    } catch (e) {
        console.log("Couldn't check for Linux update", e);
        ipcChannelSendUpdateStatus(e instanceof Error ? e.message : String(e));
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
        setTimeout(() => void checkLinuxUpdate(), INITIAL_UPDATE_DELAY_MS);
        setInterval(() => void checkLinuxUpdate(), UPDATE_POLL_INTERVAL_MS);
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
            ipcChannelSendUpdateReady(
                info.version,
                // latest.yml carries no notes; use the ones read from the release itself
                typeof info.releaseNotes === "string" && info.releaseNotes ? info.releaseNotes : latestReleaseNotes,
                info.releaseDate,
            );
        });

    // We check on a slow cadence (every hour is plenty for a desktop app), after
    // a short initial delay to let the app settle.
    setTimeout(pollForUpdates, INITIAL_UPDATE_DELAY_MS);
    setInterval(pollForUpdates, UPDATE_POLL_INTERVAL_MS);
}

ipcMain.on("install_update", installUpdate);
ipcMain.on("check_updates", () => {
    // Manual "check for updates" from the renderer.
    if (process.platform === "linux") void checkLinuxUpdate(true);
    else void pollForUpdates();
});
