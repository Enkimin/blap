/*
Copyright 2024 New Vector Ltd.
Copyright 2024 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import React from "react";
import SearchIcon from "@vector-im/compound-design-tokens/assets/web/icons/search";
import CloseIcon from "@vector-im/compound-design-tokens/assets/web/icons/close";
import { IconButton, Link } from "@vector-im/compound-web";

import { _t } from "../../../languageHandler";
import { PosthogScreenTracker } from "../../../PosthogTrackers";
import SearchWarning, { WarningKind } from "../elements/SearchWarning";
import { type BlapSearchFilter, type SearchInfo, SearchScope } from "../../../Searching";
import InlineSpinner from "../elements/InlineSpinner";

interface Props {
    searchInfo?: SearchInfo;
    isRoomEncrypted: boolean;
    onSearchScopeChange(this: void, scope: SearchScope): void;
    onBlapSearchFilterChange(this: void, filter: BlapSearchFilter): void;
    onCancelClick(this: void): void;
}

// Blap: Discord-style result filter tabs.
const BLAP_FILTER_LABELS: Record<BlapSearchFilter, string> = {
    text: "Text",
    images: "Images",
    links: "Links",
};

const RoomSearchAuxPanel: React.FC<Props> = ({
    searchInfo,
    isRoomEncrypted,
    onSearchScopeChange,
    onBlapSearchFilterChange,
    onCancelClick,
}) => {
    const scope = searchInfo?.scope ?? SearchScope.Room;
    const blapFilter = searchInfo?.blapFilter ?? "text";
    // Blap browse mode: empty box + images/links tab = browsing, empty box + text tab = idle.
    const blapIsBrowse = !(searchInfo?.blapUserTerm ?? searchInfo?.term ?? "").trim();

    return (
        <>
            <PosthogScreenTracker screenName="RoomSearch" />
            <div className="mx_RoomSearchAuxPanel">
                <div className="mx_RoomSearchAuxPanel_summary">
                    <SearchIcon width="24px" height="24px" />
                    <div className="mx_RoomSearchAuxPanel_summary_text">
                        {blapIsBrowse ? (
                            blapFilter === "text" ? (
                                "Type to search…"
                            ) : blapFilter === "images" ? (
                                "Browsing images"
                            ) : (
                                "Browsing links"
                            )
                        ) : searchInfo?.count !== undefined ? (
                            _t(
                                "room|search|summary",
                                { count: searchInfo.count },
                                { query: () => <strong>{searchInfo.blapUserTerm ?? searchInfo.term}</strong> },
                            )
                        ) : searchInfo?.error !== undefined ? (
                            searchInfo?.error.message
                        ) : (
                            <InlineSpinner />
                        )}
                        <SearchWarning
                            kind={WarningKind.Search}
                            isRoomEncrypted={isRoomEncrypted}
                            showLogo={false}
                            scope={scope}
                            roomId={searchInfo?.roomId}
                        />
                    </div>
                </div>
                <div className="mx_RoomSearchAuxPanel_tabs" role="tablist">
                    {(Object.keys(BLAP_FILTER_LABELS) as BlapSearchFilter[]).map((filter) => (
                        <button
                            key={filter}
                            role="tab"
                            aria-selected={blapFilter === filter}
                            className={
                                "mx_BlapSearchTab" + (blapFilter === filter ? " mx_BlapSearchTab_active" : "")
                            }
                            onClick={() => onBlapSearchFilterChange(filter)}
                        >
                            {BLAP_FILTER_LABELS[filter]}
                        </button>
                    ))}
                </div>
                <div className="mx_RoomSearchAuxPanel_buttons">
                    <Link
                        onClick={() =>
                            onSearchScopeChange(scope === SearchScope.Room ? SearchScope.All : SearchScope.Room)
                        }
                        kind="primary"
                    >
                        {scope === SearchScope.All
                            ? _t("room|search|this_room_button")
                            : _t("room|search|all_rooms_button")}
                    </Link>
                    <IconButton
                        onClick={onCancelClick}
                        destructive
                        tooltip={_t("action|cancel")}
                        aria-label={_t("action|cancel")}
                    >
                        <CloseIcon width="20px" height="20px" />
                    </IconButton>
                </div>
            </div>
        </>
    );
};

export default RoomSearchAuxPanel;
