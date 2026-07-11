/*
Yap reskin — Discord-style room list.
Sections: INVITES, TEXT/VOICE channels, DIRECT MESSAGES.
Supports per-space manual drag-and-drop ordering (stored device-locally),
falling back to RoomListStoreV3's default sort for any unplaced room.
Call presence via CallStore (read-only).
*/
import React, { useEffect, useRef, useState, type JSX } from "react";
import {
    type Room,
    type Thread,
    EventType,
    RoomStateEvent,
    KnownMembership,
    NotificationCountType,
} from "matrix-js-sdk/src/matrix";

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
import { NotificationLevel } from "../../../../stores/notifications/NotificationLevel";
import { UPDATE_EVENT } from "../../../../stores/AsyncStore";
import { useCall, useParticipatingMembers } from "../../../../hooks/useCall";
import SpaceStore from "../../../../stores/spaces/SpaceStore";
import {
    setPendingBlapThreadFocus,
    getBlapCenteredThreadId,
    onBlapCenteredThreadChange,
} from "../../../../stores/BlapThreadFocus";
import RightPanelStore from "../../../../stores/right-panel/RightPanelStore";
import { RightPanelPhases } from "../../../../stores/right-panel/RightPanelStorePhases";
import ExploreIcon from "@vector-im/compound-design-tokens/assets/web/icons/explore";

function currentRooms(): Room[] {
    // Filter by space membership LIVE (SpaceStore.isRoomInSpace) instead of using
    // getSortedRoomsInActiveSpace(): the store caches an isInActiveSpace flag per room
    // that is only recomputed on space *switch*. With lazy-loaded sync only ~6 space
    // members (the sync "heroes" + self) are known at that moment, so DMs with
    // everyone else were missing until the next space switch — the "DM section caps
    // at 6 in random order" bug.
    const spaceKey = SpaceStore.instance.activeSpace;
    return RoomListStoreV3.instance
        .getSortedRooms()
        .filter((room) => SpaceStore.instance.isRoomInSpace(spaceKey, room.roomId))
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
    // Blap: navigating via the room list always lands on the channel timeline —
    // clicking the active channel while a thread is centered acts like "back".
    defaultDispatcher.dispatch({ action: "blap_uncenter_thread" });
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

// ---- collapsed section state (per space, device-local) ----
type SectionId = "channels" | "voice" | "dms";
const collapseKey = (spaceId: string): string => `yap_sections_collapsed_${spaceId}`;
function getCollapsed(spaceId: string): Partial<Record<SectionId, boolean>> {
    try {
        return JSON.parse(localStorage.getItem(collapseKey(spaceId)) ?? "{}");
    } catch {
        return {};
    }
}
function setCollapsed(spaceId: string, section: SectionId, collapsed: boolean): void {
    try {
        localStorage.setItem(collapseKey(spaceId), JSON.stringify({ ...getCollapsed(spaceId), [section]: collapsed }));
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

/** Discord-style collapsible section header (chevron rotates when collapsed). */
function SectionHeader({
    label,
    collapsed,
    onToggle,
}: {
    label: string;
    collapsed: boolean;
    onToggle: () => void;
}): JSX.Element {
    return (
        <div
            className={"mx_YapRoomList_header mx_YapRoomList_header_toggle" + (collapsed ? " mx_YapRoomList_header_collapsed" : "")}
            role="button"
            tabIndex={0}
            aria-expanded={!collapsed}
            onClick={onToggle}
            onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") onToggle();
            }}
        >
            <span className="mx_YapRoomList_header_chevron" aria-hidden="true">
                ▾
            </span>
            {label}
        </div>
    );
}

/** When a section is collapsed, notifying + active rooms stay visible (Discord
 *  behavior). Plain "activity" (grey dot) is NOT enough to pin a room, otherwise
 *  collapsed sections would almost never shrink. */
function visibleWhenCollapsed(rooms: Room[], activeRoomId: string | null): Room[] {
    return rooms.filter(
        (r) =>
            r.roomId === activeRoomId ||
            RoomNotificationStateStore.instance.getRoomState(r).level >= NotificationLevel.Notification,
    );
}

// ---- Discord-style threads-under-channel rows ----
const MAX_THREADS_PER_CHANNEL = 8;

/** The thread the user has open in this room right now (centered or sidebar), if any. */
function openThreadId(room: Room): string | undefined {
    const centeredId = getBlapCenteredThreadId(room.roomId);
    if (centeredId) return centeredId;
    const card = RightPanelStore.instance.currentCardForRoom(room.roomId);
    if (card.phase === RightPanelPhases.ThreadView) return card.state?.threadHeadEvent?.getId();
    return undefined;
}

/** Threads worth showing under a channel: unread ones, plus the one currently open — no timers. */
function activeThreads(room: Room): Thread[] {
    const openId = openThreadId(room);
    return room
        .getThreads()
        .filter(
            (t) =>
                t.id === openId ||
                room.getThreadUnreadNotificationCount(t.id, NotificationCountType.Total) > 0,
        )
        .sort(
            (a, b) =>
                (b.replyToEvent?.getTs() ?? b.rootEvent?.getTs() ?? 0) -
                (a.replyToEvent?.getTs() ?? a.rootEvent?.getTs() ?? 0),
        )
        .slice(0, MAX_THREADS_PER_CHANNEL);
}

/** Matrix threads have no titles, so label them with the root message. */
function threadLabel(thread: Thread): string {
    const body = thread.rootEvent?.getContent()?.body as string | undefined;
    return body?.replace(/\s+/g, " ").trim() || "Thread";
}

function ThreadRow({ room, thread }: { room: Room; thread: Thread }): JSX.Element {
    const count = room.getThreadUnreadNotificationCount(thread.id, NotificationCountType.Total);
    const mention = room.getThreadUnreadNotificationCount(thread.id, NotificationCountType.Highlight) > 0;
    const onClick = (): void => {
        // Already viewing this channel: RoomView is mounted, center directly
        // (viewRoom would uncenter, and a same-room ViewRoom may not re-emit).
        if (thread.rootEvent && SdkContextClass.instance.roomViewStore.getRoomId() === room.roomId) {
            defaultDispatcher.dispatch({ action: "blap_center_thread", event: thread.rootEvent });
            return;
        }
        // park the focus request first — RoomView consumes it when the room loads
        // (a dispatcher action would race RoomView mounting on room switch)
        if (thread.rootEvent) setPendingBlapThreadFocus(thread.rootEvent);
        viewRoom(room.roomId);
    };
    return (
        <div
            className="mx_YapRoomRow mx_YapThreadRow"
            role="treeitem"
            tabIndex={0}
            title={threadLabel(thread)}
            onClick={onClick}
        >
            <span className="mx_YapThreadRow_glyph" aria-hidden="true">
                ⤷
            </span>
            <span className="mx_YapRoomRow_name">{threadLabel(thread)}</span>
            {count > 0 && (
                <span className={"mx_YapRoomRow_badge" + (mention ? " mx_YapRoomRow_badge_mention" : "")}>
                    {count}
                </span>
            )}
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

    // The "open thread keeps its row" rule depends on focus mode and the right
    // panel — neither goes through the room list store, so re-render on both.
    useEffect(() => onBlapCenteredThreadChange(() => setTick((t) => t + 1)), []);
    useEffect(() => {
        const update = (): void => setTick((t) => t + 1);
        RightPanelStore.instance.on(UPDATE_EVENT, update);
        return () => {
            RightPanelStore.instance.off(UPDATE_EVENT, update);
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

    const collapsed = spaceId ? getCollapsed(spaceId) : {};
    const toggleSection = (section: SectionId): void => {
        if (!spaceId) return;
        setCollapsed(spaceId, section, !collapsed[section]);
        setTick((t) => t + 1);
    };

    const onBrowse = (): void => {
        if (!activeSpaceRoom) return;
        markRoomsSeen(activeSpaceRoom.roomId, spaceChildRoomIds(activeSpaceRoom));
        viewRoom(activeSpaceRoom.roomId);
        setTick((t) => t + 1);
    };

    useEffect(() => {
        const space = SpaceStore.instance.activeSpaceRoom;
        if (!space) return;
        // Make sure the full (lazy-loaded) member list is fetched, so every DM
        // partner counts as "in the space" — not just the sync heroes.
        space.loadMembersIfNeeded().catch(() => {});
        if (localStorage.getItem(seenKey(space.roomId)) === null) {
            markRoomsSeen(space.roomId, spaceChildRoomIds(space));
        }
        const onState = (): void => setTick((t) => t + 1);
        space.currentState.on(RoomStateEvent.Update, onState);
        return () => {
            space.currentState.off(RoomStateEvent.Update, onState);
        };
    }, [activeSpaceRoom?.roomId]);

    // SpaceStore emits the space's roomId when its membership info changes (e.g. the
    // full member list finishes loading). The room list store doesn't listen to this,
    // so re-read the rooms ourselves or the DM section stays stuck on the few members
    // known at space-switch time.
    useEffect(() => {
        if (!spaceId) return;
        const update = (): void => {
            setRooms(currentRooms());
            setTick((t) => t + 1);
        };
        SpaceStore.instance.on(spaceId, update);
        return () => {
            SpaceStore.instance.off(spaceId, update);
        };
    }, [spaceId]);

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

            {channels.length > 0 && (
                <SectionHeader
                    label="Text Channels"
                    collapsed={!!collapsed.channels}
                    onToggle={() => toggleSection("channels")}
                />
            )}
            {(collapsed.channels ? visibleWhenCollapsed(channels, activeRoomId) : channels).map((room) => (
                <React.Fragment key={room.roomId}>
                    <ChannelRow
                        room={room}
                        activeRoomId={activeRoomId}
                        drag={makeDrag(room.roomId)}
                        dropPos={dragOver?.id === room.roomId ? (dragOver.after ? "after" : "before") : null}
                    />
                    {!collapsed.channels &&
                        activeThreads(room).map((t) => <ThreadRow key={t.id} room={room} thread={t} />)}
                </React.Fragment>
            ))}

            {voice.length > 0 && (
                <SectionHeader
                    label="Voice Channels"
                    collapsed={!!collapsed.voice}
                    onToggle={() => toggleSection("voice")}
                />
            )}
            {(collapsed.voice ? visibleWhenCollapsed(voice, activeRoomId) : voice).map((room) => (
                <VoiceRoomRow
                    key={room.roomId}
                    room={room}
                    activeRoomId={activeRoomId}
                    drag={makeDrag(room.roomId)}
                    dropPos={dragOver?.id === room.roomId ? (dragOver.after ? "after" : "before") : null}
                />
            ))}

            {dms.length > 0 && (
                <SectionHeader
                    label="Direct Messages"
                    collapsed={!!collapsed.dms}
                    onToggle={() => toggleSection("dms")}
                />
            )}
            {(collapsed.dms ? visibleWhenCollapsed(dms, activeRoomId) : dms).map((room) => (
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
