/*
Yap reskin — call-presence facepile.

Read-only avatar stack of who is currently in a room's call. Fed by
useParticipatingMembers(), which derives from MatrixRTC session membership
(org.matrix.msc3401.call.member room state) and updates live via
CallEvent.Participants. No Element Call widget internals are touched — this is
pure re-presentation of existing store state.

Note: live "who is speaking" / audio levels are NOT available outside the call
widget, so this shows membership only (by design).
*/
import React, { type FC } from "react";
import { AvatarStack } from "@vector-im/compound-web";

import { type Call } from "../../../models/Call";
import { useParticipatingMembers } from "../../../hooks/useCall";
import MemberAvatar from "../avatars/MemberAvatar";

interface Props {
    call: Call;
}

const MAX_SHOWN = 5;

export const YapCallFacepile: FC<Props> = ({ call }) => {
    const members = useParticipatingMembers(call);
    if (members.length === 0) return null;

    const shown = members.slice(0, MAX_SHOWN);
    const extra = members.length - shown.length;

    return (
        <div className="mx_YapCallFacepile" aria-label={`${members.length} in call`}>
            <AvatarStack>
                {shown.map((m) => (
                    <MemberAvatar key={m.userId} member={m} size="22px" hideTitle />
                ))}
            </AvatarStack>
            {extra > 0 && <span className="mx_YapCallFacepile_more">+{extra}</span>}
        </div>
    );
};

export default YapCallFacepile;
