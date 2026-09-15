/*
Yap reskin — bottom user panel + voice-connected strip.
Shows the logged-in user (avatar/name) with a settings button, and — when you're
connected to a call — a "Voice Connected" strip that deep-links back to the call
room, with a hang-up button that disconnects without navigating. (Live ping /
external mute controls aren't available outside the call widget.)
*/
import React, { useEffect, useState, type JSX } from "react";

import { MatrixClientPeg } from "../../../../MatrixClientPeg";
import { OwnProfileStore } from "../../../../stores/OwnProfileStore";
import { CallStore, CallStoreEvent } from "../../../../stores/CallStore";
import { type Call } from "../../../../models/Call";
import { UPDATE_EVENT } from "../../../../stores/AsyncStore";
import defaultDispatcher from "../../../../dispatcher/dispatcher";
import { Action } from "../../../../dispatcher/actions";
import BaseAvatar from "../../avatars/BaseAvatar";
import SettingsIcon from "@vector-im/compound-design-tokens/assets/web/icons/settings";
import AudioIcon from "@vector-im/compound-design-tokens/assets/web/icons/audio";
import EndCallIcon from "@vector-im/compound-design-tokens/assets/web/icons/end-call";
import { ThreadsActivityCentre } from "../../spaces/threads-activity-centre";

export function YapUserPanel(): JSX.Element {
    const cli = MatrixClientPeg.get();
    const [, setTick] = useState(0);
    const [connected, setConnected] = useState<Call[]>(() => Array.from(CallStore.instance.connectedCalls));

    useEffect(() => {
        const onProfile = (): void => setTick((t) => t + 1);
        OwnProfileStore.instance.on(UPDATE_EVENT, onProfile);
        const onCalls = (calls: Set<Call>): void => setConnected(Array.from(calls));
        CallStore.instance.on(CallStoreEvent.ConnectedCalls, onCalls);
        return () => {
            OwnProfileStore.instance.off(UPDATE_EVENT, onProfile);
            CallStore.instance.off(CallStoreEvent.ConnectedCalls, onCalls);
        };
    }, []);

    const userId = cli?.getSafeUserId();
    const name = OwnProfileStore.instance.displayName ?? userId ?? "";
    const avatarUrl = OwnProfileStore.instance.getHttpAvatarUrl(34);

    const call = connected[0];
    const callRoomName = call ? (cli?.getRoom(call.roomId)?.name ?? "call") : undefined;
    const [disconnecting, setDisconnecting] = useState(false);

    const onDisconnect = (e: React.MouseEvent): void => {
        // Don't let the click fall through to the card's "go to the call room" link.
        e.stopPropagation();
        if (!call || disconnecting) return;
        setDisconnecting(true);
        // CallStore drops the call from connectedCalls on disconnect, which unmounts
        // the strip; the finally only matters if the disconnect fails.
        call.disconnect()
            .catch(() => {})
            .finally(() => setDisconnecting(false));
    };

    return (
        <div className="mx_YapUserPanel">
            {call && (
                <div
                    className="mx_YapVoiceConnected"
                    role="button"
                    tabIndex={0}
                    onClick={() => defaultDispatcher.dispatch({ action: Action.ViewRoom, room_id: call.roomId })}
                >
                    <AudioIcon className="mx_YapVoiceConnected_icon" width="16" height="16" />
                    <div className="mx_YapVoiceConnected_text">
                        <span className="mx_YapVoiceConnected_label">Voice Connected</span>
                        <span className="mx_YapVoiceConnected_room">{callRoomName}</span>
                    </div>
                    <button
                        className="mx_YapVoiceConnected_disconnect"
                        title="Disconnect"
                        aria-label="Disconnect from voice"
                        disabled={disconnecting}
                        onClick={onDisconnect}
                    >
                        <EndCallIcon width="20" height="20" />
                    </button>
                </div>
            )}
            <div className="mx_YapUserPanel_row">
                <BaseAvatar name={name} idName={userId} url={avatarUrl} size="34px" />
                <div className="mx_YapUserPanel_info">
                    <span className="mx_YapUserPanel_name">{name}</span>
                    {userId && <span className="mx_YapUserPanel_id">{userId}</span>}
                </div>
                <div className="mx_YapUserPanel_threads">
                    <ThreadsActivityCentre displayButtonLabel={false} />
                </div>
                <button
                    className="mx_YapUserPanel_btn"
                    title="Settings"
                    onClick={() => defaultDispatcher.dispatch({ action: Action.ViewUserSettings })}
                >
                    <SettingsIcon width="20" height="20" />
                </button>
            </div>
        </div>
    );
}

export default YapUserPanel;
