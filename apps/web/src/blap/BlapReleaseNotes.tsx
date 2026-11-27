/*
Copyright 2026 Blap contributors

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React, { type JSX, type ReactNode } from "react";

/**
 * Blap's release notes as shown in the app. The text is what is written on the
 * release page: Markdown, of which only headings, bullets, paragraphs and `code`
 * are drawn. It is built into React elements, never into HTML, so nothing in a
 * release body can inject markup.
 */

const HEADING = /^(#{1,6})\s+(.*)$/;
const BULLET = /^\s*[-*]\s+(.*)$/;

/**
 * The one-line "what is this update" shown on the update toast: the first plain
 * paragraph of the notes, before any section heading other than the title.
 * Undefined when the notes do not open with one.
 */
export function releaseSummary(notes: string | undefined): string | undefined {
    if (!notes) return undefined;
    let headings = 0;
    for (const raw of notes.split("\n")) {
        const line = raw.trim();
        if (!line) continue;
        const heading = HEADING.exec(line);
        if (heading) {
            // only the title (# or ##) may come first; a section heading means there is no summary
            if (heading[1].length > 2 || ++headings > 1) return undefined;
            continue;
        }
        if (BULLET.test(line)) return undefined;
        return line.replace(/`/g, "");
    }
    return undefined;
}

function inline(text: string): ReactNode[] {
    return text
        .split(/(`[^`]+`)/)
        .map((part, i) =>
            part.length > 2 && part.startsWith("`") && part.endsWith("`") ? (
                // static text drawn once: the position is the only identity a fragment has
                // oxlint-disable-next-line react/no-array-index-key
                <code key={i}>{part.slice(1, -1)}</code>
            ) : (
                part.replace(/\*\*/g, "")
            ),
        );
}

export function BlapReleaseNotes({ notes }: { notes: string }): JSX.Element {
    const blocks: JSX.Element[] = [];
    let bullets: string[] = [];
    let paragraph: string[] = [];
    const flush = (): void => {
        if (bullets.length) {
            blocks.push(
                <ul key={blocks.length}>
                    {bullets.map((b, i) => (
                        // oxlint-disable-next-line react/no-array-index-key
                        <li key={i}>{inline(b)}</li>
                    ))}
                </ul>,
            );
            bullets = [];
        }
        if (paragraph.length) {
            blocks.push(<p key={blocks.length}>{inline(paragraph.join(" "))}</p>);
            paragraph = [];
        }
    };
    for (const raw of notes.split("\n")) {
        const line = raw.trim();
        const heading = HEADING.exec(line);
        const bullet = BULLET.exec(raw);
        if (!line) {
            flush();
        } else if (heading) {
            flush();
            blocks.push(
                heading[1].length <= 2 ? (
                    <h3 key={blocks.length}>{inline(heading[2])}</h3>
                ) : (
                    <h4 key={blocks.length}>{inline(heading[2])}</h4>
                ),
            );
        } else if (bullet) {
            if (paragraph.length) flush();
            bullets.push(bullet[1]);
        } else {
            if (bullets.length) flush();
            paragraph.push(line);
        }
    }
    flush();
    return <div className="mx_BlapReleaseNotes">{blocks}</div>;
}
