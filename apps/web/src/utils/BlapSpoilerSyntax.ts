/*
Copyright 2026 Blap

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

/**
 * Blap: Discord-style ||spoiler|| syntax (MSC2010) for outgoing messages, mirrored on Android.
 * Neither commonmark nor the composer knows the syntax, so matches are rewritten into
 * `<span data-mx-spoiler>` in the formatted body at send time. The plain-text body keeps the
 * `||…||` markers as a readable fallback.
 */

const SPOILER_PATTERN = /\|\|([\s\S]+?)\|\|/g;

interface SpoilerableContent {
    body: string;
    format?: string;
    formatted_body?: string;
}

export function applyBlapSpoilerSyntax(content: SpoilerableContent): void {
    if (!content.body.match(SPOILER_PATTERN)) return;
    if (content.formatted_body) {
        const doc = new DOMParser().parseFromString(content.formatted_body, "text/html");
        let changed = false;
        const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
        const textNodes: Text[] = [];
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            textNodes.push(node as Text);
        }
        for (const node of textNodes) {
            if (!node.data.match(SPOILER_PATTERN) || isInsideCode(node)) continue;
            changed = true;
            const fragment = doc.createDocumentFragment();
            let consumedUpTo = 0;
            for (const match of node.data.matchAll(SPOILER_PATTERN)) {
                if (match.index! > consumedUpTo) {
                    fragment.appendChild(doc.createTextNode(node.data.slice(consumedUpTo, match.index)));
                }
                const span = doc.createElement("span");
                span.setAttribute("data-mx-spoiler", "");
                span.textContent = match[1];
                fragment.appendChild(span);
                consumedUpTo = match.index! + match[0].length;
            }
            if (consumedUpTo < node.data.length) {
                fragment.appendChild(doc.createTextNode(node.data.slice(consumedUpTo)));
            }
            node.replaceWith(fragment);
        }
        if (changed) content.formatted_body = doc.body.innerHTML;
    } else {
        // No formatted body (plain message): create one carrying the spoiler spans.
        const escaped = content.body.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
        content.format = "org.matrix.custom.html";
        content.formatted_body = escaped
            .replace(SPOILER_PATTERN, (_match, inner: string) => `<span data-mx-spoiler>${inner}</span>`)
            .replace(/\n/g, "<br/>");
    }
}

function isInsideCode(node: Node): boolean {
    for (let parent = node.parentElement; parent; parent = parent.parentElement) {
        const tag = parent.tagName;
        if (tag === "CODE" || tag === "PRE") return true;
    }
    return false;
}
