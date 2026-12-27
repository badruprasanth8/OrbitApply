# resume-scan Form Fill — browser extension

Fills job application forms with your verified resume-scan profile **inside your own browser**.
No automation framework, no remote control, no headless browser — portals see a human using
their own Chrome, because that is exactly what is happening. You always review and click submit yourself.

## Install (2 minutes)

1. Start resume-scan locally (backend on `:4177`)
2. In Chrome open `chrome://extensions` and enable **Developer mode** (top right)
3. Click **Load unpacked** and choose this `extension/` folder
4. Open the resume-scan dashboard → **Settings → Browser Extension** — copy the 6-character pairing code
5. Click the resume-scan toolbar icon, enter the code — paired

## How it works

```
Dashboard (:5173) ←→ Backend (:4177) ←→ Extension background worker ←→ Content script in your tab
                          ↑ authenticated with a paired device token
```

- **Pairing**: the dashboard shows a single-use, 10-minute pairing code. The extension exchanges it
  once for a long-lived device token stored in `chrome.storage.local`. Every backend call carries
  `Authorization: Bearer <token>`; wrong/absent tokens get 401.
- **Filling**: on supported portals (Lever, Greenhouse, Workday, Ashby, SmartRecruiters, Workable)
  a blue *Fill with resume-scan* button appears when an application form is detected. One click fills
  every empty field using the same semantic field-mapping engine as the server-side executor, and
  attaches your tailored resume PDF by constructing a real `File` in-page (the DataTransfer technique —
  the same mechanism drag-and-drop uses). Filled fields glow cobalt so you can review exactly what
  was written before you submit.
- **Submit is always yours**. The extension never clicks submit. If a portal shows a CAPTCHA or an
  unusual question, you are already looking at it — you are a human using a browser.
- **Audit**: every fill is reported back to the local backend (`data/extension-fills/fill-log.jsonl`).

## Why this architecture

See docs/reports/OPENSOURCE_ASSESSMENT.md and the project docs — in short: the extension model deletes the entire
bot-detection problem class instead of fighting it, because there is no automation to detect.
Your real browser, your real sessions, human-paced by design.
