# AGY Remote — Antigravity 2.0 Android Tablet App & Termux Bridge

🌐 **English** | [Türkçe](README.tr.md)

A native Android tablet app & zero-dependency Termux background bridge that brings the **Antigravity 2.0 desktop experience** to Android touchscreens, controlling your local **Antigravity CLI (`agy`)** right on your device.

> **Latest Release (`v3.1.0`):**
> **[⬇️ Download AgyRemote.apk](https://github.com/ulanvamos/agy-remote/releases/download/latest/AgyRemote.apk)**

---

## Key Features

### Antigravity 2.0 Touch-First Tablet Interface
- **Refined Desktop Aesthetic:** Layered obsidian dark surfaces, collapsible left sidebar (`New Conversation`, `Automations`, `Plugins & MCP`, instant conversation search, `Unread` / `Idle` grouping), clean responses with collapsible `Thought for Xs ›` traces (no cluttered agent headers), and clickable turn minimap dots along the left edge.
- **Live Model & Reasoning Effort Picker:** Reads `agy models` live from Termux and lets you switch models, reasoning effort (`Auto` / `Low` / `Medium` / `High`), or custom model IDs directly from the composer bar.
- **Mode / Approval Switcher:** Switch between `Auto`, `Accept Edits`, `Plan`, and `YOLO (Skip Permissions)` in one tap.
- **Rich Markdown & Interactive Code Cards:** Tables, blockquotes, checklists, syntax-styled code blocks with 1-tap **Copy** and **Run in Terminal (`>_`)**, native **Android Share**, raw view, and regenerate (`↻`).
- **Image / File Attachments & Autocomplete:**
  - Pick screenshots or files from Android storage via `+` to upload directly into Termux and attach them to your prompt with preview chips.
  - Type `/` for live **slash command autocomplete** or `@` for **workspace file autocomplete**.

### Resizable Right Auxiliary Pane (Split-Pane on Landscape Tablets)
- **Live Terminal (PTY + Offline `xterm.js`):** Persistent Linux `pty` sessions for `agy TUI`, `agy -c`, and `Termux Shell` with 64 KB scrollback replay (survives backgrounding) + tablet soft-key bar (`ESC`, `TAB`, `CTRL+C`, `CTRL+D`, arrows, `ENTER`, `/help`, `/model`, `/clear`, `A-/A+`).
- **Changes (Git Diff Review + Commit & Push):** Automatic `X files changed +N -M [Review]` summary bars after edits, active git branch badge, color-coded unified diff viewer (including untracked files), and built-in **Commit & Push**.
- **Files:** Browse Termux workspace folders, preview files, and attach `@path/to/file` directly into your prompt.
- **Plugins & MCP:** Live view of `agy mcp list`, `agy plugin list`, and `agy agents`.

### Native Android & Background Termux Automation
- **Automatic Silent Background Termux Startup:** On launch and resume, AGY Remote checks the local bridge and silently boots Termux `agy-bridge` in the background via `com.termux.RUN_COMMAND` — no need to manually open Termux.
- **4-Step Interactive Termux Setup Wizard:** Automatically detects missing Termux (opens official GitHub APK release), requests background `RUN_COMMAND` permission, installs/starts `agy-bridge` without manual command copy-pasting, and verifies `agy` CLI availability.
- **Native Android Integrations:** Android voice dictation on the composer mic button, background turn-complete notifications, haptic feedback, native Share Sheet, and **Keep Screen On** toggle for long agent runs.

---

## Quick Start

### 1. Install the APK
1. Download and install **[AgyRemote.apk](https://github.com/ulanvamos/agy-remote/releases/download/latest/AgyRemote.apk)** on your Android tablet (or Windows 11 WSA).
2. Open **AGY Remote** — the built-in **Termux Setup Wizard** automatically checks and guides you through all 4 steps (Termux install → Background permission → Auto-install bridge → `agy` CLI check).

### 2. Manual Termux Install / Update (Optional)
If you prefer installing or updating the bridge manually in Termux:

```bash
mkdir -p ~/agy-remote/termux-bridge && \
curl -fsSL https://raw.githubusercontent.com/ulanvamos/agy-remote/main/termux-bridge/agy_bridge.py -o ~/agy-remote/termux-bridge/agy_bridge.py && \
curl -fsSL https://raw.githubusercontent.com/ulanvamos/agy-remote/main/termux-bridge/install.sh -o ~/agy-remote/termux-bridge/install.sh && \
bash ~/agy-remote/termux-bridge/install.sh && agy-bridge start
```

Bridge CLI commands:
```bash
agy-bridge start      # Start daemon in background (http://127.0.0.1:8787)
agy-bridge status     # Check daemon status
agy-bridge logs       # Tail live logs
agy-bridge restart    # Restart daemon
agy-bridge stop       # Stop daemon
```

### LAN / Tailscale Remote Access (Optional)
```bash
AGY_BRIDGE_HOST=0.0.0.0 AGY_BRIDGE_TOKEN=your-secret-pin agy-bridge restart
```
Then set the Bridge URL (`http://<device-ip>:8787`) and Token in `⚙ Settings`.

---

## Architecture
- **`termux-bridge/agy_bridge.py`**: Zero-pip-dependency pure Python 3 `asyncio` server (HTTP REST + RFC 6455 WebSocket + Linux PTY + Git/FS/Upload endpoints).
- **`android-app/`**: Native Kotlin Android application (`WebViewAssetLoader`, `TermuxBridge`, Android speech recognizer, file chooser, notifications) with offline-bundled `xterm.js`.
- **`.github/workflows/build-apk.yml`**: Automated CI validating Python/Bash syntax, bundling official `@xterm/xterm` + `@xterm/addon-fit`, compiling the Android APK via Gradle, and publishing to GitHub Releases.

---

## Changelog

### `v3.1.0`
- Added interactive 4-step **Termux Setup Wizard** (Termux detection, official GitHub APK download link, runtime `RUN_COMMAND` permission flow, zero-paste auto-installer, and `agy` verification).
- Live status auto-refresh when returning to the app (`onResume`).

### `v3.0.0`
- Added **silent automatic background Termux boot** via `com.termux.permission.RUN_COMMAND` on app launch/resume.
- Added **Android gallery/file attachments** (`POST /api/uploads` + `onShowFileChooser` + composer preview chips).
- Added live **`/` slash command** and **`@file`** composer autocomplete.
- Added **Git Commit & Push** and branch indicator inside the Changes tab.
- Added draggable landscape split-pane resizer, conversation turn minimap dots, scroll-to-bottom button, rich Markdown (tables, blockquotes, checklists), Android Share Sheet, Keep Screen On toggle, custom `<dialog>` rename modal, and smart conversation context continuity.

### `v2.0.0`
- Redesigned UI to match **Antigravity 2.0 Desktop** (clean responses without agent headers, `Thought for Xs`, `Unread`/`Idle` sections).
- Added live **Model & Reasoning Effort Picker** (`agy models`) and **Mode Switcher** (`Auto` / `Accept Edits` / `Plan` / `YOLO`).
- Added right-hand Auxiliary Pane (**Terminal**, **Changes / Git Diff**, **Files**, **Plugins & MCP**) and **Automations**.

### `v1.0.0`
- Initial release: pure Python 3 Termux bridge, RFC 6455 WebSocket, Linux PTY, Kotlin Android app, and GitHub Actions APK pipeline.

---

## Usage Note
This project performs **no** OAuth token extraction, **no** internal API spoofing, and **no** third-party API proxying. It simply provides a local touch UI wrapper (`127.0.0.1`) around the official `agy` CLI installed on your own device for personal local use.
