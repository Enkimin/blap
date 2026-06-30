/*
Yap reskin — Discord-style room list.
Sections: INVITES, TEXT/VOICE channels, DIRECT MESSAGES.
Supports per-space manual drag-and-drop ordering (stored device-locally),
falling back to RoomListStoreV3's default sort for any unplaced room.
Call presence via CallStore (read-only).
*/
import React, { useEffect, useRef, useState, type JSX } from "react";
import { type Room, EventType, RoomStateEvent, KnownMembership } from "matrix-js-sdk/src/matrix";

import RoomListStoreV3, { LISTS_UPDATE_EVENT } from "../../../../stores/room-list-v3/RoomListStoreV3";
import defaultDispatcher from "../../../../dispatcher/dispatcher";
import { Action } from "../../../../dispatcher/actions";
import { isVideoRoom } from "../../../../utils/video-rooms";
import DMRoomMap from "../../../../utils/DMRoomMap";
import RoomAvatar from "../../avatars/RoomAvatar";
import MemberAvatar from "../../avatars/MemberAvatar";
import AudioIcon from "@vector-im/compound-design-tokens/assets/web/icons/audio";
import { SdkContextClass } from "../../../../contexts/SDKContext";
import { RoomNotificationStateStore } from "../../../../stores/notifications/RoomNotificationStateStore";
import { UPDATE_EVENT } from "../../../../stores/AsyncStore";
import { useCall, useParticipatingMembers } from "../../../../hooks/useCall";
import SpaceStore from "../../../../stores/spaces/SpaceStore";
import ExploreIcon from "@vector-im/compound-design-tokens/assets/web/icons/explore";

function currentRooms(): Room[] {
    return RoomListStoreV3.instance
        .getSortedRoomsInActiveSpace()
        .sections.flatMap((s) => s.rooms)
        .filter((room) => {
            const m = room.getMyMembership();
            return m === KnownMembership.Join || m === KnownMembership.Invite;
        });
}

function isDm(room: Room): boolean {
    return !!DMRoomMap.shared()?.getUserIdForRoomId(room.roomId);
}

// ---- bridge platform detection (which network a DM/room comes from) ----
type Platform = "telegram" | "discord" | "instagram" | "messenger" | "whatsapp" | "signal" | "matrix";

const PLATFORM_META: Record<Exclude<Platform, "matrix">, { label: string; color: string; name: string }> = {
    telegram: { label: "TG", color: "#229ED9", name: "Telegram" },
    discord: { label: "DC", color: "#5865F2", name: "Discord" },
    instagram: { label: "IG", color: "#E1306C", name: "Instagram" },
    messenger: { label: "FB", color: "#0084FF", name: "Messenger" },
    whatsapp: { label: "WA", color: "#25D366", name: "WhatsApp" },
    signal: { label: "SG", color: "#3A76F0", name: "Signal" },
};

function matchProtocol(id: string): Platform | null {
    if (id.includes("telegram")) return "telegram";
    if (id.includes("discord")) return "discord";
    if (id.includes("instagram")) return "instagram";
    if (id.includes("messenger") || id.includes("facebook") || id === "meta") return "messenger";
    if (id.includes("whatsapp")) return "whatsapp";
    if (id.includes("signal")) return "signal";
    return null;
}

/** Best-effort detection of which network a room is bridged from. */
function roomPlatform(room: Room): Platform {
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

function PlatformBadge({ room }: { room: Room }): JSX.Element | null {
    const platform = roomPlatform(room);
    if (platform === "matrix") return null;
    const meta = PLATFORM_META[platform];
    return (
        <span className="mx_YapPlatformBadge" style={{ backgroundColor: meta.color }} title={meta.name}>
            {meta.label}
        </span>
    );
}

function viewRoom(roomId: string): void {
    defaultDispatcher.dispatch({ action: Action.ViewRoom, room_id: roomId, metricsTrigger: "RoomList" });
}

/** All child room IDs currently listed in a space (joined or not). */
function spaceChildRoomIds(spaceRoom: Room | null | undefined): string[] {
    if (!spaceRoom) return [];
    return spaceRoom.currentState
        .getStateEvents(EventType.SpaceChild)
        .filter((ev) => !!ev.getContent().via)
        .map((ev) => ev.getStateKey())
        .filter((k): k is string => !!k);
}

const seenKey = (spaceId: string): string => `yap_seen_rooms_${spaceId}`;
function getSeenRooms(spaceId: string): Set<string> {
    try {
        return new Set(JSON.parse(localStorage.getItem(seenKey(spaceId)) ?? "[]"));
    } catch {
        return new Set();
    }
}
function markRoomsSeen(spaceId: string, ids: string[]): void {
    try {
        localStorage.setItem(seenKey(spaceId), JSON.stringify(ids));
    } catch {
        /* ignore quota errors */
    }
}

// ---- manual room order (per space, device-local) ----
const orderKey = (spaceId: string): string => `yap_room_order_${spaceId}`;
function getRoomOrder(spaceId: string): string[] {
    try {
        return JSON.parse(localStorage.getItem(orderKey(spaceId)) ?? "[]");
    } catch {
        return [];
    }
}
function setRoomOrder(spaceId: string, ids: string[]): void {
    try {
        localStorage.setItem(orderKey(spaceId), JSON.stringify(ids));
    } catch {
        /* ignore */
    }
}
/** Sort rooms by the manual order; unplaced rooms keep their (stable) default order at the end. */
function applyManualOrder(rooms: Room[], order: string[]): Room[] {
    const idx = new Map(order.map((id, i) => [id, i]));
    return [...rooms].sort((a, b) => {
        const ai = idx.has(a.roomId) ? idx.get(a.roomId)! : Number.MAX_SAFE_INTEGER;
        const bi = idx.has(b.roomId) ? idx.get(b.roomId)! : Number.MAX_SAFE_INTEGER;
        return ai - bi;
    });
}
/** Move draggedId to just before (or after) targetId within ids. `after` lets a
 *  row be dropped into the final slot of a section, which inserting-before can't reach. */
function reorderIds(ids: string[], draggedId: string, targetId: string, after: boolean): string[] {
    const arr = ids.filter((id) => id !== draggedId);
    let i = arr.indexOf(targetId);
    if (i < 0) return [...arr, draggedId];
    if (after) i += 1;
    arr.splice(i, 0, draggedId);
    return arr;
}

type DropPos = "before" | "after" | null;

function rowClasses(room: Room, activeRoomId: string | null, extra = "", dropPos: DropPos = null): string {
    const unread = RoomNotificationStateStore.instance.getRoomState(room).isUnread;
    return (
        "mx_YapRoomRow" +
        extra +
        (room.roomId === activeRoomId ? " mx_YapRoomRow_active" : "") +
        (unread ? " mx_YapRoomRow_unread" : "") +
        (dropPos === "before" ? " mx_YapRoomRow_dropBefore" : "") +
        (dropPos === "after" ? " mx_YapRoomRow_dropAfter" : "")
    );
}

function RoomBadge({ room }: { room: Room }): JSX.Element | null {
    const notif = RoomNotificationStateStore.instance.getRoomState(room);
    if (notif.count <= 0) return null;
    return (
        <span className={"mx_YapRoomRow_badge" + (notif.hasMentions ? " mx_YapRoomRow_badge_mention" : "")}>
            {notif.count}
        </span>
    );
}

type DragProps = React.HTMLAttributes<HTMLDivElement> & { draggable?: boolean };
type RowProps = { room: Room; activeRoomId: string | null; drag: DragProps; dropPos: DropPos };

function ChannelRow({ room, activeRoomId, drag, dropPos }: RowProps): JSX.Element {
    return (
        <div
            className={rowClasses(room, activeRoomId, "", dropPos)}
            role="treeitem"
            tabIndex={0}
            title={room.name}
            onClick={() => viewRoom(room.roomId)}
            {...drag}
        >
            <span className="mx_YapRoomRow_glyph">#</span>
            <span className="mx_YapRoomRow_name">{room.name}</span>
            <RoomBadge room={room} />
        </div>
    );
}

/** Avatars + names of who is currently in this voice room's call (read-only). */
function VoiceRoomMembers({ room }: { room: Room }): JSX.Element | null {
    const call = useCall(room.roomId);
    const members = useParticipatingMembers(call);
    if (members.length === 0) return null;
    return (
        <div className="mx_YapVoiceMembers">
            {members.map((m) => (
                <div className="mx_YapVoiceMember" key={m.userId} title={m.name}>
                    <MemberAvatar member={m} size="22px" hideTitle />
                    <span className="mx_YapVoiceMember_name">{m.name}</span>
                </div>
            ))}
        </div>
    );
}

function VoiceRoomRow({ room, activeRoomId, drag, dropPos }: RowProps): JSX.Element {
    return (
        <div className="mx_YapVoiceRoom">
            <div
                className={rowClasses(room, activeRoomId, " mx_YapRoomRow_voice", dropPos)}
                role="treeitem"
                tabIndex={0}
                title={room.name}
                onClick={() => viewRoom(room.roomId)}
                {...drag}
            >
                <AudioIcon className="mx_YapRoomRow_glyphSvg" width="18" height="18" />
                <span className="mx_YapRoomRow_name">{room.name}</span>
                <RoomBadge room={room} />
            </div>
            <VoiceRoomMembers room={room} />
        </div>
    );
}

function DmRow({ room, activeRoomId, drag, dropPos }: RowProps): JSX.Element {
    return (
        <div
            className={rowClasses(room, activeRoomId, " mx_YapRoomRow_dm", dropPos)}
            role="treeitem"
            tabIndex={0}
            title={room.name}
            onClick={() => viewRoom(room.roomId)}
            {...drag}
        >
            <RoomAvatar room={room} size="24px" />
            <span className="mx_YapRoomRow_name">{room.name}</span>
            <PlatformBadge room={room} />
            <RoomBadge room={room} />
        </div>
    );
}

function InviteRow({ room }: { room: Room }): JSX.Element {
    return (
        <div
            className="mx_YapRoomRow mx_YapRoomRow_invite"
            role="treeitem"
            tabIndex={0}
            title={room.name}
            onClick={() => viewRoom(room.roomId)}
        >
            <RoomAvatar room={room} size="24px" />
            <span className="mx_YapRoomRow_name">{room.name}</span>
            <span className="mx_YapRoomRow_inviteBadge">Invite</span>
        </div>
    );
}

export function YapRoomList(): JSX.Element {
    const [rooms, setRooms] = useState<Room[]>(currentRooms);
    const [activeRoomId, setActiveRoomId] = useState<string | null>(() =>
        SdkContextClass.instance.roomViewStore.getRoomId(),
    );
    const [, setTick] = useState(0);
    const dragId = useRef<string | null>(null);
    const [dragOver, setDragOver] = useState<{ id: string; after: boolean } | null>(null);

    useEffect(() => {
        const update = (): void => {
            setRooms(currentRooms());
            setTick((t) => t + 1);
        };
        RoomListStoreV3.instance.on(LISTS_UPDATE_EVENT, update);
        update();
        return () => {
            RoomListStoreV3.instance.off(LISTS_UPDATE_EVENT, update);
        };
    }, []);

    useEffect(() => {
        const rvs = SdkContextClass.instance.roomViewStore;
        const onActive = (): void => setActiveRoomId(rvs.getRoomId());
        rvs.on(UPDATE_EVENT, onActive);
        return () => {
            rvs.off(UPDATE_EVENT, onActive);
        };
    }, []);

    const activeSpaceRoom = SpaceStore.instance.activeSpaceRoom;
    // Use the active space KEY (not the room id) so manual ordering also works in
    // Home and other meta-spaces, where activeSpaceRoom is null.
    const spaceId = SpaceStore.instance.activeSpace;

    const invites = rooms.filter((r) => r.getMyMembership() === KnownMembership.Invite);
    const joinedRaw = rooms.filter((r) => r.getMyMembership() === KnownMembership.Join);
    const joined = spaceId ? applyManualOrder(joinedRaw, getRoomOrder(spaceId)) : joinedRaw;

    const voice = joined.filter((r) => !isDm(r) && isVideoRoom(r));
    const channels = joined.filter((r) => !isDm(r) && !isVideoRoom(r));
    const dms = joined.filter(isDm);
    const joinedOrderIds = joined.map((r) => r.roomId);

    // Drag-and-drop manual ordering. Returns the draggable props for a room row.
    // Drop position (before/after the target) is derived from the cursor's vertical
    // position within the row, so a row can be dropped into the last slot.
    const dropAfterForEvent = (e: React.DragEvent<HTMLDivElement>): boolean => {
        const rect = e.currentTarget.getBoundingClientRect();
        return e.clientY > rect.top + rect.height / 2;
    };
    const makeDrag = (roomId: string): DragProps => ({
        draggable: true,
        onDragStart: (e) => {
            dragId.current = roomId;
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setData("text/plain", roomId); // required for Firefox to start the drag
        },
        onDragOver: (e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = "move";
            if (!dragId.current || dragId.current === roomId) return;
            const after = dropAfterForEvent(e);
            setDragOver((prev) => (prev?.id === roomId && prev.after === after ? prev : { id: roomId, after }));
        },
        onDragEnd: () => {
            dragId.current = null;
            setDragOver(null);
        },
        onDrop: (e) => {
            e.preventDefault();
            const dragged = dragId.current;
            const after = dropAfterForEvent(e);
            dragId.current = null;
            setDragOver(null);
            if (!dragged || dragged === roomId || !spaceId) return;
            setRoomOrder(spaceId, reorderIds(joinedOrderIds, dragged, roomId, after));
            setTick((t) => t + 1);
        },
    });

    const childIds = spaceChildRoomIds(activeSpaceRoom);
    const seen = activeSpaceRoom ? getSeenRooms(activeSpaceRoom.roomId) : new Set<string>();
    const newRoomCount = activeSpaceRoom ? childIds.filter((id) => !seen.has(id)).length : 0;
    const newRoomLabel =
        newRoomCount > 0
            ? `Since you last looked, ${newRoomCount} new room${newRoomCount === 1 ? "" : "s"}`
            : undefined;

    const onBrowse = (): void => {
        if (!activeSpaceRoom) return;
        markRoomsSeen(activeSpaceRoom.roomId, spaceChildRoomIds(activeSpaceRoom));
        viewRoom(activeSpaceRoom.roomId);
        setTick((t) => t + 1);
    };

    useEffect(() => {
        const space = SpaceStore.instance.activeSpaceRoom;
        if (!space) return;
        if (localStorage.getItem(seenKey(space.roomId)) === null) {
            markRoomsSeen(space.roomId, spaceChildRoomIds(space));
        }
        const onState = (): void => setTick((t) => t + 1);
        space.currentState.on(RoomStateEvent.Update, onState);
        return () => {
            space.currentState.off(RoomStateEvent.Update, onState);
        };
    }, [activeSpaceRoom?.roomId]);

    return (
        <div className="mx_YapRoomList" role="tree">
            {activeSpaceRoom && (
                <div
                    className="mx_YapBrowseRooms"
                    role="treeitem"
                    tabIndex={0}
                    onClick={onBrowse}
                    title={newRoomLabel}
                >
                    <ExploreIcon className="mx_YapRoomRow_glyphSvg" width="18" height="18" />
                    <span className="mx_YapBrowseRooms_label">Browse rooms</span>
                    {newRoomCount > 0 && (
                        <span className="mx_YapBrowseRooms_count" aria-label={newRoomLabel}>
                            {newRoomCount}
                        </span>
                    )}
                </div>
            )}

            {invites.length > 0 && <div className="mx_YapRoomList_header">Invites</div>}
            {invites.map((room) => (
                <InviteRow key={room.roomId} room={room} />
            ))}

            {channels.length > 0 && <div className="mx_YapRoomList_header">Text Channels</div>}
            {channels.map((room) => (
                <ChannelRow
                    key={room.roomId}
                    room={room}
                    activeRoomId={activeRoomId}
                    drag={makeDrag(room.roomId)}
                    dropPos={dragOver?.id === room.roomId ? (dragOver.after ? "after" : "before") : null}
                />
            ))}

            {voice.length > 0 && <div className="mx_YapRoomList_header">Voice Channels</div>}
            {voice.map((room) => (
                <VoiceRoomRow
                    key={room.roomId}
                    room={room}
                    activeRoomId={activeRoomId}
                    drag={makeDrag(room.roomId)}
                    dropPos={dragOver?.id === room.roomId ? (dragOver.after ? "after" : "before") : null}
                />
            ))}

            {dms.length > 0 && <div className="mx_YapRoomList_header">Direct Messages</div>}
            {dms.map((room) => (
                <DmRow
                    key={room.roomId}
                    room={room}
                    activeRoomId={activeRoomId}
                    drag={makeDrag(room.roomId)}
                    dropPos={dragOver?.id === room.roomId ? (dragOver.after ? "after" : "before") : null}
                />
            ))}
        </div>
    );
}

export default YapRoomList;
