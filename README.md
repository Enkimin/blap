# Blap

A cozy, Discord-style social client for **[Matrix](https://matrix.org)**.

Blap is a visual fork of [Element Web / Desktop](https://github.com/element-hq/element-web).
The Matrix protocol and end-to-end encryption are untouched upstream code, and calls run on a
lightly modified fork of Element Call. The UI on top is rebuilt for people who grew up on
Discord and want their chats, servers, and voice channels to feel that way, on infrastructure
they control.

It works with any Matrix homeserver. No homeserver is hardcoded.

**[Download for desktop](https://github.com/Enkimin/blap/releases)** ·
**[Blap for Android](https://github.com/Enkimin/blap-android)**

## What's different from Element

- **Discord-style layout**: a server rail on the left showing your top-level spaces, and a
  channel list split into collapsible **Text Channels** and **Voice Channels**. Direct
  messages live on Home.
- **Arrange it your way**: drag channels to reorder them per server, create your own sections,
  drag channels into them, rename or delete them inline, and drag section headers to reorder
  the whole list.
- **Voice channels**: Matrix video rooms presented Discord-style. You see who is in a call from
  the channel list before you join, and you join with your camera off by default. The call
  sits in a column beside the chat, and a "Voice Connected" card keeps mic, camera and hang-up
  within reach while you browse other rooms.
- **Screen-share-first calls**: when someone shares their screen, the share takes the main
  view and cameras move to a strip.
- **A channel list that stays put**: joining a call no longer hides it. The button at the top of the
  list collapses it when you want the room, and the bar left at the edge brings it back.
- **Threads in the channel list**: threads with unread messages nest under their channel, and
  a thread can be opened as a full page in the main pane instead of the sidebar. Messages in a
  thread look the same as in the channel.
- **Themes**: 12 built-in skins, six dark and six light, two of them monospace.
- **Clearer settings**: tabs grouped into You / App / Advanced, with plain labels and a
  one-line explanation on most options.
- **Spoilers**: type Discord's `||spoiler||` and it is sent as a standard Matrix spoiler.
  Image and video uploads have a spoiler toggle that blurs them in Blap on desktop and Android.
- **Bridge-aware DMs**: chats bridged from Telegram, Discord, WhatsApp, Signal, Instagram and
  Messenger (through mautrix and friends) get a network badge in the DM list.
- **Search with filters**: **Text / Images / Links** tabs on room search. Search also covers
  encrypted rooms, through an index kept on your computer.
- **Starred DMs**: star the conversations you care about and switch the DM list to starred
  only.
- **Pending invites pinned**: invites sit at the top of the list so they can't be missed,
  whatever server you're looking at.
- **A right-click menu that does things**: right-click a channel to mute it or change its
  notifications, mark it read or unread, move it to one of your sections, invite someone, copy
  its link, open its settings or leave. Muted channels are dimmed in the list.
- **Captions you can change**: add a caption when you upload a file, and edit, add or remove
  the caption on something you already sent.
- **Fewer stuck "Unable to decrypt" messages**: when a message's key is missing, Blap keeps
  checking your key backup for it instead of asking once, and it tells you if key backup stops
  uploading.
- **Small things**: see what's new in the update prompt, and browse a server's rooms with a
  count of ones added since you last looked.
- **No telemetry**: PostHog and Sentry are never started, whatever the configuration says.

## What to expect

Blap is a small independent project. Before you install it, it helps to know:

- **Platforms**: Windows (x64) and Linux (x86_64). There is no macOS build and no hosted web
  version.
- **Your layout stays on the device.** Channel order, custom sections, collapsed sections and
  the starred-only view are saved locally. They don't sync to your other devices or to Android.
- **Direct messages only appear on Home**, not inside a server.
- **Making a new voice channel needs a beta.** Turn on video rooms under Settings → Labs
  first. Joining existing voice channels works without it.
- **Screen shares carry no system audio**, on any platform. See below for a Linux workaround.
- **Some Element features are gone**: picture-in-picture for calls, the room list's filter
  chips and message previews, Element's own theme options (replaced by skins), and the
  identity server settings.
- **Blap's own text is English only**, even if the rest of the app is set to another language.
- **The Windows installer is unsigned**, so SmartScreen warns you the first time you run it.

## Download

### Desktop

Get the latest build for your platform from the
**[Releases page](https://github.com/Enkimin/blap/releases)**:

| Platform                | File                        |
| ----------------------- | --------------------------- |
| Windows                 | `Blap-Setup-X.Y.Z.exe`      |
| Flatpak (Bazzite, etc.) | `Blap-X.Y.Z-x86_64.flatpak` |
| Debian / Ubuntu         | `blap_X.Y.Z_amd64.deb`      |
| Arch                    | `blap-X.Y.Z.pacman`         |
| Portable                | `blap-X.Y.Z.tar.gz`         |

#### Debian, Ubuntu, Mint: install with apt

Blap has its own apt repository, so `apt upgrade` keeps it up to date with the rest of your system:

```
sudo curl -fsSLo /usr/share/keyrings/blap-archive-keyring.gpg https://github.com/Enkimin/blap/releases/download/apt/blap-archive-keyring.gpg
echo "deb [signed-by=/usr/share/keyrings/blap-archive-keyring.gpg] https://github.com/Enkimin/blap/releases/download apt/" | sudo tee /etc/apt/sources.list.d/blap.list
sudo apt update && sudo apt install blap
```

Installing the `.deb` by hand (version 1.2.4 or newer) adds the same repository for you. To opt
out, set `Enabled: no` in `/etc/apt/sources.list.d/blap.sources`.

#### Arch: install with pacman

Blap has its own pacman repository, so `pacman -Syu` keeps it up to date. Trust Blap's signing
key, add the repository, install:

```
curl -fsSLO https://github.com/Enkimin/blap/releases/download/pacman/blap-archive-keyring.asc
sudo pacman-key --add blap-archive-keyring.asc
sudo pacman-key --lsign-key BA2C25D116627C6542CE81551FE7D3200D56A827
printf '\n[blap]\nServer = https://github.com/Enkimin/blap/releases/download/pacman\n' | sudo tee -a /etc/pacman.conf
sudo pacman -Sy blap
```

#### Flatpak (Bazzite, Fedora, anything else)

Blap has its own Flatpak repository, so `flatpak update` keeps it up to date:

```
flatpak install --user https://blap.utn.lol/flatpak/blap.flatpakref
```

If you installed Blap from a `.flatpak` file before, move that install onto the repository (your
data is kept):

```
flatpak remote-add --user --if-not-exists blap https://blap.utn.lol/flatpak/blap.flatpakrepo
flatpak install --user --reinstall blap lol.utn.blap
```

#### Arch package file

The standalone `.pacman` file of 1.2.3 and older does not install on current Arch (it asks for a
package Arch has removed). Use the repository, or the file from 1.2.4 on.

### Android

The phone app lives in its own repo, **[blap-android](https://github.com/Enkimin/blap-android)**.
Add it to [Obtainium](https://obtainium.imranr.dev) to install it and get updates automatically:

<a href="https://apps.obtainium.imranr.dev/redirect?r=obtainium://app/%7B%22id%22%3A%22lol.utn.blap%22%2C%22url%22%3A%22https%3A%2F%2Fgithub.com%2FEnkimin%2Fblap-android%22%2C%22author%22%3A%22Enkimin%22%2C%22name%22%3A%22Blap%22%7D"><img src="docs/img/badge_obtainium.png" alt="Get it on Obtainium" height="64"></a>

Or download the APK directly from the
[blap-android releases](https://github.com/Enkimin/blap-android/releases).

## Updating

Blap checks GitHub for new releases about once an hour.

- **Windows** updates itself in place. A "New update" prompt appears when a new version is out.
- **Debian, Ubuntu, Mint** update through `apt upgrade`, **Arch** through `pacman -Syu` and
  **Flatpak** through `flatpak update`, once Blap's repository is set up (see [Download](#download)).
  A Flatpak install from the repository can also update from the "New update" prompt: click
  **Update** and Blap installs it and restarts.
- **Other Linux installs** can't self-update, because the install is owned by the package manager
  or the flatpak sandbox. Blap notifies you instead, and you update with one command. See
  **[HOW-TO-UPDATE.md](./HOW-TO-UPDATE.md)**.

### Help test Blap

Want changes as they land, and to help catch bugs before a release? Switch Blap to the dev
channel: **Settings → Help & About → Updates to follow → Dev**. You then get the test builds made
between releases (versions like `1.2.5-dev.2`) through the same update prompt. You can switch back
to Stable at any time, and Blap moves you to the next full release when it comes out.

- Dev builds can have rough edges. If something breaks, please
  [open an issue](https://github.com/Enkimin/blap/issues) and say which build you are on.
- On Linux the prompt opens the build's download page; the apt and pacman repositories only carry
  full releases.
- The Android app has the same switch: **Settings → Get dev builds**.

## Screen sharing audio

Screen shares are video only: Blap doesn't capture system audio on any platform.

On Linux with PipeWire (Debian, Bazzite, etc.) there is a workaround. In the call, open the
**mic device dropdown** (the ⌄ next to the mic button) and pick **"Monitor of \<your output
device\>"** as your input. Your system audio then rides in on the mic channel. This replaces
your microphone, so you share audio _or_ talk; use `qpwgraph` or `pavucontrol` to combine both
if you need to.

## How Blap is built

Blap's code is written with [Claude](https://claude.com/claude-code), Anthropic's AI coding
assistant, directed by a human maintainer who decides what gets built and how it should work.

- **Tested by a human.** Every release is used and checked by the maintainer on real devices
  before it ships.
- **Quality-checked by Claude.** Claude also reviews changes, runs builds, and drives scripted
  UI checks against a local test server.
- **Automated tests.** The web and desktop unit tests inherited from Element have been revised
  to match Blap's behaviour, and Blap's own features (the updater, spoilers, upload captions,
  the search tabs, the room list) have tests of their own. Run them with `pnpm test:unit`.
  The call UI and the Android app are tested the same way in their own repos.

If something is broken, please [open an issue](https://github.com/Enkimin/blap/issues).

## Building

Requires Node ≥ 22.18 and pnpm. Two things are not in this repo and are needed for a build that
matches the releases:

- **The call UI.** Check out [blap-element-call](https://github.com/Enkimin/blap-element-call)
  next to this repo as `element-call` and build it, so `../element-call/dist` exists. Without
  it the stock Element Call is bundled instead, and the camera-off default and the
  screen-share layout don't apply.
- **A config file.** Create `apps/web/config.json` (see `apps/web/config.sample.json`) with at
  least `"brand": "Blap"` and `"element_call": { "use_exclusively": true }`.

Then, from the repo root:

```bash
pnpm install
# web bundle
cd apps/web && pnpm run build
# desktop (Blap variant): Linux deb/flatpak/tar.gz/pacman + Windows installer
cd ../desktop
pnpm exec asar p ../web/webapp webapp.asar
VARIANT_PATH=blap/build.json pnpm run build -- --linux --win
```

## Source and mirrors

Downloads and issues live on GitHub: [Enkimin/blap](https://github.com/Enkimin/blap) (desktop)
and [Enkimin/blap-android](https://github.com/Enkimin/blap-android) (Android). The project's
home page is [blap.utn.lol](https://blap.utn.lol).

Related repos:

- **[blap-android](https://github.com/Enkimin/blap-android)**: the Android app (fork of Element X)
- **[blap-element-call](https://github.com/Enkimin/blap-element-call)**: the in-call UI (fork of Element Call)

## License and credits

Blap is a fork of **element-web** (© New Vector Ltd and contributors) and keeps its
**AGPL-3.0-only / GPL-3.0-only** licensing. This is an independent fork, not affiliated with or
endorsed by Element.
