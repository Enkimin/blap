/*
Copyright 2026 Blap contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

/**
 * Which releases the app offers as updates.
 * - "stable": full releases only (the default).
 * - "dev": pre-release builds cut from the dev branch as well, e.g. "1.2.5-dev.2".
 */
export type UpdateChannel = "stable" | "dev";

/** A release as listed by the forge, reduced to what choosing an update needs. */
export interface ReleaseEntry {
    /** The release's tag, e.g. "v1.2.5-dev.2". */
    tag: string;
    /** The release notes (Markdown). */
    body?: string;
}

/** The channel stored in settings, falling back to "stable" for anything unknown. */
export function toUpdateChannel(value: unknown): UpdateChannel {
    return value === "dev" ? "dev" : "stable";
}

/** The version a tag names: "v1.2.5-dev.2" -> "1.2.5-dev.2". */
export function versionOfTag(tag: string): string {
    return tag.replace(/^v/, "");
}

/** True for a pre-release version such as "1.2.5-dev.2" or "1.2.4-devtest1". */
export function isPrerelease(version: string): boolean {
    return version.includes("-");
}

function split(version: string): { numbers: number[]; pre: string[] } {
    const dash = version.indexOf("-");
    const core = dash < 0 ? version : version.slice(0, dash);
    return {
        numbers: core.split(".").map((n) => parseInt(n, 10) || 0),
        pre: dash < 0 ? [] : version.slice(dash + 1).split("."),
    };
}

/** True when both versions have the same numbers, whatever their pre-release part. */
export function sameNumbers(a: string, b: string): boolean {
    const x = split(a).numbers;
    const y = split(b).numbers;
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
        if ((x[i] ?? 0) !== (y[i] ?? 0)) return false;
    }
    return true;
}

/**
 * Order two versions the way semver does: negative when `a` is older than `b`, positive
 * when newer, 0 when equal. "1.2.5-dev.2" is older than "1.2.5" and newer than
 * "1.2.5-dev.1" and "1.2.4"; "dev.10" is newer than "dev.9".
 */
export function compareVersions(a: string, b: string): number {
    const x = split(a);
    const y = split(b);
    for (let i = 0; i < Math.max(x.numbers.length, y.numbers.length); i++) {
        const diff = (x.numbers[i] ?? 0) - (y.numbers[i] ?? 0);
        if (diff !== 0) return diff;
    }
    // Same numbers: a full release is newer than any pre-release of it.
    if (x.pre.length === 0 || y.pre.length === 0) return y.pre.length - x.pre.length;
    for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
        const p = x.pre[i];
        const q = y.pre[i];
        if (p === undefined) return -1;
        if (q === undefined) return 1;
        const pNumeric = /^\d+$/.test(p);
        const qNumeric = /^\d+$/.test(q);
        if (pNumeric && qNumeric) {
            const diff = parseInt(p, 10) - parseInt(q, 10);
            if (diff !== 0) return diff;
        } else if (pNumeric !== qNumeric) {
            return pNumeric ? -1 : 1; // numeric identifiers sort before words
        } else if (p !== q) {
            return p < q ? -1 : 1;
        }
    }
    return 0;
}

/**
 * The release to offer as an update to an app running `current`, or undefined when there
 * is nothing to offer.
 *
 * On the stable channel only full releases count. On the dev channel the newest release of
 * any kind counts, with one exception: someone running a dev build is not offered the full
 * release with the same numbers. That release is the last dev build renamed, and being asked
 * to reinstall it is the interruption the dev channel exists to avoid. They move on with the
 * next dev build.
 */
export function releaseToOffer(
    releases: ReleaseEntry[],
    current: string,
    channel: UpdateChannel,
): ReleaseEntry | undefined {
    const candidates = releases.filter((r) => channel === "dev" || !isPrerelease(versionOfTag(r.tag)));
    let newest: ReleaseEntry | undefined;
    for (const release of candidates) {
        if (!newest || compareVersions(versionOfTag(release.tag), versionOfTag(newest.tag)) > 0) newest = release;
    }
    if (!newest) return undefined;
    const version = versionOfTag(newest.tag);
    if (compareVersions(version, current) <= 0) return undefined;
    if (channel === "dev" && isPrerelease(current) && !isPrerelease(version) && sameNumbers(version, current)) {
        return undefined;
    }
    return newest;
}
