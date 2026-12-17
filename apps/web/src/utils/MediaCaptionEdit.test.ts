/*
Copyright 2026 Blap contributors

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { describe, expect, it } from "vitest";
import { EventType, type IContent, MatrixEvent, MsgType } from "matrix-js-sdk/src/matrix";

import {
    createCaptionEditContent,
    createCaptionNewContent,
    getMediaCaption,
    getMediaFilename,
    isCaptionableMedia,
} from "./MediaCaptionEdit";

const ENCRYPTED_FILE = {
    url: "mxc://server/encrypted",
    key: { alg: "A256CTR", ext: true, k: "key", key_ops: ["encrypt", "decrypt"], kty: "oct" },
    iv: "iv",
    hashes: { sha256: "hash" },
    v: "v2",
};

function mkMedia(content: IContent, type: string = EventType.RoomMessage): MatrixEvent {
    return new MatrixEvent({
        type,
        event_id: "$media",
        room_id: "!room:server",
        sender: "@alice:server",
        content,
    });
}

const captionedImage = (): MatrixEvent =>
    mkMedia({
        "msgtype": MsgType.Image,
        "body": "look at this",
        "filename": "cat.png",
        "url": "mxc://server/cat",
        "info": { w: 10, h: 20, mimetype: "image/png", size: 1234, thumbnail_url: "mxc://server/thumb" },
        "m.yap.spoiler": true,
        "m.mentions": {},
    });

const plainImage = (): MatrixEvent =>
    mkMedia({ msgtype: MsgType.Image, body: "cat.png", url: "mxc://server/cat", info: { mimetype: "image/png" } });

describe("MediaCaptionEdit", () => {
    describe("isCaptionableMedia()", () => {
        it.each([MsgType.Image, MsgType.Video, MsgType.Audio, MsgType.File])("accepts %s messages", (msgtype) => {
            expect(isCaptionableMedia(mkMedia({ msgtype, body: "file.bin", url: "mxc://server/file" }))).toBe(true);
        });

        it("rejects text messages", () => {
            expect(isCaptionableMedia(mkMedia({ msgtype: MsgType.Text, body: "hello" }))).toBe(false);
        });

        it("rejects stickers", () => {
            expect(isCaptionableMedia(mkMedia({ body: "sticker", url: "mxc://server/s" }, EventType.Sticker))).toBe(
                false,
            );
        });

        it("rejects voice messages", () => {
            const voice = mkMedia({
                "msgtype": MsgType.Audio,
                "body": "Voice message.ogg",
                "url": "mxc://server/voice",
                "org.matrix.msc3245.voice": {},
            });
            expect(isCaptionableMedia(voice)).toBe(false);
        });

        it("rejects media without a body", () => {
            expect(isCaptionableMedia(mkMedia({ msgtype: MsgType.Image, url: "mxc://server/cat" }))).toBe(false);
        });
    });

    describe("caption and file name", () => {
        it("reads both from a captioned event", () => {
            expect(getMediaCaption(captionedImage())).toBe("look at this");
            expect(getMediaFilename(captionedImage())).toBe("cat.png");
        });

        it("has no caption when the body is the file name", () => {
            expect(getMediaCaption(plainImage())).toBeUndefined();
            expect(getMediaFilename(plainImage())).toBe("cat.png");
            const sameName = mkMedia({ msgtype: MsgType.File, body: "a.txt", filename: "a.txt", url: "mxc://s/a" });
            expect(getMediaCaption(sameName)).toBeUndefined();
        });
    });

    describe("createCaptionEditContent()", () => {
        it("changes only the caption of an image and keeps the media", () => {
            const event = captionedImage();
            expect(createCaptionEditContent(event, "a better caption")).toEqual({
                "msgtype": MsgType.Text,
                "body": "* a better caption",
                "m.new_content": {
                    "msgtype": MsgType.Image,
                    "body": "a better caption",
                    "filename": "cat.png",
                    "url": "mxc://server/cat",
                    "info": { w: 10, h: 20, mimetype: "image/png", size: 1234, thumbnail_url: "mxc://server/thumb" },
                    "m.yap.spoiler": true,
                    "m.mentions": {},
                },
                "m.relates_to": { rel_type: "m.replace", event_id: "$media" },
            });
        });

        it("keeps the encrypted file and thumbnail of an encrypted image", () => {
            const info = { mimetype: "image/png", thumbnail_file: { ...ENCRYPTED_FILE, url: "mxc://server/thumb" } };
            const event = mkMedia({
                msgtype: MsgType.Image,
                body: "old caption",
                filename: "cat.png",
                file: ENCRYPTED_FILE,
                info,
            });
            const newContent = createCaptionEditContent(event, "new caption")["m.new_content"];
            expect(newContent).toEqual({
                msgtype: MsgType.Image,
                body: "new caption",
                filename: "cat.png",
                file: ENCRYPTED_FILE,
                info,
            });
        });

        it("sets and replaces the formatted caption", () => {
            const event = mkMedia({
                msgtype: MsgType.Video,
                body: "old",
                filename: "clip.mp4",
                format: "org.matrix.custom.html",
                formatted_body: "<b>old</b>",
                url: "mxc://server/clip",
            });
            const formatted = createCaptionEditContent(event, "new", "<i>new</i>");
            expect(formatted).toMatchObject({ format: "org.matrix.custom.html", formatted_body: "* <i>new</i>" });
            expect(formatted["m.new_content"]).toMatchObject({
                body: "new",
                format: "org.matrix.custom.html",
                formatted_body: "<i>new</i>",
                filename: "clip.mp4",
            });

            const plain = createCaptionNewContent(event, "plain");
            expect(plain).not.toHaveProperty("format");
            expect(plain).not.toHaveProperty("formatted_body");
        });

        it("adds a caption to media that has none", () => {
            const newContent = createCaptionEditContent(plainImage(), "now with words")["m.new_content"];
            expect(newContent).toEqual({
                msgtype: MsgType.Image,
                body: "now with words",
                filename: "cat.png",
                url: "mxc://server/cat",
                info: { mimetype: "image/png" },
            });
        });

        it("removes a caption: the body is the file name again", () => {
            const event = mkMedia({
                msgtype: MsgType.Image,
                body: "caption",
                filename: "cat.png",
                format: "org.matrix.custom.html",
                formatted_body: "<b>caption</b>",
                url: "mxc://server/cat",
            });
            const content = createCaptionEditContent(event, "");
            expect(content.body).toBe("* cat.png");
            expect(content).not.toHaveProperty("formatted_body");
            expect(content["m.new_content"]).toEqual({
                msgtype: MsgType.Image,
                body: "cat.png",
                filename: "cat.png",
                url: "mxc://server/cat",
            });
            expect(getMediaCaption(mkMedia(content["m.new_content"]!))).toBeUndefined();
        });

        it("leaves the thread relation out of the replacement content", () => {
            const event = mkMedia({
                "msgtype": MsgType.File,
                "body": "notes",
                "filename": "notes.txt",
                "url": "mxc://server/notes",
                "m.relates_to": { rel_type: "m.thread", event_id: "$root" },
            });
            const content = createCaptionEditContent(event, "final notes");
            expect(content["m.new_content"]).not.toHaveProperty("m.relates_to");
            expect(content["m.relates_to"]).toEqual({ rel_type: "m.replace", event_id: "$media" });
        });
    });
});
