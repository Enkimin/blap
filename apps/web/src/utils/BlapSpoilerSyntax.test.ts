/*
Copyright 2026 Blap contributors

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { describe, expect, it } from "vitest";

import { applyBlapSpoilerSyntax } from "./BlapSpoilerSyntax";

const HTML = "org.matrix.custom.html";

interface Content {
    body: string;
    format?: string;
    formatted_body?: string;
}

/** Run the rewrite over a copy of the content and hand the copy back. */
function withSpoilers(content: Content): Content {
    const copy = { ...content };
    applyBlapSpoilerSyntax(copy);
    return copy;
}

describe("applyBlapSpoilerSyntax", () => {
    describe("a message without ||…||", () => {
        it("is left as a plain message", () => {
            expect(withSpoilers({ body: "nothing to hide" })).toEqual({ body: "nothing to hide" });
        });

        it("keeps its formatted body untouched", () => {
            const content = { body: "*hi*", format: HTML, formatted_body: "<em>hi</em>" };
            expect(withSpoilers(content)).toEqual(content);
        });

        it.each(["a || b", "||", "||||", "a | b | c", "|spoiler|"])("does not see a spoiler in %j", (body) => {
            expect(withSpoilers({ body })).toEqual({ body });
        });
    });

    describe("a plain message", () => {
        it("gains a formatted body carrying the spoiler", () => {
            expect(withSpoilers({ body: "the butler ||did it||!" })).toEqual({
                // the plain body keeps the markers, as the fallback for clients without spoilers
                body: "the butler ||did it||!",
                format: HTML,
                formatted_body: "the butler <span data-mx-spoiler>did it</span>!",
            });
        });

        it("handles several spoilers in one message", () => {
            expect(withSpoilers({ body: "||one|| and ||two||" }).formatted_body).toBe(
                "<span data-mx-spoiler>one</span> and <span data-mx-spoiler>two</span>",
            );
        });

        it("handles a message that is nothing but a spoiler", () => {
            expect(withSpoilers({ body: "||all of it||" }).formatted_body).toBe(
                "<span data-mx-spoiler>all of it</span>",
            );
        });

        it("escapes HTML typed by the user, inside and outside the spoiler", () => {
            expect(withSpoilers({ body: "<b>bold?</b> ||<script>alert(1)</script> & co||" }).formatted_body).toBe(
                "&lt;b&gt;bold?&lt;/b&gt; <span data-mx-spoiler>&lt;script&gt;alert(1)&lt;/script&gt; &amp; co</span>",
            );
        });

        it("turns line breaks into <br/>, including inside a spoiler", () => {
            expect(withSpoilers({ body: "first\n||hidden\nlines||\nlast" }).formatted_body).toBe(
                "first<br/><span data-mx-spoiler>hidden<br/>lines</span><br/>last",
            );
        });

        it("takes the shortest match, leaving unpaired bars alone", () => {
            expect(withSpoilers({ body: "||a|| b || c" }).formatted_body).toBe("<span data-mx-spoiler>a</span> b || c");
        });
    });

    describe("a formatted message", () => {
        it("wraps the spoiler and keeps the rest of the formatting", () => {
            expect(
                withSpoilers({
                    body: "**careful** ||the ending||",
                    format: HTML,
                    formatted_body: "<strong>careful</strong> ||the ending||",
                }),
            ).toEqual({
                body: "**careful** ||the ending||",
                format: HTML,
                formatted_body: '<strong>careful</strong> <span data-mx-spoiler="">the ending</span>',
            });
        });

        it("finds spoilers inside formatting", () => {
            expect(
                withSpoilers({
                    body: "*before ||hidden|| after*",
                    format: HTML,
                    formatted_body: "<em>before ||hidden|| after</em>",
                }).formatted_body,
            ).toBe('<em>before <span data-mx-spoiler="">hidden</span> after</em>');
        });

        it("handles several spoilers across the message", () => {
            expect(
                withSpoilers({
                    body: "||one|| **and ||two||**",
                    format: HTML,
                    formatted_body: "||one|| <strong>and ||two||</strong>",
                }).formatted_body,
            ).toBe('<span data-mx-spoiler="">one</span> <strong>and <span data-mx-spoiler="">two</span></strong>');
        });

        it("keeps special characters inside a spoiler escaped", () => {
            expect(
                withSpoilers({
                    body: "**x** ||1 < 2 & 3||",
                    format: HTML,
                    formatted_body: "<strong>x</strong> ||1 &lt; 2 &amp; 3||",
                }).formatted_body,
            ).toBe('<strong>x</strong> <span data-mx-spoiler="">1 &lt; 2 &amp; 3</span>');
        });

        it.each([
            ["inline code", "`a || b || c`", "<code>a || b || c</code>"],
            ["a code block", "```\nif (a || b || c)\n```", "<pre><code>if (a || b || c)\n</code></pre>"],
            ["highlighted code", "```\na ||b|| c\n```", "<pre><code><span>a ||b|| c</span>\n</code></pre>"],
        ])("leaves ||…|| in %s alone", (_name, body, formattedBody) => {
            const content = { body, format: HTML, formatted_body: formattedBody };
            expect(withSpoilers(content)).toEqual(content);
        });

        it("wraps a spoiler outside code while leaving the code alone", () => {
            expect(
                withSpoilers({
                    body: "||hidden|| `a || b || c`",
                    format: HTML,
                    formatted_body: "||hidden|| <code>a || b || c</code>",
                }).formatted_body,
            ).toBe('<span data-mx-spoiler="">hidden</span> <code>a || b || c</code>');
        });
    });
});
