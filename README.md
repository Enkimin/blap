# Blap

A cozy, Discord-style social client for **[Matrix](https://matrix.org)**.

Blap is a visual fork of [Element Web / Desktop](https://github.com/element-hq/element-web):
the Matrix protocol, end-to-end encryption, and calling stack are untouched upstream code —
the UI on top is rebuilt for people who grew up on Discord and want their chats, servers, and
voice channels to feel that way, on infrastructure they control.

It works with any Matrix homeserver. Nothing is hardcoded to any particular server.

**Looking for the phone app?** → [Blap Android](https://git.utn.lol/enki/blap-android)

## What's different from Element

- **Discord-style layout** — server (space) rail on the left with root spaces only, channel
  list with collapsible **Text / Voice / Direct Messages** sections, manual drag-and-drop
  channel ordering per server.
- **Your own sections** — create custom groups alongside Text / Voice / DMs, drag channels
  into them, rename or delete them inline, and drag section headers to reorder the whole
  list, per server or on Home.
- **Voice channels** — video rooms presented Discord-style: see who's in a call from the
  channel list before you join, join camera-off by default, screen-share-first call layout
  (the share is the show — cameras ride in a strip).
- **Threads, front and center** — threads open in the main pane (not a sidebar), and active
  threads nest under their channel in the room list.
- **Spoilers & media spoilers** — Discord's `||spoiler||` syntax works in both directions,
  plus a spoiler toggle for image/video uploads (`SPOILER_` filename convention, interops
  with the Android app).
- **Bridge-aware DMs** — Telegram / Discord / WhatsApp / Signal DMs bridged via mautrix and
  friends get network badges in the DM list.
- **Search that finds things** — full-text search including encrypted rooms (local index),
  with Discord-style **Text / Images / Links** filter tabs.
- **Starred DMs** — a per-server "starred view" for the DM section: star the conversations
  you care about, toggle the rest away.
- **Pending invites pinned** — chat requests pin to the top of the DM section so they can't
  be missed, whatever space you're looking at.
- **No telemetry** — PostHog and Sentry are compiled out, not just disabled.
- **Self-hosted updates** — releases and the auto-update feed live on this Gitea, no
  third-party services involved.

## Download

Latest build for your platform on the **[Releases page](https://git.utn.lol/enki/blap/releases)**:

| Platform | File |
|---|---|
| Windows | `Blap Setup X.Y.Z.exe` |
| Flatpak (Bazzite, etc.) | `Blap-X.Y.Z-x86_64.flatpak` |
| Debian / Ubuntu | `blap_X.Y.Z_amd64.deb` |
| Arch | `blap-X.Y.Z.pacman` |
| Portable | `blap-X.Y.Z.tar.gz` |

## Updating

- **Windows** updates itself in place (a "New update" prompt appears when a new version is out).
- **Linux** can't self-update (owned by the package manager / flatpak sandbox), so Blap **notifies**
  you and you update with one command — see **[HOW-TO-UPDATE.md](./HOW-TO-UPDATE.md)**.

Pre-release (`-devtest`) builds update to the matching full release like any other version.

## Screen sharing audio

- **Windows / macOS** — system audio is shared with your screen automatically.
- **Linux** — Electron can't capture system audio for screen shares (a longstanding
  Electron/Chromium limitation, not specific to Blap). Workaround on PipeWire (Debian, Bazzite,
  etc.): in the call, open the **mic device dropdown** (the ⌄ next to the mic button) and pick
  **"Monitor of \<your output device\>"** as your input — your system audio then rides in on the
  mic channel. Note this replaces your microphone, so you share audio *or* talk (use `qpwgraph` /
  `pavucontrol` to combine both if you need it).

## Building

Requires Node ≥ 22, pnpm, and (for encrypted-message search) a Rust toolchain. From the repo root:

```bash
pnpm install
# web bundle
cd apps/web && pnpm run build
# desktop (Blap variant) — Linux deb/flatpak/tar.gz + Windows exe
cd ../desktop
pnpm exec asar p ../web/webapp webapp.asar
VARIANT_PATH=blap/build.json pnpm run build -- --linux --win
```

The native search index (Seshat) builds automatically as part of the desktop build
(`SQLCIPHER_BUNDLED=1 pnpm run build:native` to run it by hand).

Publishing a release (uploads the built artifacts to the git.utn.lol release —
push the version tag first, `git push origin vX.Y.Z`):

```bash
FORGE_TOKEN=xxxx node apps/desktop/scripts/release-forge.mjs
```

## Related repos

- **[blap-android](https://git.utn.lol/enki/blap-android)** — the Android app (fork of Element X)
- **[blap-element-call](https://git.utn.lol/enki/blap-element-call)** — the in-call UI (fork of Element Call)

## License & credits

Blap is a fork of **element-web** (© New Vector Ltd and contributors) and keeps its
**AGPL-3.0-only / GPL-3.0-only** licensing. This is an independent fork, not affiliated with or
endorsed by Element.
