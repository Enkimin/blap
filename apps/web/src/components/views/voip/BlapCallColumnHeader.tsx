/*
Copyright 2026 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import React, { type JSX } from "react";
import { type Room } from "matrix-js-sdk/src/matrix";

import { useCall, useParticipatingMembers } from "../../../hooks/useCall";

interface Props {
    room: Room;
}

/**
 * Blap: the "IN THE CALL" header shown at the top of the call column in the room
 * view, with a live participant count. Reuses the same MatrixRTC participation data
 * as the room-list voice-member rows, so it reflects who is actually in the call.
 */
export function BlapCallColumnHeader({ room }: Props): JSX.Element | null {
    const call = useCall(room.roomId);
    const members = useParticipatingMembers(call);
    if (members.length === 0) return null;
    return (
        <div className="mx_BlapCallColumnHeader">
            <span className="mx_BlapCallColumnHeader_label">In the call</span>
            <span className="mx_BlapCallColumnHeader_count">{members.length}</span>
        </div>
    );
}
