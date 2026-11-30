/*
Copyright 2026 Blap contributors

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

/*
The parts of the Blap room list that are not React: which network a room is bridged
from, the per-space choices kept on this device (manual order, sections, groups,
collapsed state, seen rooms), and the list arithmetic for drag-and-drop.

Moved out of YapRoomList.tsx unchanged, so they can be tested on their own.
*/
import { type Room, type Thread, EventType } from "matrix-js-sdk/src/matrix";

import DMRoomMap from "../../../../utils/DMRoomMap";
import { DefaultTagID } from "../../../../stores/room-list-v3/skip-list/tag";

// ---- bridge platform detection (which network a DM/room comes from) ----
export type Platform = "telegram" | "discord" | "instagram" | "messenger" | "whatsapp" | "signal" | "matrix";

export const PLATFORM_META: Record<Exclude<Platform, "matrix">, { label: string; color: string; name: string }> = {
    telegram: { label: "TG", color: "#229ED9", name: "Telegram" },
    discord: { label: "DC", color: "#5865F2", name: "Discord" },
    instagram: { label: "IG", color: "#E1306C", name: "Instagram" },
    messenger: { label: "FB", color: "#0084FF", name: "Messenger" },
    whatsapp: { label: "WA", color: "#25D366", name: "WhatsApp" },
    signal: { label: "SG", color: "#3A76F0", name: "Signal" },
};

export function matchProtocol(id: string): Platform | null {
    if (id.includes("telegram")) return "telegram";
    if (id.includes("discord")) return "discord";
    if (id.includes("instagram")) return "instagram";
    if (id.includes("messenger") || id.includes("facebook") || id === "meta") return "messenger";
    if (id.includes("whatsapp")) return "whatsapp";
    if (id.includes("signal")) return "signal";
    return null;
}

/** Best-effort detection of which network a room is bridged from. */
export function roomPlatform(room: Room): Platform {
    // 1) bridge state event (mautrix/half-shot set protocol.id, e.g. "telegram")
    const bridgeEvents = [
        ...room.currentState.getStateEvents("uk.half-shot.bridge"),
        ...room.currentState.getStateEvents("m.bridge"),
    ];
    for (const ev of bridgeEvents) {
        const id = String((ev.getContent() as { protocol?: { id?: unknown } })?.protocol?.id ?? "").toLowerCase();
        const p = matchProtocol(id);
        if (p) return p;
    }
    // 2) fall back to the DM partner's puppet user-id (e.g. @telegram_123:server)
    const partner = DMRoomMap.shared()?.getUserIdForRoomId(room.roomId) ?? "";
    const localpart = partner.split(":")[0].replace(/^@/, "").toLowerCase();
    return matchProtocol(localpart) ?? "matrix";
}

/** All child room IDs currently listed in a space (joined or not). */
export function spaceChildRoomIds(spaceRoom: Room | null | undefined): string[] {
    if (!spaceRoom) return [];
    return spaceRoom.currentState
        .getStateEvents(EventType.SpaceChild)
        .filter((ev) => !!ev.getContent().via)
        .map((ev) => ev.getStateKey())
        .filter((k): k is string => !!k);
}

export const seenKey = (spaceId: string): string => `yap_seen_rooms_${spaceId}`;
export function getSeenRooms(spaceId: string): Set<string> {
    try {
        return new Set(JSON.parse(localStorage.getItem(seenKey(spaceId)) ?? "[]"));
    } catch {
        return new Set();
    }
}
export function markRoomsSeen(spaceId: string, ids: string[]): void {
    try {
        localStorage.setItem(seenKey(spaceId), JSON.stringify(ids));
    } catch {
        /* ignore quota errors */
    }
}

// ---- manual room order (per space, device-local) ----
export const orderKey = (spaceId: string): string => `yap_room_order_${spaceId}`;
export function getRoomOrder(spaceId: string): string[] {
    try {
        return JSON.parse(localStorage.getItem(orderKey(spaceId)) ?? "[]");
    } catch {
        return [];
    }
}
export function setRoomOrder(spaceId: string, ids: string[]): void {
    try {
        localStorage.setItem(orderKey(spaceId), JSON.stringify(ids));
    } catch {
        /* ignore */
    }
}

// ---- DM section "default" vs "starred view" (per space, device-local) ----
export const dmViewKey = (spaceId: string): string => `yap_dm_view_${spaceId}`;
export function getDmStarredOnly(spaceId: string): boolean {
    try {
        return localStorage.getItem(dmViewKey(spaceId)) === "starred";
    } catch {
        return false;
    }
}
export function setDmStarredOnly(spaceId: string, starred: boolean): void {
    try {
        localStorage.setItem(dmViewKey(spaceId), starred ? "starred" : "default");
    } catch {
        /* ignore */
    }
}
export function isFavourite(room: Room): boolean {
    return !!room.tags[DefaultTagID.Favourite];
}

// ---- sections: the built-in three (text / voice / DMs) plus user-created groups ----
// Everything here is per space and device-local, like the manual room order.
export type SectionId = string;
export const SECTION_CHANNELS = "channels";
export const SECTION_VOICE = "voice";
export const SECTION_DMS = "dms";
export const BUILTIN_SECTIONS: SectionId[] = [SECTION_CHANNELS, SECTION_VOICE, SECTION_DMS];
export const BUILTIN_LABELS: Record<string, string> = {
    [SECTION_CHANNELS]: "Text Channels",
    [SECTION_VOICE]: "Voice Channels",
    [SECTION_DMS]: "Direct Messages",
};
export const isCustomSection = (id: SectionId): boolean => id.startsWith("g:");

export interface CustomGroup {
    id: SectionId;
    name: string;
}

export function readJson<T>(key: string, fallback: T): T {
    try {
        const raw = localStorage.getItem(key);
        return raw ? (JSON.parse(raw) as T) : fallback;
    } catch {
        return fallback;
    }
}
export function writeJson(key: string, value: unknown): void {
    try {
        localStorage.setItem(key, JSON.stringify(value));
    } catch {
        /* ignore quota errors */
    }
}

// collapsed state
export const collapseKey = (spaceId: string): string => `yap_sections_collapsed_${spaceId}`;
export const getCollapsed = (spaceId: string): Partial<Record<SectionId, boolean>> => readJson(collapseKey(spaceId), {});
export function setCollapsed(spaceId: string, section: SectionId, collapsed: boolean): void {
    writeJson(collapseKey(spaceId), { ...getCollapsed(spaceId), [section]: collapsed });
}

// user-created groups + which room lives in which group
export const groupsKey = (spaceId: string): string => `yap_groups_${spaceId}`;
export const getGroups = (spaceId: string): CustomGroup[] => readJson(groupsKey(spaceId), []);
export const setGroups = (spaceId: string, groups: CustomGroup[]): void => writeJson(groupsKey(spaceId), groups);
export const roomGroupsKey = (spaceId: string): string => `yap_room_groups_${spaceId}`;
export const getRoomGroups = (spaceId: string): Record<string, SectionId> => readJson(roomGroupsKey(spaceId), {});
export const setRoomGroups = (spaceId: string, map: Record<string, SectionId>): void => writeJson(roomGroupsKey(spaceId), map);

// section order (built-ins + groups); unknown ids are dropped, new ones append
export const sectionOrderKey = (spaceId: string): string => `yap_section_order_${spaceId}`;
export function getSectionOrder(spaceId: string, groups: CustomGroup[]): SectionId[] {
    const known = [...BUILTIN_SECTIONS, ...groups.map((g) => g.id)];
    const order = readJson<SectionId[]>(sectionOrderKey(spaceId), []).filter((id) => known.includes(id));
    for (const id of known) if (!order.includes(id)) order.push(id);
    return order;
}
export const setSectionOrder = (spaceId: string, order: SectionId[]): void => writeJson(sectionOrderKey(spaceId), order);

export function newGroupId(): SectionId {
    return "g:" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}
/** Sort rooms by the manual order; unplaced rooms keep their (stable) default order at the end. */
export function applyManualOrder(rooms: Room[], order: string[]): Room[] {
    const idx = new Map(order.map((id, i) => [id, i]));
    return [...rooms].sort((a, b) => {
        const ai = idx.has(a.roomId) ? idx.get(a.roomId)! : Number.MAX_SAFE_INTEGER;
        const bi = idx.has(b.roomId) ? idx.get(b.roomId)! : Number.MAX_SAFE_INTEGER;
        return ai - bi;
    });
}
/** Move draggedId to just before (or after) targetId within ids. `after` lets a
 *  row be dropped into the final slot of a section, which inserting-before can't reach. */
export function reorderIds(ids: string[], draggedId: string, targetId: string, after: boolean): string[] {
    const arr = ids.filter((id) => id !== draggedId);
    let i = arr.indexOf(targetId);
    if (i < 0) return [...arr, draggedId];
    if (after) i += 1;
    arr.splice(i, 0, draggedId);
    return arr;
}

/** Matrix threads have no titles, so label them with the root message. */
export function threadLabel(thread: Thread): string {
    const body = thread.rootEvent?.getContent()?.body as string | undefined;
    return body?.replace(/\s+/g, " ").trim() || "Thread";
}
