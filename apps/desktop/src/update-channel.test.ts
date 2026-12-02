/*
Copyright 2026 Blap contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { describe, expect, it } from "vitest";

import { compareVersions, releaseToOffer, toUpdateChannel } from "./update-channel.js";

const releases = (...tags: string[]): { tag: string }[] => tags.map((tag) => ({ tag }));

describe("toUpdateChannel", () => {
    it("is stable unless the stored value is exactly dev", () => {
        expect(toUpdateChannel("dev")).toBe("dev");
        expect(toUpdateChannel("stable")).toBe("stable");
        expect(toUpdateChannel(undefined)).toBe("stable");
        expect(toUpdateChannel("nightly")).toBe("stable");
    });
});

describe("compareVersions", () => {
    it("orders a release line from oldest to newest", () => {
        const ordered = ["1.2.4", "1.2.5-dev.1", "1.2.5-dev.2", "1.2.5-dev.10", "1.2.5", "1.2.6-dev.1", "1.3.0"];
        for (let i = 0; i < ordered.length - 1; i++) {
            expect(compareVersions(ordered[i], ordered[i + 1])).toBeLessThan(0);
            expect(compareVersions(ordered[i + 1], ordered[i])).toBeGreaterThan(0);
        }
    });

    it("treats equal versions as equal, with or without missing parts", () => {
        expect(compareVersions("1.2.5", "1.2.5")).toBe(0);
        expect(compareVersions("1.2", "1.2.0")).toBe(0);
        expect(compareVersions("1.2.5-dev.3", "1.2.5-dev.3")).toBe(0);
    });

    it("puts the older devtest builds below their release", () => {
        expect(compareVersions("1.2.4-devtest1", "1.2.4")).toBeLessThan(0);
        expect(compareVersions("1.2.4-devtest1", "1.2.3")).toBeGreaterThan(0);
    });
});

describe("releaseToOffer", () => {
    const published = releases("v1.2.4", "v1.2.5-dev.1", "v1.2.5-dev.2");

    it("offers only full releases on the stable channel", () => {
        expect(releaseToOffer(published, "1.2.3", "stable")?.tag).toBe("v1.2.4");
        expect(releaseToOffer(published, "1.2.4", "stable")).toBeUndefined();
    });

    it("offers the newest dev build on the dev channel", () => {
        expect(releaseToOffer(published, "1.2.4", "dev")?.tag).toBe("v1.2.5-dev.2");
        expect(releaseToOffer(published, "1.2.5-dev.1", "dev")?.tag).toBe("v1.2.5-dev.2");
        expect(releaseToOffer(published, "1.2.5-dev.2", "dev")).toBeUndefined();
    });

    it("offers a full release on the dev channel when it is the newest thing published", () => {
        expect(releaseToOffer(releases("v1.2.4", "v1.2.3-dev.1"), "1.2.3", "dev")?.tag).toBe("v1.2.4");
    });

    it("does not offer a dev build the full release with the same numbers", () => {
        const afterRelease = releases("v1.2.4", "v1.2.5-dev.2", "v1.2.5");
        expect(releaseToOffer(afterRelease, "1.2.5-dev.2", "dev")).toBeUndefined();
        // someone on a full release, or on an older line, still gets it
        expect(releaseToOffer(afterRelease, "1.2.4", "dev")?.tag).toBe("v1.2.5");
        expect(releaseToOffer(afterRelease, "1.2.4-dev.1", "dev")?.tag).toBe("v1.2.5");
    });

    it("moves a dev build on with the next line's first dev build", () => {
        expect(releaseToOffer(releases("v1.2.5", "v1.2.6-dev.1"), "1.2.5-dev.2", "dev")?.tag).toBe("v1.2.6-dev.1");
    });

    it("offers the full release to a dev build once it is back on the stable channel", () => {
        expect(releaseToOffer(releases("v1.2.5", "v1.2.5-dev.2"), "1.2.5-dev.2", "stable")?.tag).toBe("v1.2.5");
    });

    it("never offers an older or equal release, and copes with an empty list", () => {
        expect(releaseToOffer(releases("v1.2.4"), "1.2.6-dev.1", "stable")).toBeUndefined();
        expect(releaseToOffer([], "1.2.4", "dev")).toBeUndefined();
    });
});
