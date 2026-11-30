/*
Yap reskin — Discord-style room list.
Sections: INVITES, TEXT/VOICE channels, DIRECT MESSAGES (Home only).
Supports per-space manual drag-and-drop ordering (stored device-locally),
falling back to RoomListStoreV3's default sort for any unplaced room.
Call presence via CallStore (read-only).
*/
import React, { useEffect, useRef, useState, type JSX } from "react";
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
import { MarkAsReadIcon, MarkAsUnreadIcon } from "@vector-im/compound-design-tokens/assets/web/icons";
import { _t } from "../../../../languageHandler";
import { clearRoomNotification, setMarkedUnreadState } from "../../../../utils/notifications";
import IconizedContextMenu, {
    IconizedContextMenuOption,
    IconizedContextMenuOptionList,
} from "../../context_menus/IconizedContextMenu";
import {
    BUILTIN_LABELS,
    BUILTIN_SECTIONS,
    PLATFORM_META,
    SECTION_CHANNELS,
    SECTION_DMS,
    SECTION_VOICE,
    type SectionId,
    applyManualOrder,
    getCollapsed,
    getDmStarredOnly,
    getGroups,
    getRoomGroups,
    getRoomOrder,
    getSectionOrder,
    getSeenRooms,
    isCustomSection,
    isFavourite,
    markRoomsSeen,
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
    const starred = isFavourite(room);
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
}: {
    label: string;
    collapsed: boolean;
    onToggle: () => void;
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


function ThreadRow({ room, thread }: { room: Room; thread: Thread }): JSX.Element {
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
    const [dragActive, setDragActive] = useState(false);
    const [dragOver, setDragOver] = useState<{
        id: string;
        after: boolean;
        target: "room" | "sectionReorder" | "sectionInto";
    } | null>(null);
    const [editing, setEditing] = useState<{ id: SectionId; value: string } | null>(null);
    // Blap: right-click menu on a room row (mark as read / unread).
    const [rowMenu, setRowMenu] = useState<{ room: Room; left: number; top: number } | null>(null);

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

    // Drag-and-drop manual ordering. Returns the draggable props for a room row.
    // Drop position (before/after the target) is derived from the cursor's vertical
    // position within the row, so a row can be dropped into the last slot.
    const dropAfterForEvent = (e: React.DragEvent<HTMLDivElement>): boolean => {
        const rect = e.currentTarget.getBoundingClientRect();
        return e.clientY > rect.top + rect.height / 2;
    };
    const endDrag = (): void => {
        dragId.current = null;
        dragSection.current = null;
        setDragActive(false);
        setDragOver(null);
    };
    const makeDrag = (roomId: string, sectionId: SectionId): DragProps => ({
        draggable: true,
        onDragStart: (e) => {
            dragId.current = roomId;
            setDragActive(true);
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setData("text/plain", roomId); // required for Firefox to start the drag
        },
        onDragOver: (e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = "move";
            if (!dragId.current || dragId.current === roomId) return;
            const after = dropAfterForEvent(e);
            setDragOver((prev) =>
                prev?.id === roomId && prev.after === after && prev.target === "room"
                    ? prev
                    : { id: roomId, after, target: "room" },
            );
        },
        onDragEnd: endDrag,
        onDrop: (e) => {
            e.preventDefault();
            const dragged = dragId.current;
            const after = dropAfterForEvent(e);
            endDrag();
            if (!dragged || dragged === roomId || !spaceId) return;
            setRoomOrder(spaceId, reorderIds(joinedOrderIds, dragged, roomId, after));
            // Dropping between rows of a section also moves the room into that section.
            assignRoom(dragged, sectionId);
            setTick((t) => t + 1);
        },
    });

    // Section headers: drag one onto another to reorder sections; drop a room on a
    // header to move the room into that section (it lands at the section's end).
    const makeSectionDrag = (sectionId: SectionId): DragProps => ({
        draggable: true,
        onDragStart: (e) => {
            e.stopPropagation();
            dragSection.current = sectionId;
            setDragActive(true);
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setData("text/plain", sectionId);
        },
        onDragOver: (e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = "move";
            if (dragSection.current) {
                if (dragSection.current === sectionId) return;
                const after = dropAfterForEvent(e);
                setDragOver((prev) =>
                    prev?.id === sectionId && prev.after === after && prev.target === "sectionReorder"
                        ? prev
                        : { id: sectionId, after, target: "sectionReorder" },
                );
            } else if (dragId.current) {
                setDragOver((prev) =>
                    prev?.id === sectionId && prev.target === "sectionInto"
                        ? prev
                        : { id: sectionId, after: false, target: "sectionInto" },
                );
            }
        },
        onDragEnd: endDrag,
        onDrop: (e) => {
            e.preventDefault();
            e.stopPropagation();
            const draggedSection = dragSection.current;
            const draggedRoom = dragId.current;
            const after = dropAfterForEvent(e);
            endDrag();
            if (!spaceId) return;
            if (draggedSection && draggedSection !== sectionId) {
                setSectionOrder(spaceId, reorderIds(orderedSections, draggedSection, sectionId, after));
            } else if (draggedRoom) {
                assignRoom(draggedRoom, sectionId);
                const others = (roomsBySection.get(sectionId) ?? []).filter((r) => r.roomId !== draggedRoom);
                const last = others[others.length - 1];
                if (last) setRoomOrder(spaceId, reorderIds(joinedOrderIds, draggedRoom, last.roomId, true));
            }
            setTick((t) => t + 1);
        },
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
        <div className="mx_YapRoomList" role="tree">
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
                // and groups exist, so a room can always be dragged back out of a group.
                const showHeader =
                    custom ||
                    sectionRooms.length > 0 ||
                    (isDms && (dmInvites.length > 0 || dmStarredOnly)) ||
                    (dragActive && groups.length > 0);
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
                        ...makeDrag(room.roomId, sectionId),
                        onContextMenu: (e) => {
                            e.preventDefault();
                            e.stopPropagation();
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
                            <div className="mx_YapRoomList_groupEmpty">Drag channels or chats here</div>
                        )}
                        {visibleRooms.map((room) => {
                            const kind = naturalSection(room);
                            if (kind === SECTION_DMS) return <DmRow key={room.roomId} {...rowProps(room)} />;
                            if (kind === SECTION_VOICE) return <VoiceRoomRow key={room.roomId} {...rowProps(room)} />;
                            return (
                                <React.Fragment key={room.roomId}>
                                    <ChannelRow {...rowProps(room)} />
                                    {!isCollapsed &&
                                        activeThreads(room).map((t) => <ThreadRow key={t.id} room={room} thread={t} />)}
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
                <IconizedContextMenu
                    left={rowMenu.left}
                    top={rowMenu.top}
                    onFinished={() => setRowMenu(null)}
                    className="mx_YapRoomRowMenu"
                    compact
                >
                    <IconizedContextMenuOptionList>
                        {/* Always offered, whatever the badge says: this is the manual fix for a room
                            that wrongly shows as unread. Sends a read receipt for the latest event
                            and zeroes the local counters, thread counters included. */}
                        <IconizedContextMenuOption
                            label={_t("room|context_menu|mark_read")}
                            icon={<MarkAsReadIcon />}
                            onClick={() => {
                                const { room } = rowMenu;
                                setRowMenu(null);
                                void clearRoomNotification(room, room.client);
                            }}
                        />
                        <IconizedContextMenuOption
                            label={_t("room|context_menu|mark_unread")}
                            icon={<MarkAsUnreadIcon />}
                            onClick={() => {
                                const { room } = rowMenu;
                                setRowMenu(null);
                                void setMarkedUnreadState(room, room.client, true);
                            }}
                        />
                    </IconizedContextMenuOptionList>
                </IconizedContextMenu>
            )}
        </div>
    );
}

export default YapRoomList;
