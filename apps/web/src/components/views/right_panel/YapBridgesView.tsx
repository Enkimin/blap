/*
Yap reskin — Bridges right-panel card.

Shows STATIC bridge topology (protocol / network / channel / bot) read from
`m.bridge` / `uk.half-shot.bridge` room state, reusing Element's own BridgeTile.

Live connection / login status ("connected", "session expired", "reconnect") is
NOT exposed to Matrix clients — it lives in the bridge bot's management room, not
in client-readable state — so it is intentionally omitted (see scoping doc).
*/
import React, { type FC, type MouseEvent } from "react";
import { type Room } from "matrix-js-sdk/src/matrix";

import BaseCard from "./BaseCard";
import BridgeTile from "../settings/BridgeTile";
import BridgeSettingsTab from "../settings/tabs/room/BridgeSettingsTab";

interface Props {
    room: Room;
    onClose?: (ev: MouseEvent<HTMLButtonElement>) => void;
}

export const YapBridgesView: FC<Props> = ({ room, onClose }) => {
    const events = BridgeSettingsTab.getBridgeStateEvents(room.client, room.roomId);

    return (
        <BaseCard header="Bridges" className="mx_YapBridgesView" onClose={onClose}>
            <div className="mx_YapBridgesView_list">
                {events.length === 0 ? (
                    <p className="mx_YapBridgesView_empty">No bridges in this room.</p>
                ) : (
                    events.map((ev) => <BridgeTile key={ev.getId()} room={room} ev={ev} />)
                )}
            </div>
        </BaseCard>
    );
};

export default YapBridgesView;
