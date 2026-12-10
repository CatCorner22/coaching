# Knotty

An adult-only, consent-centered rope education app. **You review; the app guides.**

## Guided practice and privacy

Studio combines authored lesson references with self-check questions derived from the existing step actions/checks. Answer Yes / Not yet / Unsure yourself. Body/consent checks always come first: numbness, tingling, cold/discoloured hands, sharp pain, panic or wanting to stop triggers Stop & release. Unsure on a body question also stops conservatively. Step uncertainties show the existing guidance, not newly generated instructions.

Reviews are explicitly self-reported, timestamped, exportable and saveable to the browser-local Journal. They never certify technique or safety. Instructor-only entries remain outside guided construction.

The optional camera is a mirror. Image clarity and best-frame selection do not assess correctness. Captures stay in tab memory; they are not included in Journal reviews or backups. No runtime model analysis, paid TTS, provider key, quota, privacy probe or media upload is used.

Device speech prefers installed local voices, then another available browser voice; if none exists, use the visible text. Browser voices and optional browser speech recognition may use vendor services. Recognition can fail silently and is never a safeword guarantee. Keep direct communication, agreed nonverbal signals and release tools.

Notes, settings, negotiation, plans and reviews are stored unencrypted in this browser profile. Downloaded exports and browser/device backups are outside the app's erase controls. Avoid shared or monitored devices. Optional platform sign-in and branding are unchanged.

## Using it

Run locally with `npm run dev` (port 8080), or use the production launcher below. The camera needs localhost or HTTPS. On a plain-HTTP LAN address, review without the camera or import a reference image.

Both participants must be adults, freely consenting and able to stop. Emergency remains accessible before the consent gate. Keep shears within reach, check directly and release for concern; seek medical assessment for persistent or worsening symptoms.

## Development

### Run at home

See [RUN_AT_HOME.md](RUN_AT_HOME.md) for the laptop launcher (`start.cmd` on
Windows, `sh start.sh` on macOS/Linux). It installs dependencies, rebuilds after
source changes, opens the browser, and serves the built app on port 8080.
Windows can keep system Node 24: the launcher uses Node 22 on PATH or the private
installation at `%LOCALAPPDATA%\node22\node.exe` (with `npm.cmd` alongside it).
No database, sign-in, or provider key is needed for guided practice.

The Boundaries checklist compares two partners' answers on the same device;
the Conversation guide walks through limits, signals, check-ins and aftercare.
They use browser-local storage, not account sync. Captures remain in page memory.
Choose one device for a session. Settings' erase action includes boundaries.

`SITE_PASSWORD` enables a Basic-auth site lock (`SITE_USER` defaults to `us`);
the launcher generates a password in ignored `password.txt` when none is set.
It protects server-handled pages and calls, **not static assets** served directly
by the host/CDN. Basic auth over plain HTTP is not encrypted: use only a trusted
network, and use HTTPS/Tailscale for phones, especially for live cameras. See the
Tailscale section below. Optional platform account features retain their separate production auth/DB prerequisites; the site password does not replace them.
Real-device camera and permissions checks remain necessary; previous review
notes are not evidence that every phone/browser combination works.
Dependency updates do not remove all published advisories: review `npm audit`
before exposing a deployment. Auth-off mode and a site password are not a
substitute for maintaining the authentication stack.

The project targets Node 22.

The supported npm wrappers default standalone development to `VITE_AUTH_ENABLED=false`; production must explicitly set it to `true` and provide the configured identity service. Do not start Vite directly, because that bypasses the shared environment wrapper.

```sh
npm ci --ignore-scripts
npm run build
npm run typecheck
npm run lint
npm test
```

Camera and media behavior still requires real-device checks on current iOS Safari, Android Chrome, desktop Chromium, Firefox, and Safari. Unit tests cannot establish camera permissions, decoder support, MediaRecorder interoperability, accessibility, or safe real-world use.

PGLite is a `npm run dev` convenience only. Production builds, `npm run preview`,
and `npm run build:dev` do not use an embedded database; configure
`DATABASE_URL` before exercising any server-side database path in those modes.
`npm run build` is deliberately side-effect-free. Run `npm run db:migrate` once
from a protected release job against the intended environment before promoting
the already-verified artifact; never expose a production database URL to an
untrusted pull-request or preview build.

## Private use from phones (Tailscale)

The camera only opens in a secure context, so a phone cannot use it against
`http://<laptop-ip>:8080`. The simplest private route is the dev server on a
laptop behind Tailscale, which gives every device on your tailnet a trusted
HTTPS address without exposing anything to the internet.

One-time:

1. Install Tailscale on the laptop and each phone; sign all of them in to the same account.
2. In the Tailscale admin console under DNS, enable **MagicDNS** and **HTTPS Certificates**.
3. On the laptop, from the repo: `npm ci --ignore-scripts`.
4. `tailscale serve --bg --https=443 http://localhost:8080` — it prints the address, e.g. `https://laptop.tail1234.ts.net`. The rule survives reboots; `tailscale serve status` shows it and `tailscale serve reset` removes it. Never use `tailscale funnel`, which is public.

Each session:

Use your own hostname from step 4 in place of `laptop.tail1234.ts.net`; the
first variable adds it to the dev server's Host allowlist.

```sh
__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS=laptop.tail1234.ts.net npm run dev
```

On the phones, with
Tailscale connected, open the `https://…ts.net` address, allow the camera, and
"Add to Home Screen". Each device keeps its own local data (negotiation,
journal, session), so run a scene from one device. The first certificate fetch
can take about thirty seconds; reload once if the phone reports a certificate
error.

## Deployment requirements

- Serve production over HTTPS. Live camera APIs are unavailable in an insecure context; `localhost` is the development exception.
- If embedded, the top-level site must deliberately grant the frame camera permission through Permissions Policy. The app never requests microphone audio as part of camera capture.
- Auth-on live preview requires the confidential `GROK_PREVIEW_CLIENT_SECRET` as a server-only injected variable. Never place it in `VITE_*`, source, client configuration, or build artifacts; rotate the previously shared preview credential before reuse.
- Install from the committed `package-lock.json` with `npm ci --ignore-scripts`. CI uses exact Node 22.23.2 and fails if a production build changes the committed lockfile or generated route tree.
- Validate from a clean provider workspace with its generated `.grok/app-env.json`. CI runs the app-specific PWA fixture plus production desktop/mobile browser smoke, but provider authentication and camera hardware still require environment testing.

## Camera release matrix

For each target browser/device, verify: permission grant/deny/revoke, front/back switching, track interruption, live still capture, local photo import (JPEG/PNG/WebP/HEIC where supported), local video import (MP4/MOV/WebM where supported), native `MediaRecorder` round-trip, one-to-three still selection, backgrounding cleanup, permission withdrawal, oversized-media rejection, and that no audio track is requested. Record the browser/OS/device and a redacted result—never retain test participants’ sensitive media.
