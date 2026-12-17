/*
Yap reskin — Discord-style room list.
Sections: INVITES, TEXT/VOICE channels, DIRECT MESSAGES (Home only).
Supports per-space manual drag-and-drop ordering (stored device-locally),
falling back to RoomListStoreV3's default sort for any unplaced room.
Call presence via CallStore (read-only).
*/
import React, { useCallback, useEffect, useRef, useState, type JSX } from "react";
import {
    type Room,
    type Thread,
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
import { SDKContextClass } from "../../../../contexts/SDKContextClass";
import { RoomNotificationStateStore } from "../../../../stores/notifications/RoomNotificationStateStore";
import { NotificationLevel } from "../../../../stores/notifications/NotificationLevel";
import { UPDATE_EVENT } from "../../../../stores/AsyncStore";
import { useCall, useParticipatingMembers } from "../../../../hooks/useCall";
import {
    setPendingBlapThreadFocus,
    getBlapCenteredThreadId,
    onBlapCenteredThreadChange,
} from "../../../../stores/BlapThreadFocus";
import RightPanelStore from "../../../../stores/right-panel/RightPanelStore";
import { RightPanelPhases } from "../../../../stores/right-panel/RightPanelStorePhases";
import ExploreIcon from "@vector-im/compound-design-tokens/assets/web/icons/explore";
import FavouriteIcon from "@vector-im/compound-design-tokens/assets/web/icons/favourite";
import { DefaultTagID } from "../../../../stores/room-list-v3/skip-list/tag";
import { tagRoom } from "../../../../utils/room/tagRoom";
import ThreadsIcon from "@vector-im/compound-design-tokens/assets/web/icons/threads";
import { clearRoomNotification } from "../../../../utils/notifications";
import { RoomNotifState } from "../../../../RoomNotifs";
import { useNotificationState } from "../../../../hooks/useRoomNotificationState";
import { YapRoomRowMenu, YapSectionMenu } from "./YapRoomListMenus";
import {
    BUILTIN_LABELS,
    BUILTIN_SECTIONS,
    PLATFORM_META,
    SECTION_CHANNELS,
    SECTION_DMS,
    SECTION_VOICE,
    type SectionId,
    applyManualOrder,
    computeRoomDrop,
    getCollapsed,
    getDmStarredOnly,
    getGroups,
    getRoomGroups,
    getRoomOrder,
    getSectionOrder,
    getSeenRooms,
    isCustomSection,
    isFavourite,
    isValidRoomDropTarget,
    markRoomsSeen,
    nearestDropTarget,
    newGroupId,
    reorderIds,
    roomPlatform,
    seenKey,
    setCollapsed,
    setDmStarredOnly,
    setGroups,
    setRoomGroups,
    setRoomOrder,
    setSectionOrder,
    spaceChildRoomIds,
    threadLabel,
} from "./YapRoomListModel";

function currentRooms(): Room[] {
    // Filter by space membership LIVE (SpaceStore.isRoomInSpace) instead of using
    // getSortedRoomsInActiveSpace(): the store caches an isInActiveSpace flag per room
    // that is only recomputed on space *switch*. With lazy-loaded sync only ~6 space
    // members (the sync "heroes" + self) are known at that moment, so DMs with
    // everyone else were missing until the next space switch — the "DM section caps
    // at 6 in random order" bug.
    const spaceKey = SDKContextClass.instance.spaceStore.activeSpace;
    return RoomListStoreV3.instance.getSortedRooms().filter((room) => {
        const m = room.getMyMembership();
        // Invites bypass the space filter entirely: a brand-new invite is not a child
        // of any space (and a DM invite only matched if the inviter happened to be a
        // member of the current space), so pending invites were completely invisible
        // while a space was selected — exactly how a new chat request got missed.
        if (m === KnownMembership.Invite) return true;
        return m === KnownMembership.Join && SDKContextClass.instance.spaceStore.isRoomInSpace(spaceKey, room.roomId);
    });
}

function isDm(room: Room): boolean {
    return !!DMRoomMap.shared()?.getUserIdForRoomId(room.roomId);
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


type DropPos = "before" | "after" | null;

/**
 * Whether the room's notifications are muted. Follows the notification setting as
 * it changes (from the right-click menu, room settings or another device), so the
 * row dims at once.
 */
function useRoomMuted(room: Room): boolean {
    return useNotificationState(room)[0] === RoomNotifState.Mute;
}

function rowClasses(
    room: Room,
    activeRoomId: string | null,
    extra = "",
    dropPos: DropPos = null,
    muted = false,
): string {
    const unread = RoomNotificationStateStore.instance.getRoomState(room).isUnread;
    return (
        "mx_YapRoomRow" +
        extra +
        (room.roomId === activeRoomId ? " mx_YapRoomRow_active" : "") +
        (unread ? " mx_YapRoomRow_unread" : "") +
        (muted ? " mx_YapRoomRow_muted" : "") +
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

type DragProps = React.HTMLAttributes<HTMLDivElement> & {
    "draggable"?: boolean;
    /** Marks a room row as a drop target: its room id. */
    "data-yap-room"?: string;
    /** On a room row: the section it is listed in. */
    "data-yap-section"?: string;
    /** Marks a section header as a drop target: its section id. */
    "data-yap-header"?: string;
};

/** Where the dragged room or section would land right now; drives the drop indicator. */
type DragOverState = {
    /** the room row or the section it would land on */
    id: string;
    after: boolean;
    target: "room" | "sectionReorder" | "sectionInto";
};

/** Everything in the list that a drag can be dropped on. */
const DROP_TARGET_SELECTOR = "[data-yap-room],[data-yap-header],[data-yap-group-empty]";
type RowProps = { room: Room; activeRoomId: string | null; drag: DragProps; dropPos: DropPos };

function ChannelRow({ room, activeRoomId, drag, dropPos }: RowProps): JSX.Element {
    const muted = useRoomMuted(room);
    return (
        <div
            className={rowClasses(room, activeRoomId, "", dropPos, muted)}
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
    const muted = useRoomMuted(room);
    return (
        <div className="mx_YapVoiceRoom">
            <div
                className={rowClasses(room, activeRoomId, " mx_YapRoomRow_voice", dropPos, muted)}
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
    const starred = isFavourite(room);
    const muted = useRoomMuted(room);
    return (
        <div
            className={rowClasses(room, activeRoomId, " mx_YapRoomRow_dm", dropPos, muted)}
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
            <button
                className={"mx_YapRoomRow_star" + (starred ? " mx_YapRoomRow_star_active" : "")}
                title={starred ? "Remove from starred" : "Add to starred"}
                aria-label={starred ? "Remove from starred" : "Add to starred"}
                aria-pressed={starred}
                onClick={(e) => {
                    e.stopPropagation();
                    tagRoom(room, DefaultTagID.Favourite);
                }}
            >
                <FavouriteIcon width="14" height="14" />
            </button>
        </div>
    );
}

/** Inline rename box for a user-created group (Electron has no window.prompt). */
function GroupNameEditor({
    value,
    onChange,
    onCommit,
    onCancel,
}: {
    value: string;
    onChange: (v: string) => void;
    onCommit: () => void;
    onCancel: () => void;
}): JSX.Element {
    return (
        <input
            className="mx_YapRoomList_header_input"
            value={value}
            autoFocus
            maxLength={40}
            aria-label="Group name"
            onChange={(e) => onChange(e.target.value)}
            onBlur={onCommit}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
                // Keep Enter/Space/Escape away from the header's collapse toggle.
                e.stopPropagation();
                if (e.key === "Enter") onCommit();
                if (e.key === "Escape") onCancel();
            }}
        />
    );
}

/** Discord-style collapsible section header (chevron rotates when collapsed).
 *  Draggable to reorder sections; a room dropped on it joins that section. */
function SectionHeader({
    label,
    collapsed,
    onToggle,
    trailing,
    actions,
    editor,
    drag,
    extraClass = "",
    onContextMenu,
}: {
    label: string;
    collapsed: boolean;
    onToggle: () => void;
    /** opens the header's right-click menu */
    onContextMenu?: React.MouseEventHandler<HTMLDivElement>;
    trailing?: React.ReactNode;
    /** hover-only controls (rename / delete for user groups) */
    actions?: React.ReactNode;
    /** when set, the label is replaced by an inline rename box */
    editor?: React.ReactNode;
    drag?: DragProps;
    extraClass?: string;
}): JSX.Element {
    return (
        <div
            className={
                "mx_YapRoomList_header mx_YapRoomList_header_toggle" +
                (collapsed ? " mx_YapRoomList_header_collapsed" : "") +
                extraClass
            }
            role="button"
            tabIndex={0}
            aria-expanded={!collapsed}
            onClick={onToggle}
            onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") onToggle();
            }}
            onContextMenu={onContextMenu}
            {...drag}
        >
            <span className="mx_YapRoomList_header_chevron" aria-hidden="true">
                ▾
            </span>
            {editor ?? <span className="mx_YapRoomList_header_label">{label}</span>}
            {actions && <span className="mx_YapRoomList_header_actions">{actions}</span>}
            {trailing}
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
        .filter((t) => t.id === openId || room.getThreadUnreadNotificationCount(t.id, NotificationCountType.Total) > 0)
        .sort(
            (a, b) =>
                (b.replyToEvent?.getTs() ?? b.rootEvent?.getTs() ?? 0) -
                (a.replyToEvent?.getTs() ?? a.rootEvent?.getTs() ?? 0),
        )
        .slice(0, MAX_THREADS_PER_CHANNEL);
}


function ThreadRow({ room, thread, active }: { room: Room; thread: Thread; active: boolean }): JSX.Element {
    const label = threadLabel(thread);
    const count = room.getThreadUnreadNotificationCount(thread.id, NotificationCountType.Total);
    const mention = room.getThreadUnreadNotificationCount(thread.id, NotificationCountType.Highlight) > 0;
    const onClick = (): void => {
        // Already viewing this channel: RoomView is mounted, center directly
        // (viewRoom would uncenter, and a same-room ViewRoom may not re-emit).
        if (thread.rootEvent && SDKContextClass.instance.roomViewStore.getRoomId() === room.roomId) {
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
            className={
                "mx_YapRoomRow mx_YapThreadRow" +
                (active ? " mx_YapRoomRow_active" : "") +
                (count > 0 ? " mx_YapRoomRow_unread" : "")
            }
            role="treeitem"
            tabIndex={0}
            aria-selected={active}
            title={label}
            onClick={onClick}
            onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault(); // Space must not scroll the list
                    onClick();
                }
            }}
        >
            <ThreadsIcon className="mx_YapThreadRow_glyph" width="16" height="16" aria-hidden="true" />
            <span className="mx_YapRoomRow_name">{label}</span>
            {count > 0 && (
                <span className={"mx_YapRoomRow_badge" + (mention ? " mx_YapRoomRow_badge_mention" : "")}>{count}</span>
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
        SDKContextClass.instance.roomViewStore.getRoomId(),
    );
    const [, setTick] = useState(0);
    const dragId = useRef<string | null>(null);
    const dragSection = useRef<SectionId | null>(null);
    /** The built-in section the dragged room belongs to by type. */
    const dragNatural = useRef<SectionId | null>(null);
    const dragStartTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    // Set while a drag is running; `natural` is the dragged room's built-in section (null for a section drag).
    const [dragActive, setDragActive] = useState<{ natural: SectionId | null } | null>(null);
    const [dragOver, setDragOver] = useState<DragOverState | null>(null);
    // Mirror of dragOver, so a dragover that does not move the indicator sets no state.
    const dragOverRef = useRef<DragOverState | null>(null);
    const [editing, setEditing] = useState<{ id: SectionId; value: string } | null>(null);
    // Blap: right-click menus, on a room row and on a section header.
    const [rowMenu, setRowMenu] = useState<{ room: Room; left: number; top: number } | null>(null);
    const [sectionMenu, setSectionMenu] = useState<{ id: SectionId; left: number; top: number } | null>(null);

    const updateDragOver = (next: DragOverState | null): void => {
        const prev = dragOverRef.current;
        const same = prev && next && prev.id === next.id && prev.after === next.after && prev.target === next.target;
        if (prev === next || same) return;
        dragOverRef.current = next;
        setDragOver(next);
    };
    const endDrag = useCallback((): void => {
        if (dragStartTimer.current !== undefined) clearTimeout(dragStartTimer.current);
        dragStartTimer.current = undefined;
        dragId.current = null;
        dragSection.current = null;
        dragNatural.current = null;
        dragOverRef.current = null;
        setDragActive(null);
        setDragOver(null);
    }, []);
    // The drag state changes what is rendered (empty sections get a header to drop
    // on). Doing that inside dragstart moves the layout under the cursor, which can
    // make Chromium cancel the drag — so it waits until the drag has really begun.
    const beginDrag = (natural: SectionId | null): void => {
        if (dragStartTimer.current !== undefined) clearTimeout(dragStartTimer.current);
        dragStartTimer.current = setTimeout(() => {
            dragStartTimer.current = undefined;
            setDragActive({ natural });
        }, 0);
    };
    // A drag can end without the dragged row hearing about it (dropped outside the
    // list, cancelled with Escape), so also clear the drag state from the window.
    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent): void => {
            if (e.key === "Escape" && (dragId.current || dragSection.current)) endDrag();
        };
        window.addEventListener("dragend", endDrag);
        window.addEventListener("drop", endDrag);
        window.addEventListener("keydown", onKeyDown);
        return () => {
            window.removeEventListener("dragend", endDrag);
            window.removeEventListener("drop", endDrag);
            window.removeEventListener("keydown", onKeyDown);
            if (dragStartTimer.current !== undefined) clearTimeout(dragStartTimer.current);
        };
    }, [endDrag]);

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
        const rvs = SDKContextClass.instance.roomViewStore;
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

    const activeSpaceRoom = SDKContextClass.instance.spaceStore.activeSpaceRoom;
    // Use the active space KEY (not the room id) so manual ordering also works in
    // Home and other meta-spaces, where activeSpaceRoom is null.
    const spaceId = SDKContextClass.instance.spaceStore.activeSpace;

    // DMs live in Home only. Inside a real space the whole Direct Messages section is
    // gone (the "DM partner is a space member" heuristic put a DM list in every
    // server), so a pending DM invite falls back to the top Invites block there.
    const inSpace = !!activeSpaceRoom;
    const invites = rooms.filter((r) => r.getMyMembership() === KnownMembership.Invite);
    // In Home, DM invites are pinned into the DM section — a pending chat request
    // otherwise sat in the top Invites block, nowhere near the existing DMs.
    const dmInvites = inSpace ? [] : invites.filter(isDm);
    const otherInvites = inSpace ? invites : invites.filter((r) => !isDm(r));
    const joinedRaw = rooms.filter((r) => r.getMyMembership() === KnownMembership.Join);
    const joined = spaceId ? applyManualOrder(joinedRaw, getRoomOrder(spaceId)) : joinedRaw;

    // ---- sections ----
    // A room's natural section is decided by its type; a user can override that by
    // dragging it into one of their own groups (assignment stored per space).
    const groups = spaceId ? getGroups(spaceId) : [];
    const groupIds = new Set(groups.map((g) => g.id));
    const roomGroups = spaceId ? getRoomGroups(spaceId) : {};
    const naturalSection = (r: Room): SectionId =>
        isDm(r) ? SECTION_DMS : isVideoRoom(r) ? SECTION_VOICE : SECTION_CHANNELS;
    const sectionOf = (r: Room): SectionId => {
        const g = roomGroups[r.roomId];
        return g && groupIds.has(g) ? g : naturalSection(r);
    };
    const roomsBySection = new Map<SectionId, Room[]>();
    for (const r of inSpace ? joined.filter((r) => !isDm(r)) : joined) {
        const s = sectionOf(r);
        const list = roomsBySection.get(s);
        if (list) list.push(r);
        else roomsBySection.set(s, [r]);
    }
    // "default" vs "starred view" for the DM section, per space.
    const dmStarredOnly = spaceId ? getDmStarredOnly(spaceId) : false;
    // Starred view: an unstarred DM still surfaces while it has an unread notification
    // or is the chat currently open — read it, leave it, and it drops out again.
    const dmsAll = roomsBySection.get(SECTION_DMS) ?? [];
    roomsBySection.set(
        SECTION_DMS,
        dmStarredOnly
            ? dmsAll.filter(
                  (r) =>
                      isFavourite(r) ||
                      r.roomId === activeRoomId ||
                      RoomNotificationStateStore.instance.getRoomState(r).level >= NotificationLevel.Notification,
              )
            : dmsAll,
    );
    const orderedSections = spaceId ? getSectionOrder(spaceId, groups) : BUILTIN_SECTIONS;
    const joinedOrderIds = joined.map((r) => r.roomId);

    // Put a room into a section: a user group records an assignment, a built-in
    // section clears it (the room goes back to where its type puts it).
    const assignRoom = (roomId: string, sectionId: SectionId): void => {
        if (!spaceId) return;
        const map = getRoomGroups(spaceId);
        if (isCustomSection(sectionId)) map[roomId] = sectionId;
        else delete map[roomId];
        setRoomGroups(spaceId, map);
    };

    // ---- drag-and-drop manual ordering ----
    // Rows and headers only start drags. Where a drag may land is worked out here,
    // for the whole list: from the row, header or empty group under the cursor, or
    // from the nearest row when the cursor is over a gap or over something that is
    // not a target (thread rows, invites, voice members).
    const resolveDrop = (e: React.DragEvent<HTMLDivElement>): { accept: boolean; over: DragOverState | null } => {
        const refuse = { accept: false, over: null };
        const hit = e.target instanceof Element ? e.target.closest<HTMLElement>(DROP_TARGET_SELECTOR) : null;
        const nearest = (
            candidates: HTMLElement[],
            idOf: (el: HTMLElement) => string | undefined,
        ): { el: HTMLElement; id: string; after: boolean } | null => {
            const found = nearestDropTarget(
                candidates.map((el, i) => {
                    const rect = el.getBoundingClientRect();
                    return { id: String(i), top: rect.top, bottom: rect.bottom };
                }),
                e.clientY,
            );
            const el = found ? candidates[Number(found.id)] : undefined;
            const id = el ? idOf(el) : undefined;
            return found && el && id !== undefined ? { el, id, after: found.after } : null;
        };

        const draggedSection = dragSection.current;
        if (draggedSection) {
            const headers = hit?.dataset.yapHeader
                ? [hit]
                : Array.from(e.currentTarget.querySelectorAll<HTMLElement>("[data-yap-header]"));
            const found = nearest(headers, (el) => el.dataset.yapHeader);
            if (!found) return refuse;
            if (found.id === draggedSection) return { accept: true, over: null };
            return { accept: true, over: { id: found.id, after: found.after, target: "sectionReorder" } };
        }

        const dragged = dragId.current;
        const natural = dragNatural.current;
        if (!dragged || !natural) return refuse;
        // On a header or an empty group: the room joins that section.
        const into = hit?.dataset.yapHeader ?? hit?.dataset.yapGroupEmpty;
        if (into !== undefined) {
            if (!isValidRoomDropTarget(into, natural)) return refuse;
            return { accept: true, over: { id: into, after: false, target: "sectionInto" } };
        }
        const rows = hit ? [hit] : Array.from(e.currentTarget.querySelectorAll<HTMLElement>("[data-yap-room]"));
        const found = nearest(rows, (el) => el.dataset.yapRoom);
        // A built-in section only takes the rooms that belong to it; a drop there would snap back.
        if (!found || !isValidRoomDropTarget(found.el.dataset.yapSection ?? "", natural)) return refuse;
        if (found.id === dragged) return { accept: true, over: null };
        return { accept: true, over: { id: found.id, after: found.after, target: "room" } };
    };
    const onListDragOver = (e: React.DragEvent<HTMLDivElement>): void => {
        if (!dragId.current && !dragSection.current) return; // not one of our drags (e.g. a file)
        const { accept, over } = resolveDrop(e);
        if (accept) {
            e.preventDefault();
            e.dataTransfer.dropEffect = "move";
        }
        updateDragOver(over);
    };
    const onListDragLeave = (e: React.DragEvent<HTMLDivElement>): void => {
        // dragleave also fires when moving between rows; only clear the indicator once
        // the cursor is really outside the list.
        const rect = e.currentTarget.getBoundingClientRect();
        const outside =
            e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom;
        if (outside) updateDragOver(null);
    };
    const onListDrop = (e: React.DragEvent<HTMLDivElement>): void => {
        const draggedRoom = dragId.current;
        const natural = dragNatural.current;
        const draggedSection = dragSection.current;
        if (!draggedRoom && !draggedSection) return;
        e.preventDefault();
        const { over } = resolveDrop(e);
        endDrag();
        if (!over || !spaceId) return;
        if (over.target === "sectionReorder") {
            if (!draggedSection) return;
            setSectionOrder(spaceId, reorderIds(orderedSections, draggedSection, over.id, over.after));
        } else {
            if (!draggedRoom || !natural) return;
            const targetRoom = over.target === "room" ? joined.find((r) => r.roomId === over.id) : undefined;
            if (over.target === "room" && !targetRoom) return;
            const targetSection = targetRoom ? sectionOf(targetRoom) : over.id;
            const result = computeRoomDrop({
                order: joinedOrderIds,
                roomGroups: getRoomGroups(spaceId),
                draggedId: draggedRoom,
                naturalSection: natural,
                targetSection,
                targetRoomId: targetRoom?.roomId,
                after: over.after,
                sectionRoomIds: (roomsBySection.get(targetSection) ?? []).map((r) => r.roomId),
            });
            if (!result) return;
            setRoomOrder(spaceId, result.order);
            setRoomGroups(spaceId, result.roomGroups);
        }
        setTick((t) => t + 1);
    };

    /** The draggable props for a room row listed in `sectionId`. */
    const makeDrag = (room: Room, sectionId: SectionId): DragProps => ({
        "draggable": true,
        "data-yap-room": room.roomId,
        "data-yap-section": sectionId,
        "onDragStart": (e) => {
            dragId.current = room.roomId;
            dragNatural.current = naturalSection(room);
            dragSection.current = null;
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setData("text/plain", room.roomId); // required for Firefox to start the drag
            beginDrag(dragNatural.current);
        },
        "onDragEnd": endDrag,
    });

    // Section headers: drag one onto another to reorder sections; drop a room on a
    // header to move the room into that section (it lands at the section's end).
    const makeSectionDrag = (sectionId: SectionId): DragProps => ({
        // Not while its name is being edited: a draggable parent breaks selecting text in the box.
        "draggable": editing?.id !== sectionId,
        "data-yap-header": sectionId,
        "onDragStart": (e) => {
            e.stopPropagation();
            dragSection.current = sectionId;
            dragId.current = null;
            dragNatural.current = null;
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setData("text/plain", sectionId);
            beginDrag(null);
        },
        "onDragEnd": endDrag,
    });

    // ---- user-created groups ----
    const createGroup = (): void => {
        if (!spaceId) return;
        const id = newGroupId();
        setGroups(spaceId, [...groups, { id, name: "New group" }]);
        setEditing({ id, value: "New group" });
        setTick((t) => t + 1);
    };
    const commitRename = (): void => {
        if (!editing || !spaceId) return;
        const name = editing.value.trim();
        if (name)
            setGroups(
                spaceId,
                getGroups(spaceId).map((g) => (g.id === editing.id ? { ...g, name } : g)),
            );
        setEditing(null);
        setTick((t) => t + 1);
    };
    const deleteGroup = (id: SectionId): void => {
        if (!spaceId) return;
        setGroups(
            spaceId,
            getGroups(spaceId).filter((g) => g.id !== id),
        );
        const map = getRoomGroups(spaceId);
        for (const roomId of Object.keys(map)) if (map[roomId] === id) delete map[roomId];
        setRoomGroups(spaceId, map);
        setSectionOrder(
            spaceId,
            orderedSections.filter((s) => s !== id),
        );
        if (editing?.id === id) setEditing(null);
        setTick((t) => t + 1);
    };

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
        const space = SDKContextClass.instance.spaceStore.activeSpaceRoom;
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
        SDKContextClass.instance.spaceStore.on(spaceId, update);
        return () => {
            SDKContextClass.instance.spaceStore.off(spaceId, update);
        };
    }, [spaceId]);

    return (
        // The list itself only listens for drags, which are mouse-only; its rows take the focus.
        // oxlint-disable-next-line jsx-a11y/interactive-supports-focus
        <div
            className="mx_YapRoomList"
            role="tree"
            onDragOver={onListDragOver}
            onDragLeave={onListDragLeave}
            onDrop={onListDrop}
        >
            {activeSpaceRoom && (
                <div className="mx_YapBrowseRooms" role="treeitem" tabIndex={0} onClick={onBrowse} title={newRoomLabel}>
                    <ExploreIcon className="mx_YapRoomRow_glyphSvg" width="18" height="18" />
                    <span className="mx_YapBrowseRooms_label">Browse rooms</span>
                    {newRoomCount > 0 && (
                        <span className="mx_YapBrowseRooms_count" aria-label={newRoomLabel}>
                            {newRoomCount}
                        </span>
                    )}
                </div>
            )}

            {otherInvites.length > 0 && <div className="mx_YapRoomList_header">Invites</div>}
            {otherInvites.map((room) => (
                <InviteRow key={room.roomId} room={room} />
            ))}

            {orderedSections.map((sectionId) => {
                if (sectionId === SECTION_DMS && inSpace) return null;
                const custom = isCustomSection(sectionId);
                const group = custom ? groups.find((g) => g.id === sectionId) : undefined;
                const sectionRooms = roomsBySection.get(sectionId) ?? [];
                const isDms = sectionId === SECTION_DMS;
                // Built-in sections hide when empty — except while a drag is running
                // and groups exist, so a room can always be dragged back out of a group
                // (into the one built-in section it belongs to).
                const showHeader =
                    custom ||
                    sectionRooms.length > 0 ||
                    (isDms && (dmInvites.length > 0 || dmStarredOnly)) ||
                    (!!dragActive &&
                        groups.length > 0 &&
                        (dragActive.natural === null || dragActive.natural === sectionId));
                if (!showHeader) return null;
                const isCollapsed = !!collapsed[sectionId];
                const visibleRooms = isCollapsed ? visibleWhenCollapsed(sectionRooms, activeRoomId) : sectionRooms;
                const headerDrop =
                    dragOver?.id === sectionId && dragOver.target !== "room"
                        ? dragOver.target === "sectionInto"
                            ? " mx_YapRoomList_header_dropInto"
                            : dragOver.after
                              ? " mx_YapRoomList_header_dropAfter"
                              : " mx_YapRoomList_header_dropBefore"
                        : "";
                const rowProps = (room: Room): RowProps => ({
                    room,
                    activeRoomId,
                    drag: {
                        ...makeDrag(room, sectionId),
                        onContextMenu: (e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setSectionMenu(null);
                            setRowMenu({ room, left: e.clientX, top: e.clientY });
                        },
                    },
                    dropPos:
                        dragOver?.target === "room" && dragOver.id === room.roomId
                            ? dragOver.after
                                ? "after"
                                : "before"
                            : null,
                });
                return (
                    <React.Fragment key={sectionId}>
                        <SectionHeader
                            label={group?.name ?? BUILTIN_LABELS[sectionId] ?? sectionId}
                            collapsed={isCollapsed}
                            onToggle={() => toggleSection(sectionId)}
                            drag={makeSectionDrag(sectionId)}
                            onContextMenu={(e) => {
                                // The rename box keeps the normal text menu.
                                if (e.target instanceof HTMLInputElement) return;
                                e.preventDefault();
                                e.stopPropagation();
                                setRowMenu(null);
                                setSectionMenu({ id: sectionId, left: e.clientX, top: e.clientY });
                            }}
                            extraClass={(custom ? " mx_YapRoomList_header_group" : "") + headerDrop}
                            editor={
                                editing?.id === sectionId ? (
                                    <GroupNameEditor
                                        value={editing.value}
                                        onChange={(v) => setEditing({ id: sectionId, value: v })}
                                        onCommit={commitRename}
                                        onCancel={() => setEditing(null)}
                                    />
                                ) : undefined
                            }
                            actions={
                                custom && group && editing?.id !== sectionId ? (
                                    <>
                                        <button
                                            className="mx_YapRoomList_header_action"
                                            title="Rename group"
                                            aria-label="Rename group"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                setEditing({ id: sectionId, value: group.name });
                                            }}
                                        >
                                            ✎
                                        </button>
                                        <button
                                            className="mx_YapRoomList_header_action"
                                            title="Delete group (rooms go back to their sections)"
                                            aria-label="Delete group"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                deleteGroup(sectionId);
                                            }}
                                        >
                                            ✕
                                        </button>
                                    </>
                                ) : undefined
                            }
                            trailing={
                                isDms ? (
                                    <button
                                        className={
                                            "mx_YapRoomList_header_star" +
                                            (dmStarredOnly ? " mx_YapRoomList_header_star_active" : "")
                                        }
                                        title={
                                            dmStarredOnly ? "Show all conversations" : "Show starred conversations only"
                                        }
                                        aria-label={
                                            dmStarredOnly ? "Show all conversations" : "Show starred conversations only"
                                        }
                                        aria-pressed={dmStarredOnly}
                                        onClick={(e) => {
                                            // Don't let the star tap fall through to the collapse toggle.
                                            e.stopPropagation();
                                            if (spaceId) setDmStarredOnly(spaceId, !dmStarredOnly);
                                            setTick((t) => t + 1);
                                        }}
                                    >
                                        <FavouriteIcon width="14" height="14" />
                                    </button>
                                ) : undefined
                            }
                        />
                        {/* Pending DM invites pin to the top of the section, collapse-proof. */}
                        {isDms && dmInvites.map((room) => <InviteRow key={room.roomId} room={room} />)}
                        {custom && sectionRooms.length === 0 && !isCollapsed && (
                            <div
                                className={
                                    "mx_YapRoomList_groupEmpty" +
                                    (dragOver?.id === sectionId && dragOver.target === "sectionInto"
                                        ? " mx_YapRoomList_groupEmpty_dropInto"
                                        : "")
                                }
                                data-yap-group-empty={sectionId}
                            >
                                Drag channels or chats here
                            </div>
                        )}
                        {visibleRooms.map((room) => {
                            const kind = naturalSection(room);
                            if (kind === SECTION_DMS) return <DmRow key={room.roomId} {...rowProps(room)} />;
                            if (kind === SECTION_VOICE) return <VoiceRoomRow key={room.roomId} {...rowProps(room)} />;
                            return (
                                <React.Fragment key={room.roomId}>
                                    <ChannelRow {...rowProps(room)} />
                                    {!isCollapsed &&
                                        activeThreads(room).map((t) => (
                                            <ThreadRow
                                                key={t.id}
                                                room={room}
                                                thread={t}
                                                active={room.roomId === activeRoomId && t.id === openThreadId(room)}
                                            />
                                        ))}
                                </React.Fragment>
                            );
                        })}
                    </React.Fragment>
                );
            })}

            {spaceId && (
                <div
                    className="mx_YapRoomList_newGroup"
                    role="button"
                    tabIndex={0}
                    onClick={createGroup}
                    onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") createGroup();
                    }}
                >
                    <span className="mx_YapRoomList_newGroup_plus" aria-hidden="true">
                        +
                    </span>
                    New group
                </div>
            )}

            {rowMenu && (
                <YapRoomRowMenu
                    room={rowMenu.room}
                    left={rowMenu.left}
                    top={rowMenu.top}
                    groups={groups}
                    currentGroup={isCustomSection(sectionOf(rowMenu.room)) ? sectionOf(rowMenu.room) : undefined}
                    onMoveToGroup={(groupId) => {
                        // A built-in section id clears the assignment: the room goes back to where its type puts it.
                        assignRoom(rowMenu.room.roomId, groupId ?? naturalSection(rowMenu.room));
                        setTick((t) => t + 1);
                    }}
                    onFinished={() => setRowMenu(null)}
                />
            )}
            {sectionMenu &&
                (() => {
                    const { id } = sectionMenu;
                    const group = groups.find((g) => g.id === id);
                    const sectionRooms = roomsBySection.get(id) ?? [];
                    return (
                        <YapSectionMenu
                            left={sectionMenu.left}
                            top={sectionMenu.top}
                            collapsed={!!collapsed[id]}
                            onToggle={() => toggleSection(id)}
                            onMarkAllRead={
                                sectionRooms.length > 0
                                    ? () => sectionRooms.forEach((r) => void clearRoomNotification(r, r.client))
                                    : undefined
                            }
                            onRename={group ? () => setEditing({ id, value: group.name }) : undefined}
                            onDelete={group ? () => deleteGroup(id) : undefined}
                            onFinished={() => setSectionMenu(null)}
                        />
                    );
                })()}
        </div>
    );
}

export default YapRoomList;
