/*
Copyright 2026 Blap contributors

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

/**
 * Blap: editing the caption of a media message (image, video, audio, file).
 *
 * A caption is the `body` of a media event whose `filename` holds the file name. An edit
 * must replace only the caption text: the replacement content keeps the media itself
 * (`url` or encrypted `file`, `info`, `filename`, custom keys such as the spoiler flag).
 */

import { EventType, type IContent, type MatrixEvent, MsgType } from "matrix-js-sdk/src/matrix";
import { type RoomMessageEventContent } from "matrix-js-sdk/src/types";

const CAPTIONABLE_MSG_TYPES: string[] = [MsgType.Image, MsgType.Video, MsgType.Audio, MsgType.File];
const VOICE_MESSAGE_KEYS = ["org.matrix.msc3245.voice", "org.matrix.msc2516.voice"];
const HTML_FORMAT = "org.matrix.custom.html";

/**
 * Whether the event is a media message that can carry a caption: an image, video, audio
 * or file message. Stickers, voice messages and non-message events cannot.
 * @param mxEvent - the event to check
 */
export function isCaptionableMedia(mxEvent: MatrixEvent): boolean {
    if (mxEvent.getType() !== EventType.RoomMessage) return false;
    const content = mxEvent.getOriginalContent();
    if (!CAPTIONABLE_MSG_TYPES.includes(content.msgtype!)) return false;
    if (VOICE_MESSAGE_KEYS.some((key) => !!content[key])) return false;
    return typeof content.body === "string" && !!content.body;
}

/** The media content as it currently stands: the original event with its latest edit applied. */
function getCurrentMediaContent(mxEvent: MatrixEvent): IContent {
    return { ...mxEvent.getOriginalContent(), ...mxEvent.getContent() };
}

/**
 * The file name of a media event. With a caption that is `filename`; without one it is `body`.
 * @param mxEvent - a captionable media event
 */
export function getMediaFilename(mxEvent: MatrixEvent): string {
    const content = getCurrentMediaContent(mxEvent);
    return typeof content.filename === "string" && content.filename ? content.filename : content.body;
}

/**
 * The current caption of a media event, or undefined when it has none.
 * @param mxEvent - a captionable media event
 */
export function getMediaCaption(mxEvent: MatrixEvent): string | undefined {
    const content = getCurrentMediaContent(mxEvent);
    const hasCaption = typeof content.filename === "string" && !!content.filename && content.filename !== content.body;
    return hasCaption ? content.body : undefined;
}

/**
 * Build the replacement content (`m.new_content`) for a caption edit: the media content
 * with only the caption fields changed.
 * @param mxEvent - the media event being edited
 * @param caption - the new caption; empty removes the caption
 * @param formattedCaption - HTML form of the caption, if it has formatting
 */
export function createCaptionNewContent(
    mxEvent: MatrixEvent,
    caption: string,
    formattedCaption?: string,
): RoomMessageEventContent {
    const filename = getMediaFilename(mxEvent);
    const newContent = getCurrentMediaContent(mxEvent);
    // Relations and nested edits belong to the event, not to its replacement content.
    delete newContent["m.relates_to"];
    delete newContent["m.new_content"];
    delete newContent.format;
    delete newContent.formatted_body;

    if (caption) {
        newContent.body = caption;
        newContent.filename = filename;
        if (formattedCaption) {
            newContent.format = HTML_FORMAT;
            newContent.formatted_body = formattedCaption;
        }
    } else {
        // No caption: the body is the file name again.
        newContent.body = filename;
        if ("filename" in newContent) newContent.filename = filename;
    }
    return newContent as RoomMessageEventContent;
}

/**
 * Build the whole edit event content for a caption edit. The top level is the plain-text
 * fallback shown by clients that do not understand edits.
 * @param mxEvent - the media event being edited
 * @param caption - the new caption; empty removes the caption
 * @param formattedCaption - HTML form of the caption, if it has formatting
 */
export function createCaptionEditContent(
    mxEvent: MatrixEvent,
    caption: string,
    formattedCaption?: string,
): RoomMessageEventContent {
    const newContent = createCaptionNewContent(mxEvent, caption, formattedCaption);
    const content: IContent = {
        "msgtype": MsgType.Text,
        "body": `* ${newContent.body}`,
        "m.new_content": newContent,
        "m.relates_to": { rel_type: "m.replace", event_id: mxEvent.getId() },
    };
    if (caption && formattedCaption) {
        content.format = HTML_FORMAT;
        content.formatted_body = `* ${formattedCaption}`;
    }
    return content as RoomMessageEventContent;
}
