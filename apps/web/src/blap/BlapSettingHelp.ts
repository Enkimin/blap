/*
Copyright 2026 Blap contributors

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * Blap's plain-language wording for settings: a clearer label where upstream's
 * is jargon, and one line saying what the setting does and why you might want it.
 *
 * Kept here, keyed by setting name, rather than edited into Settings.tsx, so
 * upstream merges do not conflict with it. SettingsStore falls back to these
 * when it looks up a setting's name or description.
 *
 * English only for now, like the rest of Blap's own text.
 */
interface BlapSettingText {
    /** Replaces upstream's label. Leave out to keep upstream's. */
    label?: string;
    /** One line shown under the label. Used only when upstream gives the setting no description. */
    why?: string;
}

export const BLAP_SETTING_TEXT: Record<string, BlapSettingText> = {
    // ---- Messages ----
    "alwaysShowTimestamps": {
        label: "Always show the time",
        why: "Normally the time appears when you hover a message. Turn this on to see it on every message.",
    },
    "showTwelveHourTimestamps": {
        label: "Use a 12-hour clock",
        why: "Shows times as 2:30 pm instead of 14:30.",
    },
    "userTimezonePublish": {
        label: "Show my timezone on my profile",
        why: "Lets others see your local time, so they know when you are likely to be around.",
    },
    "showReadReceipts": {
        label: "Show who has read a message",
        why: "Small avatars under a message for everyone who has seen it.",
    },
    "showTypingNotifications": {
        label: "Show when others are typing",
        why: "The “someone is typing…” line above the message box.",
    },
    "showRedactions": {
        label: "Show a placeholder for deleted messages",
        why: "Leaves a “message deleted” line where a message was removed. Turn it off to hide them completely.",
    },
    "showJoinLeaves": {
        label: "Show joins and leaves",
        why: "A line in the chat when someone joins or leaves. Turn it off in busy rooms to cut the noise. Invites, kicks and bans always show.",
    },
    "showDisplaynameChanges": {
        label: "Show name changes",
        why: "A line in the chat when someone changes their display name.",
    },
    "showAvatarChanges": {
        label: "Show profile picture changes",
        why: "A line in the chat when someone changes their profile picture.",
    },
    "showChatEffects": {
        label: "Play chat effects",
        why: "Full-screen animations such as confetti when someone sends one. Turn it off if they distract you.",
    },
    "Pill.shouldShowPillAvatar": {
        label: "Show avatars in mentions",
        why: "Puts a small picture next to the name when a person or room is mentioned.",
    },
    "TextualBody.enableBigEmoji": {
        label: "Enlarge emoji-only messages",
        why: "A message that is nothing but emoji is shown bigger.",
    },
    "scrollToBottomOnMessageSent": {
        label: "Jump to the newest message when I send",
        why: "If you have scrolled up, sending a message takes you back to the bottom.",
    },
    "useOnlyCurrentProfiles": {
        label: "Always show people’s current name and picture",
        why: "Old messages normally keep the name and picture the sender had at the time. Turn this on to use their current ones everywhere.",
    },
    "autoplayGifs": {
        label: "Play GIFs automatically",
        why: "When off, a GIF plays only while you hover it. Saves data and is calmer in busy rooms.",
    },
    "autoplayVideo": {
        label: "Play videos automatically",
        why: "When off, videos wait for you to press play.",
    },

    // ---- Code blocks ----
    "enableSyntaxHighlightLanguageDetection": {
        label: "Guess the language of code blocks",
        why: "Colours code even when the sender did not say which language it is. The guess can be wrong.",
    },
    "expandCodeByDefault": {
        label: "Show long code blocks in full",
        why: "When off, long code blocks are cut short with a button to expand them.",
    },
    "showCodeLineNumbers": {
        label: "Number the lines in code blocks",
        why: "Handy when you need to point someone at a specific line.",
    },

    // ---- Link previews ----
    "urlPreviewsEnabled": {
        label: "Show link previews",
        why: "A title, description and picture under links. Your server fetches the page to build the preview.",
    },
    "urlPreviewsEnabled_e2ee": {
        label: "Show link previews in encrypted rooms",
        why: "To build a preview your server has to be told the link, even though the message itself is encrypted. Turn this off to keep links private from your server.",
    },
    "urlPreviewsEnabled_e2ee_bundled_only": {
        why: "Only shows previews the sender attached to the message, so your server is never told the link.",
    },

    // ---- Writing ----
    "MessageComposerInput.ctrlEnterToSend": {
        why: "Enter then starts a new line instead of sending. Handy if you write long messages.",
    },
    "MessageComposerInput.autoReplaceEmoji": {
        label: "Turn text smileys into emoji",
        why: "Typing :) or :D replaces it with the matching emoji.",
    },
    "MessageComposerInput.suggestEmoji": {
        label: "Suggest emoji while typing",
        why: "Start typing :smile and pick from a list.",
    },
    "MessageComposerInput.surroundWith": {
        label: "Wrap selected text with brackets and quotes",
        why: 'Select some text and type ( or " or * to put it on both sides instead of replacing the text.',
    },
    "MessageComposerInput.showStickersButton": {
        label: "Show the stickers button",
        why: "Adds a stickers button to the message box. Sticker packs come from the integration manager.",
    },
    "MessageComposerInput.insertTrailingColon": {
        label: "Add a colon after a mention at the start",
        why: "Starting a message by mentioning someone writes “Alice:” instead of “Alice”.",
    },
    "MessageComposerInput.useMarkdown": {
        label: "Markdown formatting",
    },
    "ctrlFForSearch": {
        why: "Opens message search for the chat you are in.",
    },

    // ---- Presence ----
    "sendReadReceipts": {
        why: "Lets others see that you have read their messages. Turn it off to read without showing it.",
    },
    "sendTypingNotifications": {
        label: "Show others when I am typing",
        why: "Turn it off to type without anyone seeing the “typing…” line.",
    },

    // ---- Rooms and invites ----
    "SpotlightSearch.showNsfwPublicRooms": {
        label: "Show adult rooms when browsing public rooms",
        why: "Rooms their server has marked as adult content are hidden from the room directory unless this is on.",
    },
    "promptBeforeInviteUnknownUsers": {
        label: "Warn before inviting an address that may not exist",
        why: "Asks you to confirm when an invite goes to a username Blap could not find, in case of a typo.",
    },

    // ---- Notifications ----
    "deviceNotificationsEnabled": {
        label: "Notifications on this device",
        why: "The main switch for this device. Your other devices keep their own setting.",
    },
    "notificationsEnabled": {
        label: "Show desktop notifications",
        why: "A pop-up from your operating system when a message arrives and Blap is not in front.",
    },
    "notificationBodyEnabled": {
        label: "Show the message text in notifications",
        why: "When off, the pop-up says who wrote but not what. Useful if others can see your screen.",
    },
    "audioNotificationsEnabled": {
        label: "Play a sound for notifications",
        why: "Turn it off for silent notifications on this device.",
    },
    "Notifications.showbold": {
        label: "Mark rooms with any new activity",
        why: "Shows a dot or count on a room for every new message, not only the ones you are notified about.",
    },
    "Notifications.activityIsUnread": {
        label: "Count all new activity as unread",
        why: "Rooms with new messages are treated as unread even if those messages would not notify you.",
    },

    // ---- Calls ----
    "blapJoinCameraOff": {
        why: "You join calls with your camera off and turn it on yourself when you are ready.",
    },

    // ---- Themes tab, advanced ----
    "useBundledEmojiFont": {
        label: "Use Blap’s emoji",
        why: "Draws emoji with the set that ships with Blap, so they look the same on every computer. Turn it off to use your system’s emoji.",
    },

    // ---- Desktop app ----
    "Electron.showTrayIcon": {
        label: "Keep running in the tray when closed",
        why: "Closing the window hides Blap in the system tray, so you still get notifications.",
    },
    "Electron.warnBeforeExit": {
        label: "Ask before quitting",
        why: "Stops an accidental Ctrl + Q from closing Blap.",
    },
    "Electron.alwaysShowMenuBar": {
        label: "Always show the menu bar",
        why: "When off, the File / Edit / View menu appears only while you hold Alt.",
    },
    "Electron.enableHardwareAcceleration": {
        label: "Use hardware acceleration",
        why: "Uses your graphics card for smoother drawing. Turn it off if you see flickering or a black window. Needs a restart.",
    },
    "Electron.enableContentProtection": {
        label: "Hide Blap from screen capture",
        why: "Screenshots and screen recordings show a blank window instead of your chats, including when you share your screen in a call.",
    },
};
