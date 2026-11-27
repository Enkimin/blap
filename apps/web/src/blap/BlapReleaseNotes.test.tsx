/*
Copyright 2026 Blap contributors

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { describe, it, expect } from "vitest";
import { render } from "test-utils-rtl";

import { BlapReleaseNotes, releaseSummary } from "./BlapReleaseNotes";

const NOTES = `## Blap 1.2.0 (desktop)

This update adds themes and a reworked settings dialog.

### New
- Five themes on the \`Themes\` tab.
- Message bubbles polished.

### How to update
Blap can't update itself on Linux.`;

describe("releaseSummary", () => {
    it("is the first paragraph under the title", () => {
        expect(releaseSummary(NOTES)).toBe("This update adds themes and a reworked settings dialog.");
    });

    it("is undefined when the notes have no opening paragraph", () => {
        expect(releaseSummary("### How to update\nBlap can't update itself on Linux.")).toBeUndefined();
        expect(releaseSummary("## Blap 1.2.0\n\n- one\n- two")).toBeUndefined();
        expect(releaseSummary("")).toBeUndefined();
        expect(releaseSummary(undefined)).toBeUndefined();
    });
});

describe("<BlapReleaseNotes />", () => {
    it("draws headings, paragraphs, bullets and code, with no preformatted block", () => {
        const { container } = render(<BlapReleaseNotes notes={NOTES} />);
        expect(container.querySelector("pre")).toBeNull();
        expect(container.querySelector("h3")?.textContent).toBe("Blap 1.2.0 (desktop)");
        expect([...container.querySelectorAll("h4")].map((h) => h.textContent)).toEqual(["New", "How to update"]);
        expect(container.querySelectorAll("li")).toHaveLength(2);
        expect(container.querySelector("li code")?.textContent).toBe("Themes");
        expect(container.querySelectorAll("p")).toHaveLength(2);
    });

    it("does not turn markup in the notes into elements", () => {
        const { container } = render(<BlapReleaseNotes notes={"<img src=x onerror=alert(1)>"} />);
        expect(container.querySelector("img")).toBeNull();
        expect(container.textContent).toContain("<img");
    });
});
