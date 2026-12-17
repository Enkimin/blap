/*
Copyright 2026 Blap contributors

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

/*
The right-click menus of the Blap room list: one for a channel or chat row, one for
a section header. The actions reuse what the upstream room menus do (same dispatcher
actions, same notification setting), laid out flat so muting is a single click.
*/
import React, { type JSX } from "react";
import { type Room, RoomEvent } from "matrix-js-sdk/src/matrix";
import {
    ChevronDownIcon,
    ChevronUpIcon,
    DeleteIcon,
    EditIcon,
    FavouriteSolidIcon,
    LeaveIcon,
    LinkIcon,
    MarkAsReadIcon,
    MarkAsUnreadIcon,
    SettingsSolidIcon,
    UserAddIcon,
} from "@vector-im/compound-design-tokens/assets/web/icons";

import { _t } from "../../../../languageHandler";
import defaultDispatcher from "../../../../dispatcher/dispatcher";
import DMRoomMap from "../../../../utils/DMRoomMap";
import { RoomNotifState } from "../../../../RoomNotifs";
import { useNotificationState } from "../../../../hooks/useRoomNotificationState";
import { useEventEmitterState } from "../../../../hooks/useEventEmitter";
import { clearRoomNotification, setMarkedUnreadState } from "../../../../utils/notifications";
import { canInviteTo } from "../../../../utils/room/canInviteTo";
import { tagRoom } from "../../../../utils/room/tagRoom";
import { DefaultTagID } from "../../../../stores/room-list-v3/skip-list/tag";
import IconizedContextMenu, {
    IconizedContextMenuCheckbox,
    IconizedContextMenuOption,
    IconizedContextMenuOptionList,
    IconizedContextMenuRadio,
} from "../../context_menus/IconizedContextMenu";
import { type CustomGroup, type SectionId, isFavourite } from "./YapRoomListModel";

/** Where a right-click menu opens, in window coordinates. */
interface MenuPosition {
    left: number;
    top: number;
}

interface RoomRowMenuProps extends MenuPosition {
    /** The channel or chat that was right-clicked. */
    room: Room;
    /** The user's own groups in this space; the "Move to group" entries show only when there are any. */
    groups: CustomGroup[];
    /** The group the room is in now, if any. */
    currentGroup?: SectionId;
    /** Moves the room into a group, or back to its built-in section when given null. */
    onMoveToGroup: (groupId: SectionId | null) => void;
    /** Called when the menu should close: on a selection, on Escape or on a click outside. */
    onFinished: () => void;
}

/**
 * Right-click menu of a channel or chat row: read state, notification level
 * (mute included), group, invite, link, settings and leave.
 */
export function YapRoomRowMenu({
    room,
    groups,
    currentGroup,
    onMoveToGroup,
    onFinished,
    left,
    top,
}: RoomRowMenuProps): JSX.Element {
    const [notificationState, setNotificationState] = useNotificationState(room);
    const starred = useEventEmitterState(room, RoomEvent.Tags, () => isFavourite(room));
    const isDm = !!DMRoomMap.shared()?.getUserIdForRoomId(room.roomId);

    /** Every entry closes the menu once it has done its work. */
    const select = (action: () => void) => (): void => {
        onFinished();
        action();
    };
    const notifOption = (label: string, state: RoomNotifState): JSX.Element => (
        <IconizedContextMenuRadio
            label={label}
            active={notificationState === state}
            onClick={select(() => setNotificationState(state))}
        />
    );

    return (
        <IconizedContextMenu left={left} top={top} onFinished={onFinished} className="mx_YapRoomRowMenu" compact>
            <IconizedContextMenuOptionList first>
                {/* Always offered, whatever the badge says: this is the manual fix for a room
                    that wrongly shows as unread. Sends a read receipt for the latest event
                    and zeroes the local counters, thread counters included. */}
                <IconizedContextMenuOption
                    label={_t("room|context_menu|mark_read")}
                    icon={<MarkAsReadIcon />}
                    onClick={select(() => void clearRoomNotification(room, room.client))}
                />
                <IconizedContextMenuOption
                    label={_t("room|context_menu|mark_unread")}
                    icon={<MarkAsUnreadIcon />}
                    onClick={select(() => void setMarkedUnreadState(room, room.client, true))}
                />
            </IconizedContextMenuOptionList>

            <IconizedContextMenuOptionList label={_t("room|context_menu|blap_notifications")}>
                {notifOption(_t("room|context_menu|notifications_default"), RoomNotifState.AllMessages)}
                {notifOption(_t("notifications|all_messages"), RoomNotifState.AllMessagesLoud)}
                {notifOption(_t("notifications|mentions_keywords"), RoomNotifState.MentionsOnly)}
                {notifOption(
                    isDm ? _t("room|context_menu|blap_mute_chat") : _t("room|context_menu|blap_mute_channel"),
                    RoomNotifState.Mute,
                )}
            </IconizedContextMenuOptionList>

            {groups.length > 0 && (
                <IconizedContextMenuOptionList label={_t("room|context_menu|blap_move_to_group")}>
                    {groups.map((group) => (
                        <IconizedContextMenuRadio
                            key={group.id}
                            label={group.name}
                            active={group.id === currentGroup}
                            onClick={select(() => onMoveToGroup(group.id))}
                        />
                    ))}
                    {currentGroup !== undefined && (
                        <IconizedContextMenuOption
                            label={_t("room|context_menu|blap_remove_from_group")}
                            onClick={select(() => onMoveToGroup(null))}
                        />
                    )}
                </IconizedContextMenuOptionList>
            )}

            <IconizedContextMenuOptionList>
                {/* Only chats can be starred in this list (the starred view of Direct Messages). */}
                {isDm && (
                    <IconizedContextMenuCheckbox
                        label={starred ? _t("room|context_menu|unfavourite") : _t("room|context_menu|favourite")}
                        icon={<FavouriteSolidIcon />}
                        active={starred}
                        onClick={select(() => tagRoom(room, DefaultTagID.Favourite))}
                    />
                )}
                {!isDm && canInviteTo(room) && (
                    <IconizedContextMenuOption
                        label={_t("action|invite")}
                        icon={<UserAddIcon />}
                        onClick={select(() =>
                            defaultDispatcher.dispatch({ action: "view_invite", roomId: room.roomId }),
                        )}
                    />
                )}
                {!isDm && (
                    <IconizedContextMenuOption
                        label={_t("room|context_menu|copy_link")}
                        icon={<LinkIcon />}
                        onClick={select(() =>
                            defaultDispatcher.dispatch({ action: "copy_room", room_id: room.roomId }),
                        )}
                    />
                )}
                <IconizedContextMenuOption
                    label={_t("common|settings")}
                    icon={<SettingsSolidIcon />}
                    onClick={select(() =>
                        defaultDispatcher.dispatch({ action: "open_room_settings", room_id: room.roomId }),
                    )}
                />
            </IconizedContextMenuOptionList>

            <IconizedContextMenuOptionList red>
                <IconizedContextMenuOption
                    label={_t("action|leave")}
                    icon={<LeaveIcon />}
                    className="mx_IconizedContextMenu_option_red"
                    onClick={select(() => defaultDispatcher.dispatch({ action: "leave_room", room_id: room.roomId }))}
                />
            </IconizedContextMenuOptionList>
        </IconizedContextMenu>
    );
}

interface SectionMenuProps extends MenuPosition {
    /** Whether the section is collapsed now. */
    collapsed: boolean;
    /** Collapses or expands the section. */
    onToggle: () => void;
    /** Marks every room of the section as read; leave out for a section without rooms. */
    onMarkAllRead?: () => void;
    /** Starts renaming the group; only for the user's own groups. */
    onRename?: () => void;
    /** Deletes the group; only for the user's own groups. */
    onDelete?: () => void;
    /** Called when the menu should close: on a selection, on Escape or on a click outside. */
    onFinished: () => void;
}

/** Right-click menu of a section header. */
export function YapSectionMenu({
    collapsed,
    onToggle,
    onMarkAllRead,
    onRename,
    onDelete,
    onFinished,
    left,
    top,
}: SectionMenuProps): JSX.Element {
    const select = (action: () => void) => (): void => {
        onFinished();
        action();
    };
    return (
        <IconizedContextMenu left={left} top={top} onFinished={onFinished} className="mx_YapSectionMenu" compact>
            {(onRename || onDelete) && (
                <IconizedContextMenuOptionList first>
                    {onRename && (
                        <IconizedContextMenuOption
                            label={_t("room|context_menu|blap_rename_group")}
                            icon={<EditIcon />}
                            onClick={select(onRename)}
                        />
                    )}
                    {onDelete && (
                        <IconizedContextMenuOption
                            label={_t("room|context_menu|blap_delete_group")}
                            icon={<DeleteIcon />}
                            className="mx_IconizedContextMenu_option_red"
                            onClick={select(onDelete)}
                        />
                    )}
                </IconizedContextMenuOptionList>
            )}
            <IconizedContextMenuOptionList first={!onRename && !onDelete}>
                <IconizedContextMenuOption
                    label={collapsed ? _t("action|expand") : _t("action|collapse")}
                    icon={collapsed ? <ChevronDownIcon /> : <ChevronUpIcon />}
                    onClick={select(onToggle)}
                />
                {onMarkAllRead && (
                    <IconizedContextMenuOption
                        label={_t("notifications|mark_all_read")}
                        icon={<MarkAsReadIcon />}
                        onClick={select(onMarkAllRead)}
                    />
                )}
            </IconizedContextMenuOptionList>
        </IconizedContextMenu>
    );
}
