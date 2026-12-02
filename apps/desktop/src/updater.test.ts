/*
Copyright 2026 Blap contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type BrowserWindow } from "electron";

const HOWTO_URL = "https://github.com/Enkimin/blap/blob/main/HOW-TO-UPDATE.md";
const LATEST_RELEASE_API = "https://api.github.com/repos/Enkimin/blap/releases/latest";
const THIRTY_SECONDS = 30 * 1000;
const ONE_HOUR = 60 * 60 * 1000;

const mocks = vi.hoisted(() => {
    const ipcHandlers = new Map<string, (...args: unknown[]) => void>();
    const updaterHandlers = new Map<string, (...args: unknown[]) => void>();
    const notifications: { options: { title: string; body: string }; handlers: Map<string, () => void> }[] = [];

    const autoUpdater = {
        autoDownload: false,
        autoInstallOnAppQuit: false,
        logger: undefined as unknown,
        on: vi.fn((event: string, handler: (...args: unknown[]) => void) => {
            updaterHandlers.set(event, handler);
            return autoUpdater;
        }),
        setFeedURL: vi.fn(),
        checkForUpdates: vi.fn(),
        quitAndInstall: vi.fn(),
    };

    return {
        ipcHandlers,
        updaterHandlers,
        notifications,
        autoUpdater,
        app: { isPackaged: true, getVersion: vi.fn(() => "1.2.2"), quit: vi.fn() },
        shell: { openExternal: vi.fn(async () => {}) },
        clipboard: { writeText: vi.fn() },
        showMessageBox: vi.fn(async () => ({ response: 2 })),
        runFlatpakUpdate: vi.fn(),
        relaunchLatest: vi.fn(),
        notificationSupported: vi.fn(() => true),
        notificationShow: vi.fn(),
    };
});

vi.mock("electron", () => ({
    app: mocks.app,
    shell: mocks.shell,
    clipboard: mocks.clipboard,
    dialog: { showMessageBox: mocks.showMessageBox },
    ipcMain: {
        on: (channel: string, handler: (...args: unknown[]) => void): void => {
            mocks.ipcHandlers.set(channel, handler);
        },
    },
    Notification: class {
        public static isSupported = mocks.notificationSupported;
        private readonly handlers = new Map<string, () => void>();
        public constructor(options: { title: string; body: string }) {
            mocks.notifications.push({ options, handlers: this.handlers });
        }
        public on(event: string, handler: () => void): void {
            this.handlers.set(event, handler);
        }
        public show = mocks.notificationShow;
    },
}));

vi.mock("electron-updater", () => ({ default: { autoUpdater: mocks.autoUpdater } }));

// The real Flatpak detection; the portal update and the relaunch are mocked.
vi.mock("./flatpak-update.js", async (importOriginal) => ({
    ...(await importOriginal<typeof import("./flatpak-update.js")>()),
    runFlatpakUpdate: mocks.runFlatpakUpdate,
    relaunchLatest: mocks.relaunchLatest,
}));

/** Make the forge's "latest release" lookup answer with this release. */
function mockLatestRelease(release: { tag_name?: string; body?: string } | null, ok = true): void {
    vi.mocked(fetch).mockResolvedValue({ ok, json: async () => release } as Response);
}

/** What the renderer was told in answer to an update check. */
function updateStatuses(send: ReturnType<typeof vi.fn>): unknown[] {
    return send.mock.calls.filter(([channel]) => channel === "check_updates").map(([, status]) => status);
}

/** The "update ready" payloads the renderer was sent. */
function updatesReady(send: ReturnType<typeof vi.fn>): Record<string, string>[] {
    return send.mock.calls.filter(([channel]) => channel === "update-downloaded").map(([, payload]) => payload);
}

describe("updater", () => {
    let updater: typeof import("./updater.js");
    let send: ReturnType<typeof vi.fn>;
    let setProgressBar: ReturnType<typeof vi.fn>;
    let windowVisible: boolean;
    let windowFocused: boolean;

    const setPlatform = (platform: NodeJS.Platform): void => {
        vi.spyOn(process, "platform", "get").mockReturnValue(platform);
    };

    /** Ask for an update check the way Settings > "Check for update" does, and let it finish. */
    const manualCheck = async (): Promise<void> => {
        mocks.ipcHandlers.get("check_updates")!();
        await vi.advanceTimersByTimeAsync(0);
    };

    beforeEach(async () => {
        vi.useFakeTimers();
        vi.resetModules();
        vi.clearAllMocks();
        mocks.ipcHandlers.clear();
        mocks.updaterHandlers.clear();
        mocks.notifications.length = 0;
        mocks.app.isPackaged = true;
        mocks.app.getVersion.mockReturnValue("1.2.2");
        mocks.notificationSupported.mockReturnValue(true);
        mocks.autoUpdater.checkForUpdates.mockResolvedValue(null);

        vi.stubGlobal("fetch", vi.fn());
        vi.spyOn(console, "log").mockImplementation(() => {});

        send = vi.fn();
        setProgressBar = vi.fn();
        windowVisible = true;
        windowFocused = true;
        global.mainWindow = {
            webContents: { send },
            setProgressBar,
            show: vi.fn(),
            focus: vi.fn(),
            isVisible: () => windowVisible,
            isFocused: () => windowFocused,
        } as unknown as BrowserWindow;
        global.appQuitting = false;

        setPlatform("linux");
        // a fresh copy each time: the module remembers the last notes and the last version it announced
        updater = await import("./updater.js");
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
        vi.unstubAllEnvs();
        vi.restoreAllMocks();
    });

    describe("notesForApp", () => {
        it("returns nothing for a release without notes", () => {
            expect(updater.notesForApp(undefined)).toBe("");
            expect(updater.notesForApp("")).toBe("");
        });

        it("keeps notes that have no install section as they are", () => {
            expect(updater.notesForApp("## What's new\n- Themes\n- Faster search")).toBe(
                "## What's new\n- Themes\n- Faster search",
            );
        });

        it("drops the install section, up to the next heading", () => {
            const body = [
                "## What's new",
                "- Themes",
                "",
                "## Install",
                "- Blap-1.2.3-Setup.exe",
                "- blap_1.2.3_amd64.deb",
                "",
                "## Fixes",
                "- Mark as read",
            ].join("\n");
            expect(updater.notesForApp(body)).toBe("## What's new\n- Themes\n\n## Fixes\n- Mark as read");
        });

        it("drops an install section at the end of the notes", () => {
            expect(updater.notesForApp("## What's new\n- Themes\n\n## Install\n- Blap.exe\n")).toBe(
                "## What's new\n- Themes",
            );
        });

        it.each(["# install", "### INSTALL", "## Install on Linux", "#### Install:"])(
            "treats %j as an install heading",
            (heading) => {
                expect(updater.notesForApp(`## New\nA\n${heading}\nfile.exe`)).toBe("## New\nA");
            },
        );

        it.each(["## Uninstall", "## Reinstalling", "Install this by hand", "##Install"])(
            "does not treat %j as an install heading",
            (line) => {
                expect(updater.notesForApp(`## New\nA\n${line}\nB`)).toBe(`## New\nA\n${line}\nB`);
            },
        );

        it("handles Windows line endings", () => {
            expect(updater.notesForApp("## New\r\n- A\r\n## Install\r\n- Blap.exe\r\n## Fixes\r\n- B")).toBe(
                "## New\n- A\n## Fixes\n- B",
            );
        });
    });

    describe("start", () => {
        it("does nothing for a build that is not packaged", async () => {
            mocks.app.isPackaged = false;
            await updater.start();
            await vi.advanceTimersByTimeAsync(2 * ONE_HOUR);

            expect(fetch).not.toHaveBeenCalled();
            expect(mocks.autoUpdater.on).not.toHaveBeenCalled();
            expect(mocks.autoUpdater.checkForUpdates).not.toHaveBeenCalled();
        });

        it("on Linux checks after a short delay and then every hour, without electron-updater", async () => {
            mockLatestRelease({ tag_name: "v1.2.2" });
            await updater.start();
            expect(fetch).not.toHaveBeenCalled();

            await vi.advanceTimersByTimeAsync(THIRTY_SECONDS);
            expect(fetch).toHaveBeenCalledTimes(1);
            expect(vi.mocked(fetch).mock.calls[0][0]).toBe(LATEST_RELEASE_API);

            await vi.advanceTimersByTimeAsync(ONE_HOUR);
            expect(fetch).toHaveBeenCalledTimes(2);

            expect(mocks.autoUpdater.on).not.toHaveBeenCalled();
            expect(mocks.autoUpdater.checkForUpdates).not.toHaveBeenCalled();
        });

        it("on Windows checks through electron-updater after a short delay and then every hour", async () => {
            setPlatform("win32");
            mockLatestRelease({ tag_name: "v1.2.3" });
            await updater.start();

            expect(mocks.autoUpdater.autoDownload).toBe(true);
            expect(mocks.autoUpdater.autoInstallOnAppQuit).toBe(true);
            expect(mocks.autoUpdater.checkForUpdates).not.toHaveBeenCalled();

            await vi.advanceTimersByTimeAsync(THIRTY_SECONDS);
            expect(mocks.autoUpdater.checkForUpdates).toHaveBeenCalledTimes(1);

            await vi.advanceTimersByTimeAsync(ONE_HOUR);
            expect(mocks.autoUpdater.checkForUpdates).toHaveBeenCalledTimes(2);
        });
    });

    describe("on Linux", () => {
        it.each([
            // newest release, installed version, is an update offered?
            ["v1.2.3", "1.2.2", true],
            ["1.2.3", "1.2.2", true],
            ["v1.3.0", "1.2.9", true],
            ["v2.0.0", "1.99.99", true],
            ["v1.10.0", "1.9.9", true],
            ["v1.2.2.1", "1.2.2", true],
            ["v1.2.2", "1.2.2", false],
            ["v1.2", "1.2.0", false],
            ["v1.2.1", "1.2.2", false],
            ["v1.9.9", "1.10.0", false],
            // a devtest build is offered the full release of the same number...
            ["v1.2.2", "1.2.2-devtest1", true],
            // ...but not another devtest of the same number, nor an older release
            ["v1.2.2-devtest2", "1.2.2-devtest1", false],
            ["v1.2.1", "1.2.2-devtest1", false],
            // the stable channel never offers a pre-release, even one the forge calls "latest"
            ["v1.2.3-devtest1", "1.2.2", false],
        ])("with %s published and %s installed, offers an update: %s", async (tag, installed, offered) => {
            mocks.app.getVersion.mockReturnValue(installed);
            mockLatestRelease({ tag_name: tag });

            await manualCheck();

            if (offered) {
                expect(updatesReady(send)).toHaveLength(1);
                expect(updatesReady(send)[0].releaseName).toBe(tag.replace(/^v/, ""));
                expect(updateStatuses(send)).toEqual([]);
            } else {
                expect(updatesReady(send)).toEqual([]);
                expect(updateStatuses(send)).toEqual([false]);
            }
        });

        it("shows what is new and then how to update", async () => {
            mockLatestRelease({ tag_name: "v1.2.3", body: "## What's new\n- Themes\n\n## Install\n- Blap.exe" });

            await manualCheck();

            const [ready] = updatesReady(send);
            expect(ready.releaseNotes).toMatch(/^## What's new\n- Themes\n\n### How to update\n/);
            expect(ready.releaseNotes).toContain("Blap can't update itself on Linux");
            expect(ready.releaseNotes).not.toContain("Blap.exe");
            expect(ready.updateURL).toBe("");
        });

        it("still explains how to update when the release has no notes", async () => {
            mockLatestRelease({ tag_name: "v1.2.3" });

            await manualCheck();

            expect(updatesReady(send)[0].releaseNotes).toMatch(/^### How to update\n/);
        });

        it("asks the forge without using a cached answer", async () => {
            mockLatestRelease({ tag_name: "v1.2.2" });
            await manualCheck();

            expect(fetch).toHaveBeenCalledWith(LATEST_RELEASE_API, expect.objectContaining({ cache: "no-store" }));
        });

        it.each([
            ["the forge answers with an error", () => mockLatestRelease(null, false)],
            ["the release has no tag", () => mockLatestRelease({ body: "notes" })],
            ["the network is down", () => vi.mocked(fetch).mockRejectedValue(new Error("offline"))],
        ])("tells a manual check that GitHub could not be reached when %s", async (_name, arrange) => {
            arrange();
            await manualCheck();

            expect(updateStatuses(send)).toEqual(["couldn't reach GitHub"]);
            expect(updatesReady(send)).toEqual([]);
        });

        it("stays quiet when a background check cannot reach GitHub", async () => {
            mockLatestRelease(null, false);
            await updater.start();
            await vi.advanceTimersByTimeAsync(THIRTY_SECONDS);

            expect(fetch).toHaveBeenCalledTimes(1);
            expect(send).not.toHaveBeenCalled();
        });

        it("reports the reason when the check itself fails", async () => {
            mockLatestRelease({ tag_name: "v1.2.3" });
            mocks.app.getVersion.mockImplementation(() => {
                throw new Error("no version");
            });

            await manualCheck();

            expect(updateStatuses(send)).toEqual(["no version"]);
        });

        describe("desktop notification", () => {
            beforeEach(async () => {
                mockLatestRelease({ tag_name: "v1.2.3" });
                windowFocused = false;
                await updater.start();
            });

            it("is raised by a background check while the window is not focused", async () => {
                await vi.advanceTimersByTimeAsync(THIRTY_SECONDS);

                expect(mocks.notifications).toHaveLength(1);
                expect(mocks.notifications[0].options.title).toBe("Blap 1.2.3 is available");
                expect(mocks.notificationShow).toHaveBeenCalledTimes(1);
                // the in-app toast is offered as well
                expect(updatesReady(send)).toHaveLength(1);
            });

            it("opens the how-to-update page when clicked", async () => {
                await vi.advanceTimersByTimeAsync(THIRTY_SECONDS);
                mocks.notifications[0].handlers.get("click")!();

                expect(mocks.shell.openExternal).toHaveBeenCalledWith(HOWTO_URL);
            });

            it("is raised once per version, however many checks find it", async () => {
                await vi.advanceTimersByTimeAsync(THIRTY_SECONDS + 3 * ONE_HOUR);

                expect(fetch).toHaveBeenCalledTimes(4);
                expect(mocks.notifications).toHaveLength(1);
                // the renderer is still told each time, so the toast survives a reload
                expect(updatesReady(send)).toHaveLength(4);
            });

            it("is raised again for a newer version", async () => {
                await vi.advanceTimersByTimeAsync(THIRTY_SECONDS);
                mockLatestRelease({ tag_name: "v1.2.4" });
                await vi.advanceTimersByTimeAsync(ONE_HOUR);

                expect(mocks.notifications.map((n) => n.options.title)).toEqual([
                    "Blap 1.2.3 is available",
                    "Blap 1.2.4 is available",
                ]);
            });

            it("is not raised while the window is visible and focused", async () => {
                windowFocused = true;
                await vi.advanceTimersByTimeAsync(THIRTY_SECONDS);

                expect(mocks.notifications).toHaveLength(0);
                expect(updatesReady(send)).toHaveLength(1);
            });

            it("is raised when the window is focused but hidden", async () => {
                windowFocused = true;
                windowVisible = false;
                await vi.advanceTimersByTimeAsync(THIRTY_SECONDS);

                expect(mocks.notifications).toHaveLength(1);
            });

            it("is not raised by a manual check", async () => {
                await manualCheck();

                expect(mocks.notifications).toHaveLength(0);
                expect(updatesReady(send)).toHaveLength(1);
            });

            it("is not raised where the desktop has no notifications", async () => {
                mocks.notificationSupported.mockReturnValue(false);
                await vi.advanceTimersByTimeAsync(THIRTY_SECONDS);

                expect(mocks.notifications).toHaveLength(0);
                expect(updatesReady(send)).toHaveLength(1);
            });
        });

        it("opens the how-to-update page instead of installing", () => {
            mocks.ipcHandlers.get("install_update")!();

            expect(mocks.shell.openExternal).toHaveBeenCalledWith(HOWTO_URL);
            expect(mocks.autoUpdater.quitAndInstall).not.toHaveBeenCalled();
            expect(global.appQuitting).toBe(false);
        });
    });

    describe("on Windows", () => {
        beforeEach(() => {
            setPlatform("win32");
        });

        it("points electron-updater at the newest release's own download folder", async () => {
            mockLatestRelease({ tag_name: "v1.2.3" });

            await manualCheck();

            expect(mocks.autoUpdater.setFeedURL).toHaveBeenCalledWith({
                provider: "generic",
                url: "https://github.com/Enkimin/blap/releases/download/v1.2.3",
            });
            expect(mocks.autoUpdater.checkForUpdates).toHaveBeenCalledTimes(1);
            expect(mocks.autoUpdater.setFeedURL.mock.invocationCallOrder[0]).toBeLessThan(
                mocks.autoUpdater.checkForUpdates.mock.invocationCallOrder[0],
            );
        });

        it("falls back to the feed baked into the build when the forge cannot be reached", async () => {
            mockLatestRelease(null, false);

            await manualCheck();

            expect(mocks.autoUpdater.setFeedURL).not.toHaveBeenCalled();
            expect(mocks.autoUpdater.checkForUpdates).toHaveBeenCalledTimes(1);
            // electron-updater's own events answer the renderer, so nothing is sent from here
            expect(send).not.toHaveBeenCalled();
        });

        it("tells the renderer it is up to date when the check throws", async () => {
            mockLatestRelease({ tag_name: "v1.2.3" });
            mocks.autoUpdater.checkForUpdates.mockRejectedValue(new Error("no latest.yml"));

            await manualCheck();

            expect(updateStatuses(send)).toEqual([false]);
        });

        it("does not raise the Linux desktop notification", async () => {
            mockLatestRelease({ tag_name: "v1.2.3" });
            windowFocused = false;
            await updater.start();
            await vi.advanceTimersByTimeAsync(THIRTY_SECONDS);

            expect(mocks.notifications).toHaveLength(0);
        });

        describe("electron-updater events", () => {
            beforeEach(async () => {
                await updater.start();
            });

            it("report a download in progress", () => {
                mocks.updaterHandlers.get("update-available")!();
                expect(updateStatuses(send)).toEqual([true]);
            });

            it("report being up to date", () => {
                mocks.updaterHandlers.get("update-not-available")!();
                expect(updateStatuses(send)).toEqual([false]);
            });

            it("report the error text", () => {
                mocks.updaterHandlers.get("error")!(new Error("sha512 checksum mismatch"));
                expect(updateStatuses(send)).toEqual(["sha512 checksum mismatch"]);
            });

            it("hand over the release's own notes, as the installer feed carries none", async () => {
                mockLatestRelease({ tag_name: "v1.2.3", body: "## What's new\n- Themes\n\n## Install\n- Blap.exe" });
                await manualCheck();

                mocks.updaterHandlers.get("update-downloaded")!({
                    version: "1.2.3",
                    releaseDate: "2026-11-30T00:00:00.000Z",
                });

                expect(updatesReady(send)).toEqual([
                    {
                        releaseName: "1.2.3",
                        releaseNotes: "## What's new\n- Themes",
                        releaseDate: "2026-11-30T00:00:00.000Z",
                        updateURL: "",
                    },
                ]);
            });

            it("prefer notes carried by the installer feed when there are some", async () => {
                mockLatestRelease({ tag_name: "v1.2.3", body: "From the release" });
                await manualCheck();

                mocks.updaterHandlers.get("update-downloaded")!({ version: "1.2.3", releaseNotes: "From the feed" });

                expect(updatesReady(send)[0].releaseNotes).toBe("From the feed");
            });

            it("hand over empty notes when neither source has any", () => {
                mocks.updaterHandlers.get("update-downloaded")!({ version: "1.2.3", releaseNotes: null });

                expect(updatesReady(send)[0]).toEqual({
                    releaseName: "1.2.3",
                    releaseNotes: "",
                    releaseDate: "",
                    updateURL: "",
                });
            });
        });

        it("installs silently and relaunches", () => {
            mocks.ipcHandlers.get("install_update")!();

            // quitAndInstall does not fire before-quit, so the flag has to be set by hand
            expect(global.appQuitting).toBe(true);
            expect(mocks.autoUpdater.quitAndInstall).toHaveBeenCalledWith(true, true);
            expect(mocks.shell.openExternal).not.toHaveBeenCalled();
        });
    });

    describe("on the dev channel", () => {
        const RELEASE_LIST_API = "https://api.github.com/repos/Enkimin/blap/releases?per_page=30";
        /** Make the forge's release list answer with these releases. */
        const mockReleaseList = (...tags: string[]): void => {
            vi.mocked(fetch).mockResolvedValue({
                ok: true,
                json: async () => tags.map((tag_name) => ({ tag_name, body: `notes of ${tag_name}` })),
            } as Response);
        };

        beforeEach(() => {
            updater.setUpdateChannel("dev");
            mocks.app.getVersion.mockReturnValue("1.2.4");
        });

        it("reads the release list, pre-releases included, instead of the latest release", async () => {
            mockReleaseList("v1.2.4");
            await manualCheck();

            expect(fetch).toHaveBeenCalledWith(RELEASE_LIST_API, expect.objectContaining({ cache: "no-store" }));
        });

        it("on Linux offers the newest dev build and sends the Update button to its release page", async () => {
            mockReleaseList("v1.2.4", "v1.2.5-dev.2", "v1.2.5-dev.1");
            await manualCheck();

            expect(updatesReady(send)).toHaveLength(1);
            expect(updatesReady(send)[0].releaseName).toBe("1.2.5-dev.2");
            expect(updatesReady(send)[0].releaseNotes).toMatch(/^notes of v1\.2\.5-dev\.2/);

            mocks.ipcHandlers.get("install_update")!();
            expect(mocks.shell.openExternal).toHaveBeenCalledWith(
                "https://github.com/Enkimin/blap/releases/tag/v1.2.5-dev.2",
            );
        });

        it("on Linux sends the Update button to the how-to page when the newest thing is a full release", async () => {
            mockReleaseList("v1.2.5", "v1.2.5-dev.2");
            await manualCheck();

            mocks.ipcHandlers.get("install_update")!();
            expect(mocks.shell.openExternal).toHaveBeenCalledWith(HOWTO_URL);
        });

        it("does not offer a dev build the full release with the same numbers", async () => {
            mocks.app.getVersion.mockReturnValue("1.2.5-dev.2");
            mockReleaseList("v1.2.5", "v1.2.5-dev.2", "v1.2.4");
            await manualCheck();

            expect(updatesReady(send)).toEqual([]);
            expect(updateStatuses(send)).toEqual([false]);
        });

        it("ignores a draft release", async () => {
            vi.mocked(fetch).mockResolvedValue({
                ok: true,
                json: async () => [{ tag_name: "v1.2.5-dev.1", draft: true }, { tag_name: "v1.2.4" }],
            } as Response);
            await manualCheck();

            expect(updatesReady(send)).toEqual([]);
        });

        it("on Windows points electron-updater at the dev build's download folder", async () => {
            setPlatform("win32");
            mockReleaseList("v1.2.4", "v1.2.5-dev.1");
            await manualCheck();

            expect(mocks.autoUpdater.setFeedURL).toHaveBeenCalledWith({
                provider: "generic",
                url: "https://github.com/Enkimin/blap/releases/download/v1.2.5-dev.1",
            });
            expect(mocks.autoUpdater.checkForUpdates).toHaveBeenCalledTimes(1);
        });

        it.each([
            ["there is nothing newer", () => mockReleaseList("v1.2.4")],
            ["the forge cannot be reached", () => vi.mocked(fetch).mockRejectedValue(new Error("offline"))],
        ])("on Windows leaves electron-updater and its baked stable feed alone when %s", async (_name, arrange) => {
            setPlatform("win32");
            arrange();
            await manualCheck();

            expect(mocks.autoUpdater.checkForUpdates).not.toHaveBeenCalled();
            expect(updateStatuses(send)).toEqual([false]);
        });

        it("goes back to full releases only when the channel is set to stable again", async () => {
            updater.setUpdateChannel("stable");
            mockLatestRelease({ tag_name: "v1.2.4" });
            await manualCheck();

            expect(fetch).toHaveBeenCalledWith(LATEST_RELEASE_API, expect.anything());
            expect(updateStatuses(send)).toEqual([false]);
        });
    });

    describe("setUpdateChannel", () => {
        it("looks for an update straight away when asked to", async () => {
            mockLatestRelease({ tag_name: "v1.2.3" });
            updater.setUpdateChannel("stable", true);
            await vi.advanceTimersByTimeAsync(0);

            expect(fetch).toHaveBeenCalledTimes(1);
            expect(updatesReady(send)).toHaveLength(1);
        });

        it("does not check by itself otherwise, or in a build that is not packaged", async () => {
            updater.setUpdateChannel("dev");
            mocks.app.isPackaged = false;
            updater.setUpdateChannel("dev", true);
            await vi.advanceTimersByTimeAsync(0);

            expect(fetch).not.toHaveBeenCalled();
        });
    });

    describe("as a Flatpak", () => {
        const RELEASE = { tag_name: "v1.2.3", body: "## What's new\n- Themes\n\n## Install\n- Blap.exe" };

        beforeEach(() => {
            vi.stubEnv("FLATPAK_ID", "lol.utn.blap");
            mocks.runFlatpakUpdate.mockImplementation(async (onProgress: (p: number) => void) => {
                onProgress(40);
                onProgress(100);
                return { status: "done" };
            });
        });

        /** Offer RELEASE, then press Update the way the toast does, and let it finish. */
        const offerAndInstall = async (): Promise<void> => {
            mockLatestRelease(RELEASE);
            await manualCheck();
            mocks.ipcHandlers.get("install_update")!();
            await vi.advanceTimersByTimeAsync(0);
        };

        it("offers a full release with its notes and no how-to-update text", async () => {
            mockLatestRelease(RELEASE);
            await manualCheck();

            expect(updatesReady(send)).toEqual([
                { releaseName: "1.2.3", releaseNotes: "## What's new\n- Themes", releaseDate: "", updateURL: "" },
            ]);
        });

        it("installs through Flatpak with progress, then starts the new version and quits", async () => {
            await offerAndInstall();

            expect(mocks.runFlatpakUpdate).toHaveBeenCalledTimes(1);
            expect(updateStatuses(send)).toEqual([true]);
            expect(setProgressBar.mock.calls.map(([v]) => v)).toEqual([0.01, 0.4, 1, -1]);
            expect(mocks.relaunchLatest).toHaveBeenCalledTimes(1);
            expect(mocks.app.quit).toHaveBeenCalledTimes(1);
            expect(mocks.relaunchLatest.mock.invocationCallOrder[0]).toBeLessThan(
                mocks.app.quit.mock.invocationCallOrder[0],
            );
            expect(mocks.shell.openExternal).not.toHaveBeenCalled();
        });

        it("runs one install at a time, and doesn't check again meanwhile", async () => {
            let finish!: (r: unknown) => void;
            mocks.runFlatpakUpdate.mockReturnValue(new Promise((resolve) => (finish = resolve)));
            await offerAndInstall();
            mocks.ipcHandlers.get("install_update")!();
            await manualCheck();
            finish({ status: "done" });
            await vi.advanceTimersByTimeAsync(0);

            expect(mocks.runFlatpakUpdate).toHaveBeenCalledTimes(1);
            expect(fetch).toHaveBeenCalledTimes(1);
            expect(mocks.app.quit).toHaveBeenCalledTimes(1);
        });

        it("doesn't install a release it no longer offers", async () => {
            mockLatestRelease(RELEASE);
            await manualCheck();
            mockLatestRelease({ tag_name: "v1.2.2" });
            await manualCheck();
            mocks.ipcHandlers.get("install_update")!();

            expect(mocks.runFlatpakUpdate).not.toHaveBeenCalled();
            expect(mocks.shell.openExternal).toHaveBeenCalledWith(HOWTO_URL);
        });

        it("keeps sending dev builds to their release page (the repository only has full releases)", async () => {
            updater.setUpdateChannel("dev");
            vi.mocked(fetch).mockResolvedValue({
                ok: true,
                json: async () => [{ tag_name: "v1.2.5-dev.1", body: "dev notes" }],
            } as Response);
            await manualCheck();

            expect(updatesReady(send)[0].releaseNotes).toContain("### How to update");
            mocks.ipcHandlers.get("install_update")!();
            expect(mocks.runFlatpakUpdate).not.toHaveBeenCalled();
            expect(mocks.shell.openExternal).toHaveBeenCalledWith(
                "https://github.com/Enkimin/blap/releases/tag/v1.2.5-dev.1",
            );
        });

        describe("when Flatpak finds nothing to install (an install from a .flatpak file)", () => {
            beforeEach(() => {
                mocks.runFlatpakUpdate.mockResolvedValue({ status: "nothing" });
            });

            it("explains how to move onto the repository, with the commands", async () => {
                await offerAndInstall();

                const [, options] = mocks.showMessageBox.mock.calls[0] as unknown as [
                    unknown,
                    Electron.MessageBoxOptions,
                ];
                expect(options.detail).toContain(
                    "flatpak remote-add --user --if-not-exists blap https://blap.utn.lol/flatpak/blap.flatpakrepo",
                );
                expect(options.detail).toContain("flatpak install --user --reinstall blap lol.utn.blap");
                expect(mocks.relaunchLatest).not.toHaveBeenCalled();
                expect(mocks.app.quit).not.toHaveBeenCalled();
                expect(setProgressBar).toHaveBeenLastCalledWith(-1);
            });

            it("copies the commands", async () => {
                mocks.showMessageBox.mockResolvedValueOnce({ response: 0 });
                await offerAndInstall();

                expect(mocks.clipboard.writeText).toHaveBeenCalledWith(
                    expect.stringContaining("flatpak install --user --reinstall blap lol.utn.blap"),
                );
            });

            it("opens the how-to page", async () => {
                mocks.showMessageBox.mockResolvedValueOnce({ response: 1 });
                await offerAndInstall();

                expect(mocks.shell.openExternal).toHaveBeenCalledWith(HOWTO_URL);
            });
        });

        describe("when the install fails", () => {
            beforeEach(() => {
                mocks.runFlatpakUpdate.mockResolvedValue({ status: "failed", message: "No space left on device" });
            });

            it("says why, in Settings and in a dialog, and keeps running", async () => {
                await offerAndInstall();

                expect(updateStatuses(send)).toEqual([true, "No space left on device"]);
                const [, options] = mocks.showMessageBox.mock.calls[0] as unknown as [
                    unknown,
                    Electron.MessageBoxOptions,
                ];
                expect(options.type).toBe("error");
                expect(options.detail).toContain("No space left on device");
                expect(mocks.app.quit).not.toHaveBeenCalled();
            });

            it("tries again when asked", async () => {
                mocks.showMessageBox.mockResolvedValueOnce({ response: 0 });
                mocks.runFlatpakUpdate
                    .mockResolvedValueOnce({ status: "failed", message: "offline" })
                    .mockResolvedValueOnce({ status: "done" });
                await offerAndInstall();

                expect(mocks.runFlatpakUpdate).toHaveBeenCalledTimes(2);
                expect(mocks.app.quit).toHaveBeenCalledTimes(1);
            });

            it("opens the how-to page when asked to update by hand", async () => {
                mocks.showMessageBox.mockResolvedValueOnce({ response: 1 });
                await offerAndInstall();

                expect(mocks.shell.openExternal).toHaveBeenCalledWith(HOWTO_URL);
            });
        });

        it("raises a desktop notification that brings Blap up instead of the how-to page", async () => {
            mockLatestRelease(RELEASE);
            windowFocused = false;
            await updater.start();
            await vi.advanceTimersByTimeAsync(THIRTY_SECONDS);

            expect(mocks.notifications[0].options).toEqual({
                title: "Blap 1.2.3 is available",
                body: "Open Blap and click Update to install it.",
            });
            mocks.notifications[0].handlers.get("click")!();
            expect(global.mainWindow!.show).toHaveBeenCalled();
            expect(mocks.shell.openExternal).not.toHaveBeenCalled();
        });
    });

    it("does not fail when there is no window to tell", async () => {
        global.mainWindow = null;
        mockLatestRelease({ tag_name: "v1.2.3" });

        await manualCheck();

        expect(fetch).toHaveBeenCalledTimes(1);
    });
});
