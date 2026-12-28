# Mobile access and the installable PWA

resume-scan ships as a **Progressive Web App**: the same web UI you open on a
desktop can be installed on an Android phone (or any modern mobile browser)
with *Add to Home screen* — no app store, no native build, no extra backend.

## What works on mobile

The hiring workspace is designed to be usable at phone widths (~360 px+):

- the section rail collapses to icons, content uses the full width
- filter forms and sort controls stack vertically
- wide tables (JDs, matches) scroll horizontally — swipe sideways
- the candidate drawer goes full-screen

Typical phone workflows: reviewing match lists, checking evidence quotes,
approving duplicate candidates, exporting shortlists. Heavy resume editing
(the candidate workspace) remains a desktop-first experience by design.

## The one hard requirement: a secure context

Browsers only enable installable PWAs (service workers) on **HTTPS** or
**localhost** origins. What that means in practice:

| How you run resume-scan | Installable on phone? |
| --- | --- |
| Hosted/cloud deployment over HTTPS | Yes, out of the box |
| `localhost` on the device itself (e.g. `adb reverse` when testing) | Yes |
| Plain `http://<lan-ip>:4177` on your home network | **No** — the UI works in the browser, but there is no install prompt |

If you run the server on a desktop/NAS and want the installable app on your
phone, put it behind HTTPS. **Important:** the resume-scan API has no
authentication — anyone who can reach it can read and change every workspace.
Only expose it inside a private network boundary, never as a public endpoint:

- [Tailscale serve](https://tailscale.com/kb/1312/serve): `tailscale serve --bg 4177`
  gives you a valid HTTPS URL reachable **only by your own tailnet devices** —
  this is the recommended option because the access control comes free
- a reverse proxy (Caddy, nginx, Traefik) with a certificate on a **private
  hostname** — e.g. a LAN-only or VPN-only DNS name, not a public one
- a tunnel like cloudflared **only with an access gate in front** (e.g.
  Cloudflare Access); a bare public tunnel URL leaves every resume and
  application readable and writable by anyone who finds it

Without HTTPS the app is still fully usable in the phone browser — you just
won't get the home-screen icon or offline asset caching.

## Offline behaviour — honest answer

The app is server-backed: parsing, matching and search run in the Node API.
The service worker caches the UI shell and static assets so repeat loads are
fast, but **the app does not work when the server is unreachable**. There is
no fake offline mode.

## What the PWA is not

- It is not a native app: no push notifications yet, no background sync.
- Nothing is uploaded anywhere — "installing" the PWA just pins the same
  local-first web app to your home screen. Data stays in the server's SQLite
  database wherever you host it.

## Verifying it yourself

1. Serve the app over HTTPS (or use `adb reverse tcp:4177 tcp:4177` with a
   phone connected over USB, then open `http://localhost:4177`).
2. Open the URL in Chrome on the phone.
3. Chrome menu → *Add to Home screen* → *Install*.
4. Launch from the home-screen icon: the app opens standalone (no browser
   chrome), with the resume-scan icon and theme color.
