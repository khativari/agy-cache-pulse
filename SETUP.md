# AGY Cache Pulse — Setup & Architecture

Step-by-step installation guide for Ubuntu / Linux servers running `agy --hub`. (Back to [README.md](./README.md).)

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

## Installation

### 1. Install files
```bash
git clone https://github.com/khativari/agy-cache-pulse.git
cd agy-cache-pulse
sudo ./install.sh
```

### 2. Share your existing CLI OAuth token with `agy --hub`
`agy login` stores OAuth credentials in `~/.gemini/antigravity-cli/antigravity-oauth-token-unified`, while `agy --hub` reads `~/.gemini/jetski-standalone-oauth-token-unified`. Symlink them once so `agy --hub` signs in automatically without a headless Google OAuth callback:

```bash
ln -sfn ~/.gemini/antigravity-cli/antigravity-oauth-token-unified \
        ~/.gemini/jetski-standalone-oauth-token-unified
```

### 3. Enable systemd services
Copy and enable both units from `systemd/`:
- **User service:** `systemd/agy-hub.service.example` → `~/.config/systemd/user/agy-hub.service`
  ```bash
  systemctl --user daemon-reload
  systemctl --user enable --now agy-hub.service
  ```
- **System service:** `systemd/agy-pulse.service.example` → `/etc/systemd/system/agy-pulse.service` (replace `<USER>` with your username)
  ```bash
  sudo systemctl daemon-reload
  sudo systemctl enable --now agy-pulse.service
  ```

### 4. Expose behind your reverse proxy & auth layer
Use [`nginx/agy-hub.conf.example`](./nginx/agy-hub.conf.example) (standard TLS + `htpasswd` Basic Auth out of the box), or plug the same `location` rules into your existing access stack:

1. **Tailscale (`tailscale serve`)** — zero open ports, WireGuard mesh, easiest for personal dev servers.
2. **Cloudflare Tunnel + Cloudflare Access** — zero open ports, free Google/GitHub/email SSO.
3. **Caddy** — automatic HTTPS + built-in `basic_auth` in ~15 lines.
4. **Nginx + Basic Auth** (`nginx/agy-hub.conf.example`) — universal VPS baseline.
5. **Self-hosted SSO** (Authentik, oauth2-proxy, Authelia) — if you already run an `auth_request` SSO gateway.

> **Critical proxy details (already handled in `nginx/agy-hub.conf.example`):**
> - `agy --hub` checks both `Host: localhost:4400` and `Origin: http://localhost:4400`.
> - `agy --hub` rejects normal HTTP `GET /` requests carrying `Connection: upgrade` with `400 Bad Request` — always use `map $http_upgrade $agy_connection_upgrade`.
> - **Never expose `/__agy_csrf.js`, `/__agy_ctx_meter`, or `/pulse/` without authentication.**

### 5. Enable the 0-token turn meter hook
Add the `PreInvocation` entry from [`hooks/hooks.json.example`](./hooks/hooks.json.example) to `~/.gemini/config/hooks.json`. You can then toggle the status line live from **Settings → Turn meter in chat** inside the AGY Cache Pulse header menu.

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
| `AGY_CTX_OFF_FILE` | `~/.gemini/config/ctx-meter-off` | `agy-pulse-server`, `ctx_meter.py` |
| `AGY_CTX_LANG` | `en` (`en` \| `ru`) | `ctx_meter.py` |

---

## Why Other Approaches Were Rejected

- **Built-in `schedule` timers:** puts the chat into `Queued Messages` mode (broken UX) and spends 2 model calls per tick.
- **External `agy --conversation <id> -p "..."`:** `--server` is disallowed with `-p`, so it spawns a separate embedded server with a slightly different system prefix → **0% cache hit** for the Web UI.
- **Userscripts (Tampermonkey):** desktop-only (no Android/PWA), relies on `localStorage` rather than real server-side `transcript.jsonl`, and fights cross-origin iframes on `antigravity.google.com`.
