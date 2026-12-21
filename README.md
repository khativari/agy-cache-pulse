<p align="left">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/logo-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="./assets/logo-light.svg">
    <img alt="AGY Cache Pulse" src="./assets/logo-dark.svg" width="436">
  </picture>
</p>

Two tools in one lightweight package for **Google Antigravity** (Python stdlib, zero dependencies):

1. **Standalone 0-Token Turn Meter (`hooks/ctx_meter.py` / `hooks/ctx_meter.ps1`) — works in 30 seconds across Linux, macOS, and Windows (Web UI: `agy --hub`, Remote Control, and Desktop/IDE):** displays `✦ 220K / 512K (43%) · cache 99%` above every agent reply without adding tokens or breaking the prompt cache. **No VPS or Nginx required.** *(Terminal TUI does not render `metadata.user_markdown`.)*
2. **Full Self-Hosted Web Hub (`agy --hub` + Nginx/Proxy):** native prompt-cache TTL countdown & auto-warmer injected directly into Antigravity's chat header (Desktop + Mobile/PWA, no Tampermonkey), synced with real server-side `transcript.jsonl`.

> **Tested on:** Ubuntu `26.04 LTS` · `agy` CLI `1.6.1` / Server `2.42.0`.
> **Other platforms:** [macOS notes](./README.macos.md) · [Windows notes](./README.windows.md)
> **Trade-offs & scope:**
> - **Idle TTL only:** Cache Pulse prevents idle cache expiration (>5 min). It cannot prevent occasional server-side resets caused by Google backend replica hopping.
> - **Native Google PWA push notifications (FCM):** not available on a custom domain in `--hub` mode (Web Push subscriptions are cryptographically tied to `antigravity.google.com` + Google's Remote Control relay). For mobile alerts on self-hosted `--hub`, use an Antigravity `Stop` hook with Telegram, [ntfy.sh](https://ntfy.sh), or Discord.

---

## Why This Exists

Gemini 4's implicit prompt cache has a ~5-minute guaranteed TTL (often up to ~10 minutes, but not guaranteed). On long agentic sessions (150K–300K+ tokens), a single cache miss after stepping away for 6 minutes burns a huge chunk of your quota — and switching reasoning level or execution mode mid-chat also invalidates the prefix.

Things that **don't** work cleanly:
- **Built-in `schedule` timers:** puts the chat into `Queued Messages` mode (broken UX) and spends 2 model calls per tick.
- **External `agy --conversation <id> -p "..."`:** `--server` is disallowed with `-p`, so it spawns a separate embedded server with a slightly different system prefix → **0% cache hit** for the Web UI.
- **Userscripts (Tampermonkey):** desktop-only (no Android/PWA), relies on localStorage rather than real server-side `transcript.jsonl` timestamps, and fights cross-origin iframes on `antigravity.google.com`.

**AGY Cache Pulse** solves all of these by serving `agy --hub` behind your own reverse proxy / private network (Tailscale, Cloudflare Access, Caddy, Nginx + Basic Auth, or SSO) and injecting a native UI right into Antigravity's header bar.

---

## Features

- **Native UI (Desktop + Mobile):** mounts directly left of the `⋮` button in the chat header using Antigravity's own Tailwind overlay classes (`agy-overlay surface-glass bg-card`). Opens a native dropdown on desktop (`≥768px`) and a bottom sheet on mobile (`<768px`).
- **Color-coded TTL countdown:**
  - `> 1:30` left — matches session title color
  - `≤ 1:30` left — amber warning
  - `< 40s` left — coral alert
  - `4:50 – 10:00` (overtime grey zone) — coral count-up (`+0:01`, `+1:25`…) so you know how far past the 5m guarantee you are
  - `≥ 10:00` — muted `expired` (when `AUTO` is `OFF`, header shows muted `AGY Cache Pulse` while real TTL keeps ticking inside the menu)
- **Real server-side sync (`/pulse/<uuid>`):** reads `transcript.jsonl` on the host to show exact cache age, context usage (`220K / 512K (43%)`), and cache hit rate (`99%`).
- **Smart auto-warmer (`AUTO` / `OFF`):** enabled by default for new chats (`AUTO in new chats`), starts warming only once context crosses **80K** (`81,920` tokens, configurable as `80` or `80000`) to avoid wasting pings on quick throwaway chats. Pauses automatically when you have a draft or the agent is busy, ignores voice dictation controls, and never auto-warms already-expired sessions.
- **Optional 0-token turn meter above every agent reply (`hooks/ctx_meter.py`):** a `PreInvocation` hook that displays a compact line directly above each agent response — e.g. `✦ 220K / 512K (43%) · cache 99%` (plus `⚠️ cache drop` if cache drops >50% from the previous turn). Uses UI-only `metadata.user_markdown` (**0 tokens added**, **never breaks the cache**) and can be toggled on/off live from the Pulse settings menu.
- **Automatic `#t=<token>` login after reboots:** `agy-hub-run` exchanges the bootstrap token once on startup and injects `sessionToken` behind your reverse proxy auth — no manual `#t=` URL pasting after server restarts.
- **Auto i18n:** automatically switches between English and Russian based on `navigator.language`.

### Why `AUTO` + `80K` + `4 ticks` Pays Off (The Math)
With Gemini's 90% implicit cache discount (`cached_read = 0.10×` uncached input):
- **Cold miss on return:** you pay `1.00 × N` uncached tokens.
- **4 keepalive ticks (20 min) + warm return:** you pay `5 × 0.10 × N + ~1.2K ≈ 0.50 × N` — **~50% cheaper** than a single cold miss (and **70–80% cheaper** if you return after 1–2 ticks).
- **Why 80K threshold (`80 × 1024 = 81,920`):** mathematically, warming breaks even at just ~3K tokens *if* you return, but throwaway 1-question chats (`20K–60K`) are often abandoned. Starting at `80K` ensures `AUTO` only protects real working sessions.

---

## Architecture

```text
Browser (Desktop / Android PWA)
   │  HTTPS + your auth layer (Tailscale / Cloudflare Access / Caddy / Nginx Basic Auth / SSO)
   ▼
Reverse Proxy (sub_filter / script injection)
   ├── /                  ──► 127.0.0.1:4400  agy-hub-run (agy --hub)
   ├── /pulse/<uuid>      ──► 127.0.0.1:4401  agy-pulse-server (Python stdlib, ~20 MB RAM)
   ├── /__agy_csrf.js     ──► 127.0.0.1:4401  (injects local sessionToken after proxy auth)
   ├── /__agy_health      ──► 127.0.0.1:4401  (token rotation & session check for authguard)
   ├── /__agy_ctx_meter   ──► 127.0.0.1:4401  (toggles ~/.gemini/config/ctx-meter-off)
   └── /__agy_pulse.js, /__authguard.js ──► static JS injected before </body>
```

---

## Quick Start

### Option A: Just the 0-Token Turn Meter (30 seconds, no VPS needed)
Works in Antigravity Web UI (`agy --hub`, Remote Control) and Desktop/IDE (Python 3 stdlib, zero external packages; for Windows zero-dependency PowerShell see [README.windows.md](./README.windows.md), for macOS see [README.macos.md](./README.macos.md)). *Note: the terminal TUI (`agy`) executes the hook, but does not currently render `metadata.user_markdown` lines in the terminal window — open `agy --hub` in a browser or use Desktop/Remote Control to see them.*

```bash
mkdir -p ~/.gemini/config
curl -fsSL https://raw.githubusercontent.com/khativari/agy-cache-pulse/main/hooks/ctx_meter.py \
  -o ~/.gemini/config/ctx_meter.py
```

Add the `PreInvocation` hook to `~/.gemini/config/hooks.json` (see [`hooks/hooks.json.example`](./hooks/hooks.json.example), using `"command": "python3 -I $HOME/.gemini/config/ctx_meter.py"`). Above every agent reply you will immediately see:

```text
✦ 220K / 512K (43%) · cache 99%
```

- Adds **0 tokens** to the model prompt and **never breaks the prompt cache** (`metadata.user_markdown`).
- Automatically appends `⚠️ cache drop` if cache read drops >50% from the previous turn (never false-alarms on turn 1).
- Supports `/ctx` on demand, one-time 75% context reminder, and `AGY_CTX_LANG=en|ru`.

---

### Option B: Full Self-Hosted Stack (`agy --hub` + Native Header Timer)

#### 1. Install files
```bash
git clone https://github.com/khativari/agy-cache-pulse.git
cd agy-cache-pulse
sudo ./install.sh
```

#### 2. Share your existing CLI OAuth token with `agy --hub`
`agy login` stores OAuth credentials in `~/.gemini/antigravity-cli/antigravity-oauth-token-unified`, while `agy --hub` reads `~/.gemini/jetski-standalone-oauth-token-unified`. Symlink them once so `agy --hub` signs in automatically without a headless Google OAuth callback:

```bash
ln -sfn ~/.gemini/antigravity-cli/antigravity-oauth-token-unified \
        ~/.gemini/jetski-standalone-oauth-token-unified
```

#### 3. Enable systemd services
Copy and enable both units from `systemd/`:
- User service: `systemd/agy-hub.service.example` → `~/.config/systemd/user/agy-hub.service`
  ```bash
  systemctl --user daemon-reload
  systemctl --user enable --now agy-hub.service
  ```
- System service: `systemd/agy-pulse.service.example` → `/etc/systemd/system/agy-pulse.service` (replace `<USER>` with your username)
  ```bash
  sudo systemctl daemon-reload
  sudo systemctl enable --now agy-pulse.service
  ```

#### 4. Expose behind your reverse proxy & auth layer
Use `nginx/agy-hub.conf.example` (comes with standard TLS + `htpasswd` Basic Auth out of the box), or plug the same `location` rules into whatever access stack you already run:

1. **Tailscale (`tailscale serve`)** — zero open ports, WireGuard mesh, easiest for personal dev servers.
2. **Cloudflare Tunnel + Cloudflare Access** — zero open ports, free Google/GitHub/email SSO.
3. **Caddy** — automatic HTTPS + built-in `basic_auth` in ~15 lines.
4. **Nginx + Basic Auth** (`nginx/agy-hub.conf.example`) — universal VPS baseline.
5. **Self-hosted SSO** (Authentik, oauth2-proxy, Authelia) — if you already run an `auth_request` SSO gateway.

> **Important proxy details (already handled in `nginx/agy-hub.conf.example`):**
> - `agy --hub` checks both `Host: localhost:4400` and `Origin: http://localhost:4400`.
> - `agy --hub` rejects normal HTTP requests carrying `Connection: upgrade` with `400 Bad Request` — always use `map $http_upgrade $agy_connection_upgrade`.
> - **Never expose `/__agy_csrf.js`, `/__agy_ctx_meter`, or `/pulse/` without authentication.**

#### 5. Enable the 0-token turn meter toggle in the UI
Add the `PreInvocation` entry from `hooks/hooks.json.example` to `~/.gemini/config/hooks.json`. You can then toggle the turn meter live from **Settings → Turn meter in chat** inside the AGY Cache Pulse menu.

---

## Environment Variables

| Variable | Default | Used by |
|---|---|---|
| `AGY_BIN` | `~/.local/bin/agy` | `agy-hub-run` |
| `AGY_HUB_PORT` | `4400` | `agy-hub-run` |
| `AGY_HUB_STATE_DIR` | `~/.local/state/agy-hub` | `agy-hub-run` |
| `AGY_PULSE_HOST` / `AGY_PULSE_PORT` | `127.0.0.1` / `4401` | `agy-pulse-server` |
| `AGY_BRAIN_DIR` | `~/.gemini/antigravity-cli/brain` | `agy-pulse-server` |
| `AGY_HUB_TOKEN_FILE` | `~/.local/state/agy-hub/session.token` | `agy-pulse-server` |
| `AGY_CTX_OFF_FILE` | `~/.gemini/config/ctx-meter-off` | `agy-pulse-server`, `ctx_meter.{py,ps1}` |
| `AGY_CTX_LANG` | `en` (`en` \| `ru`) | `ctx_meter.{py,ps1}` |

---

## License

MIT
