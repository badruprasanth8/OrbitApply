## One-click download & pairing

The Extension pillar serves the MV3 Chrome extension as a one-click `.zip` download, with a crisp install guide (unzip, `chrome://extensions`, developer mode, load unpacked). Pairing happens with a short code — no accounts, no cloud handshake.

## Staying alive in MV3

Manifest V3 terminates idle service workers, so the broker uses `chrome.alarms` keepalive pings to stay reachable without burning battery — and it surfaces its connection state honestly in both the extension popup and the dashboard.

## Per-tab job correlation

Each browser tab is correlated to the exact job you clicked in the dashboard — the extension never guesses which application you are filling, and the fill banner names the role and company it believes it is servicing.

## Field population — real events, real files

The broker fills React/Shadow-DOM forms by dispatching genuine input events (so framework state stays coherent), and attaches your tailored PDF through a real `DataTransfer` object — the same mechanism as a human drag-and-drop, which is what modern portals validate.

## Cover notes are never empty

The fill always carries a non-empty cover note (`noteChars > 0`) grounded in your profile facts. If generation is impossible, the step reports honestly instead of submitting blank text.

## Save-to-memory pill

When you correct or complete a field manually, an inline **Save to Memory** pill appears — one click stores that answer in the Q&A memory bank so the next application answers itself.

## Human presses submit

The broker fills everything and stops. The final submit click is always yours — a deliberate, honest product decision, not a technical limitation.
