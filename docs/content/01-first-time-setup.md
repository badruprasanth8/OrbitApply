# First-Time Setup

Everything here runs on your machine. This guide takes you from download to a fully working workspace in about ten minutes.

## 1. Launch the app

**Desktop (recommended):** download the installer for your platform from Releases — `resume-scan-Setup.exe` on Windows, `.dmg` on macOS, `.AppImage` on Linux — and launch resume-scan. The embedded backend starts automatically; heavy assets (browser automation engine, voice model weights) download to your user-data folder on first run.

> **Note:** macOS builds are unsigned open-core artifacts — right-click the app and choose **Open** on first launch.

**From source:**

```bash
npm install
npm run build          # frontend → dist/
node server/index.mjs  # backend → http://127.0.0.1:4177
npm run dev            # frontend dev server → http://localhost:5173
```

## The desktop control center (Windows / macOS / Linux)

If you are running the desktop app, closing the window does **not** quit resume-scan — it hides into the system tray so the browser extension stays paired while you browse job boards. Left-click the tray icon for the **Control Center**: live status for the core engine, workspace, local AI model and extension bridge, one-click Start / Stop / Restart, a streaming log drawer, and a **Start resume-scan when I log in** toggle. The status dot is green when everything is healthy, amber when the core is up but the optional local model is stopped, and red when the core engine is down. Full details live in **System Tray Control Center** (module 07). Only **Quit resume-scan** in the tray menu shuts services down.

## 2. Create your Master Profile

Open the **Profiles** workspace and import your existing resume — PDF, Word `.docx`, plain text, or even a **scanned image** (`.png`/`.jpg`/`.webp`). Extraction is multi-modal and honest about its limits: vector PDFs parse locally with `pdfjs-dist` binary parsing, Word documents unpack their XML directly, and images (or scans) run through local Tesseract OCR — no cloud upload, ever. Multi-role experience, education and skills are structured automatically, deterministically always and AI-assisted when a model is connected. Corrupted, encrypted, oversized or fake files (like a renamed `.exe`) produce a clear explanation of exactly what's wrong rather than a silent empty profile, and prompt-injection text hidden inside a resume is stripped before any model sees it. Review the parsed fields, correct anything the parser misread, and save: this becomes your **master profile**, the single source every tailored copy branches from.

The dotted completion ring shows profile completeness at a glance, and missing critical fields surface as amber alerts — a complete profile is what makes every downstream feature (tailoring, extension fill, interview prep) honest and useful.

## 3. Install & pair the Chrome Extension

1. Open `chrome://extensions` in Chrome or Edge and enable **Developer mode**.
2. Either click **Load unpacked** and select the `extension/` folder, or use the 1-click `.zip` downloader in the app's AutoPilot workspace.
3. Open the extension popup — it shows a **pairing code**. Enter that code in the app when prompted (or approve the pairing banner that appears automatically).
4. The dashboard's extension pill turns green: the fill broker is live, synchronized in real time.

## 4. Connect an AI provider

resume-scan works offline-first. The free local path:

```bash
docker compose up -d model-server          # model server on :8000
docker exec orbit-apply-model-server-1 ollama pull qwen2.5:1.5b   # one-time ~1 GB
```

Once the container is healthy, bullet polishing, resume extraction assistance and AI editing run entirely offline — no GPU needed. Cloud providers (OpenAI, Azure, Anthropic) are drop-in alternatives: edit `resume-scan.config.toml` or use **Settings → AI Provider Config** and paste a key.

> **Tip:** With no provider connected, AI Editor honestly disables model-backed editing with a calm banner — deterministic commands (colors, layout, page-fit) keep working regardless, because they need no model.

## 5. Email & OTP readiness

Application workflows pause for human input whenever a portal asks for OTP or CAPTCHA — nothing ever fails silently. If you want email notifications for follow-up nudges, configure your SMTP or inbox-forwarding in **Settings**. The first time a workflow hits an OTP wall you will see the action card with **Submit**, **Resend** and **Restart Step** controls — you stay in the loop by design.
