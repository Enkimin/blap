/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import * as os from "node:os";
import * as fs from "node:fs";
import * as fsp from "node:fs/promises";
import path from "node:path";
import {
    type Configuration as BaseConfiguration,
    type AfterPackContext,
    type BeforeBuildContext,
    Arch,
    log,
} from "electron-builder";
import { LogMessageByKey } from "app-builder-lib/out/node-module-collector/moduleManager.js";

/**
 * This script has different outputs depending on your os platform.
 *
 * On Windows:
 *  Passes $ED_SIGNTOOL_THUMBPRINT and $ED_SIGNTOOL_SUBJECT_NAME to
 *      build.win.signtoolOptions.signingHashAlgorithms and build.win.signtoolOptions.certificateSubjectName respectively if specified.
 *
 * On Linux:
 *  Replaces spaces in the product name with dashes as spaces in paths can cause issues
 *  Passes $ED_DEBIAN_CHANGELOG to build.deb.fpm if specified
 */

/**
 * Interface describing relevant fields of the package.json file.
 */
interface Pkg {
    version: string;
}

/**
 * Base metadata fields, used in both package.json and the variant configuration.
 */
interface Metadata {
    name: string;
    productName: string;
    description: string;
}

/**
 * Extra metadata fields that are injected into the build to pass to the app at runtime.
 */
interface ExtraMetadata extends Metadata {
    desktopName: string;
    electron_appId: string;
    electron_protocol: string;
    electron_windows_cert_sn?: string;
}

/**
 * Interface describing the variant configuration format.
 */
interface Variant extends Metadata {
    "appId": string;
    "linux.executableName"?: string;
    "linux.deb.name"?: string;
    "protocols": string[];
}

type Writable<T> = NonNullable<
    // eslint-disable-next-line @typescript-eslint/no-unsafe-function-type
    T extends Function ? T : T extends object ? { -readonly [K in keyof T]: Writable<T[K]> } : T
>;

// Load the default variant as a base configuration
const DEFAULT_VARIANT = path.join("element.io", "release", "build.json");
let variant: Variant = JSON.parse(fs.readFileSync(DEFAULT_VARIANT, "utf8"));

/**
 * If a variant is specified, we will use it to override the build-specific values.
 * This allows us to have different builds for different purposes (e.g. stable, nightly).
 */
if (process.env.VARIANT_PATH) {
    console.log(`Using variant configuration from '${process.env.VARIANT_PATH}':`);
    variant = {
        ...variant,
        ...JSON.parse(fs.readFileSync(process.env.VARIANT_PATH, "utf8")),
    };
} else {
    console.warn(`No VARIANT_PATH specified, using default variant configuration '${DEFAULT_VARIANT}':`);
}

for (const key in variant) {
    console.log(`${key}: ${variant[key as keyof Variant]}`);
}

interface Configuration extends BaseConfiguration {
    extraMetadata: Partial<Pick<Pkg, "version">> & ExtraMetadata;
    linux: BaseConfiguration["linux"];
    win: BaseConfiguration["win"];
    mac: BaseConfiguration["mac"];
    deb: {
        fpm: string[];
    } & BaseConfiguration["deb"];
}

/**
 * @type {import('electron-builder').Configuration}
 * @see https://www.electron.build/configuration/configuration
 */
// Blap: true when building the Windows target on a non-Windows host (our release flow).
const blapCrossBuildingWindows = process.platform !== "win32" && process.argv.includes("--win");

const config: Omit<Writable<Configuration>, "electronFuses"> & {
    // Make all fuses required to ensure they are all explicitly specified
    electronFuses: Required<Configuration["electronFuses"]>;
} = {
    appId: variant.appId,
    asarUnpack: "**/*.node",
    electronFuses: {
        enableCookieEncryption: true,
        onlyLoadAppFromAsar: true,
        grantFileProtocolExtraPrivileges: false,

        runAsNode: false,
        enableNodeOptionsEnvironmentVariable: false,
        enableNodeCliInspectArguments: false,
        // We need to reset the signature if we are not signing on darwin otherwise it won't launch
        resetAdHocDarwinSignature: !process.env.APPLE_TEAM_ID,

        loadBrowserProcessSpecificV8Snapshot: false,
        enableEmbeddedAsarIntegrityValidation: true,
    },
    files: ["package.json", "lib/**"],
    extraResources: ["build/icon.*", "webapp.asar"],
    extraMetadata: {
        name: variant.name,
        productName: variant.productName,
        description: variant.description,
        // Read by Electron to set the Wayland app_id / X11 WM_CLASS, so compositors
        // can associate our windows with the desktop file of the same name.
        // https://www.electron.build/linux#window-association-desktopname--syncdesktopname
        desktopName: `${variant.name}.desktop`,
        electron_appId: variant.appId,
        electron_protocol: variant.protocols[0],
    },
    // GitHub release feed for electron-updater. electron-builder bakes this into
    // app-update.yml and generates the channel files (latest.yml / latest-linux.yml).
    // "generic" = download-only (upload is handled by scripts/release-github.mjs).
    // This is only the fallback: src/updater.ts normally resolves the newest release
    // through the API and points the updater at its tag-specific folder.
    publish: {
        provider: "generic",
        url: "https://github.com/Enkimin/blap/releases/latest/download/",
        channel: "latest",
    },
    linux: {
        target: ["deb", "flatpak", "tar.gz", "pacman"],
        category: "Network;InstantMessaging;Chat",
        icon: "icon.png",
        executableName: variant.name, // element-desktop or element-desktop-nightly
        // Blap: shown as the package maintainer by dpkg/pacman instead of upstream's contact.
        maintainer: "Blap <https://github.com/Enkimin/blap>",
        // Name the desktop file after desktopName and set its StartupWMClass to match
        syncDesktopName: true,
    },
    deb: {
        packageCategory: "net",
        depends: [
            "libgtk-3-0",
            "libnotify4",
            "libnss3",
            "libxss1",
            "libxtst6",
            "xdg-utils",
            "libatspi2.0-0",
            "libuuid1",
            "libsecret-1-0",
            "libasound2",
            "libgbm1",
        ],
        // Blap: the package installs its own apt source and signing key, so `apt upgrade` updates
        // Blap from then on (repo published by scripts/release-apt.mjs). Files under /etc are
        // conffiles: if the user disables or deletes the source, upgrades leave it that way.
        fpm: [
            "--deb-pre-depends",
            "libc6 (>= 2.35)",
            "build/apt/blap.sources=/etc/apt/sources.list.d/blap.sources",
            "build/apt/blap-archive-keyring.gpg=/usr/share/keyrings/blap-archive-keyring.gpg",
        ],
    },
    pacman: {
        // Blap: electron-builder's default list names `http-parser`, which Arch removed, so
        // pacman refused to install the package. These are the Arch names of the deb depends.
        depends: [
            "gtk3",
            "libnotify",
            "nss",
            "libxss",
            "libxtst",
            "xdg-utils",
            "at-spi2-core",
            "util-linux-libs",
            "libsecret",
            "alsa-lib",
            "mesa",
        ],
        fpm: ["--license", "AGPL-3.0-only", "--url", "https://blap.utn.lol"],
    },
    flatpak: {
        // Freedesktop runtime + Electron base app installed locally at this version.
        runtimeVersion: "24.08",
        baseVersion: "24.08",
        finishArgs: [
            "--share=ipc",
            "--share=network",
            "--socket=x11",
            "--socket=wayland",
            "--socket=pulseaudio",
            "--device=dri",
            "--device=all", // camera for video calls
            "--talk-name=org.freedesktop.Notifications",
            "--talk-name=org.kde.StatusNotifierWatcher",
            "--talk-name=org.freedesktop.secrets", // libsecret/keyring
            "--filesystem=xdg-download",
        ],
    },
    mac: {
        target: ["dmg", "zip"],
        category: "public.app-category.social-networking",
        darkModeSupport: true,
        hardenedRuntime: true,
        gatekeeperAssess: true,
        strictVerify: true,
        entitlements: "./build/entitlements.mac.plist",
        icon: "build/icon.icon",
        mergeASARs: true,
        // The prebuilt seshat binaries are single-arch and present in both halves of the universal build,
        // the loader picks the right one at runtime so they must not be lipo'd together.
        x64ArchFiles: "**/@matrix-org/seshat-darwin-*/*.node",
    },
    dmg: {
        badgeIcon: "build/icon.icon",
    },
    win: {
        // NSIS = the .exe installer (also what electron-updater uses on Windows).
        target: ["nsis"],
        signtoolOptions: {
            signingHashAlgorithms: ["sha256"],
        },
        icon: "build/icon.ico",
    },
    nsis: {
        // No spaces: GitHub renames "Blap Setup 1.2.3.exe" to "Blap.Setup.1.2.3.exe" on
        // upload, and latest.yml would then name a file that is not there.
        artifactName: "${productName}-Setup-${version}.${ext}",
        oneClick: false,
        perMachine: false,
        allowToChangeInstallationDirectory: true,
    },
    msi: {
        perMachine: true,
    },
    directories: {
        output: "dist",
    },
    protocols: {
        name: variant.productName,
        schemes: variant.protocols,
    },
    nativeRebuilder: "sequential",
    nodeGypRebuild: false,
    // Blap: the Windows installer is cross-built on Linux, and pkcs11js (smartcard / X.509 login,
    // only loaded when a PKCS#11 library is configured) has no prebuilt binary — node-gyp cannot
    // cross-compile it. Skip the native rebuild for that case; afterPack removes the host binary.
    npmRebuild: !blapCrossBuildingWindows,
    beforeBuild: async (context: BeforeBuildContext) => {
        // Assert that the webapp.asar file exists
        try {
            await fsp.access(path.join(context.appDir, "webapp.asar"), fs.constants.F_OK);
        } catch (err) {
            console.error("The webapp.asar archive is missing. Building without a webapp is fruitless.");
            console.log(
                "RTFM https://github.com/element-hq/element-web/blob/develop/apps/desktop/README.md#fetching-element.",
            );
            throw err;
        }
        return true; // Continue build
    },
    afterPack: async (context: AfterPackContext) => {
        // @matrix-org/seshat pulls in a prebuilt binary package per platform+arch as optional dependencies.
        // CI installs more than one of them so that cross-arch builds work, so prune the ones we don't need
        // from the packaged app. We always keep both darwin architectures as electron-builder packs each half
        // of a universal build separately, and @electron/universal requires them to contain the same files.
        const platform = context.electronPlatformName;
        const arch = Arch[context.arch];
        const keep = platform === "darwin" ? /^seshat-darwin-/ : new RegExp(`^seshat-${platform}-${arch}$`);

        const modulesDir = path.join(
            context.packager.getResourcesDir(context.appOutDir),
            "app.asar.unpacked",
            "node_modules",
            "@matrix-org",
        );
        if (blapCrossBuildingWindows && platform === "win32") {
            // A Linux-built pkcs11.node is useless on Windows; x509.ts treats a failed import as
            // "X.509 support disabled".
            await fsp.rm(path.join(modulesDir, "..", "pkcs11js", "build"), { recursive: true, force: true });
        }
        let entries: string[];
        try {
            entries = await fsp.readdir(modulesDir);
        } catch {
            return; // No unpacked seshat binaries in this build
        }
        for (const entry of entries) {
            if (entry.startsWith("seshat-") && !keep.test(entry)) {
                console.log(`Pruning ${entry} from ${platform}-${arch} build`);
                await fsp.rm(path.join(modulesDir, entry), { recursive: true, force: true });
            }
        }
    },
};

/**
 * Allow specifying the version via env var.
 * If unspecified, it will default to the version in package.json.
 * @param {string} process.env.VERSION
 */
if (process.env.VERSION) {
    config.extraMetadata.version = process.env.VERSION;
}

if (variant["linux.deb.name"]) {
    config.deb.fpm.push("--name", variant["linux.deb.name"]);
}

/**
 * Allow specifying windows signing cert via env vars
 * @param {string} process.env.ED_SIGNTOOL_SUBJECT_NAME
 * @param {string} process.env.ED_SIGNTOOL_THUMBPRINT
 */
if (process.env.ED_SIGNTOOL_SUBJECT_NAME && process.env.ED_SIGNTOOL_THUMBPRINT) {
    config.win.signtoolOptions!.certificateSubjectName = process.env.ED_SIGNTOOL_SUBJECT_NAME;
    config.win.signtoolOptions!.certificateSha1 = process.env.ED_SIGNTOOL_THUMBPRINT;
    config.extraMetadata.electron_windows_cert_sn = config.win.signtoolOptions!.certificateSubjectName;
}

if (os.platform() === "linux") {
    // Electron crashes on debian if there's a space in the path.
    // https://github.com/vector-im/element-web/issues/13171
    config.extraMetadata.productName = config.extraMetadata.productName.replace(/ /g, "-");

    /**
     * Allow specifying deb changelog via env var
     * @param {string} process.env.ED_DEB_CHANGELOG
     */
    if (process.env.ED_DEBIAN_CHANGELOG) {
        config.deb.fpm.push(`--deb-changelog=${process.env.ED_DEBIAN_CHANGELOG}`);
    }
}

// Treat certain warnings as a fatal error
const FATAL_WARNINGS = [LogMessageByKey.PKG_NOT_ON_DISK, LogMessageByKey.PKG_NOT_FOUND];
// Otherwise we just burn time running the tests for no reason.
if (typeof log !== "undefined") {
    const prevTransform = log.messageTransformer;
    log.messageTransformer = (message, level) => {
        if (level === "warn" && FATAL_WARNINGS.some((w) => message.startsWith(w))) {
            throw new Error(`electron-builder: ${message}`);
        }
        return prevTransform?.(message, level) ?? message;
    };
}

export default config;
