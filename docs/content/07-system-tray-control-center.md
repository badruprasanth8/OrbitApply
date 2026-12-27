# System Tray Control Center

resume-scan's desktop app lives in your **system tray** (Windows), **menu bar** (macOS), or **top panel** (Linux) — a one-click control center for every service, so you never need to touch a terminal to run, restart, or inspect anything.

## The status dot

The tray icon is a live status light, regenerated programmatically the moment any service changes state:

- **Green** — the core engine *and* the local AI model server are both healthy.
- **Amber** — the core engine (`:4177`) is running, but the optional local AI model (`:8000`) is stopped or unreachable. Everything works; AI features fall back to Cloud API mode if keys are configured.
- **Red** — the core engine is stopped or erroring. The dashboard and extension bridge are offline until it restarts.

**Left-click** the icon to open the Control Center popover. **Right-click** for the native menu: *Open resume-scan Dashboard*, *Control Center*, *Design Studio*, *Start / Restart / Stop All Services*, *Launch at Login*, and *Quit resume-scan*.

## Closing the window does not quit resume-scan

Clicking the main window's **X** hides the window into the tray — the backend keeps running so the **browser extension side panel stays paired** while you browse job boards. Only **Quit resume-scan** (tray menu) shuts services down cleanly: model server first, then the core engine, with a hard four-second ceiling so a wedged child can never hang the quit path.

## The Control Center popover

A frameless 380×480 panel anchored beside the tray (bottom-right on Windows/Linux, top-right on macOS), styled in resume-scan's light workspace aesthetic. It re-probes every service every **3 seconds** and disappears when you click away.

### Service rows

1. **Core Engine & Database (`:4177`)** — live status (`Running` / `Starting` / `Stopped` / `Error`), uptime, SQLite WAL health, plus **Restart** and **View Logs**.
2. **Workspace UI** — the dashboard surface, with **Open Dashboard** and **Design Studio** quick-launch buttons.
3. **Local AI Model Server (`:8000`)** — **Start**, **Stop**, and **Restart**. The panel auto-detects your runtime with zero terminal involvement:
   - **Docker Desktop** installed and running → `docker compose --profile full up -d model-server` (Ollama container serving quantized `qwen2.5:1.5b`).
   - **Ollama** installed locally → spawns `ollama serve` bound to `:8000` directly.
   - **Neither** → an honest inline setup guide explains the one-click options and notes that Cloud API mode keeps every AI feature working in the meantime.
4. **Browser Extension Bridge** — `Paired (N active tabs)` when your browser extension is connected, or `Not Paired` with a **Copy Pairing Code** button that drops the current single-use code straight onto your clipboard.

### Master controls

**▶ Start All**, **↻ Restart All**, **■ Stop All**, **Data Folder** (opens the `userData` directory in your OS file manager), and a **Start resume-scan when I log in** toggle backed by the OS-native login-item registry (`app.setLoginItemSettings`) — the same preference also appears in the tray menu as a checkbox.

### Live log drawer

**View Logs** on the core engine or model server expands an inline terminal drawer streaming the last 100 stdout/stderr lines — crash traces, port bindings, model pulls — without opening a terminal. For Docker-managed model servers the drawer reads `docker compose logs` directly.

## Platform notes

- **Windows** — tray icon in the notification area; the popover anchors bottom-right above the taskbar. Login-item uses the registry Run key.
- **macOS** — menu-bar icon (template-rendered for light/dark menu bars); popover anchors top-right below the menu bar. Login-item uses the macOS login items list.
- **Linux** — app-indicator/top-panel icon where the desktop environment supports one (GNOME with AppIndicator extension, KDE natively). Login-item uses the XDG autostart entry.
