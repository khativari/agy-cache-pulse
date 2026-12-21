<p align="left">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/logo-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="./assets/logo-light.svg">
    <img alt="AGY Cache Pulse" src="./assets/logo-dark.svg" width="436">
  </picture>
</p>

**Automatic prompt-cache warmer and real-time context monitor for self-hosted Google Antigravity (`agy --hub`).**

Built for Linux VPS / remote servers *(also works locally in a browser via `agy --hub`, though desktop users typically use the IDE)*. Pure Python 3 stdlib, zero external dependencies, auto EN/RU UI.

---

## How It Works

1. **Deploy on your server** — runs `agy --hub` behind your reverse proxy (Nginx, Caddy, Tailscale, Cloudflare Access, or SSO).
2. **Open in any browser** — desktop or mobile/PWA, sign in with Google once (reboot-safe auto-login via local token exchange).
3. **Works natively inside the UI** — the proxy injects a lightweight native widget directly into Antigravity's chat header. No Tampermonkey, no browser extensions.

---

## What You Get

- **Cache timer in the top-right corner** — click it to open settings (`AUTO` / `OFF`, manual warm, interval, max ticks, min context).
- **Context usage & cache hit above every agent reply** (0 tokens added, never breaks the cache):
  ```text
  ✦ 220K / 512K (43%) · cache 99%
  ```

<p align="left">
  <img alt="AGY Cache Pulse Demo" src="./assets/demo.webp" width="860">
</p>

---

## Why Cache Drops (and Why Warming Pays Off)

Gemini's implicit prompt cache has **no guaranteed TTL** (best-effort — often survives ~5–10 minutes in practice, so `4m 50s` is a safe default). On 150K–300K+ token sessions, a single cold miss burns a huge chunk of your quota.

**What invalidates the cache mid-session:**
- Idle gap past the TTL (>5 min)
- Changing **reasoning effort** (`low` / `medium` / `high`) or switching models
- Switching permission/execution mode (Turbo / Request)
- Editing system instructions (`AGENTS.md`, skills, MCP config)
- Running a second `agy` process against the same conversation
- Occasional server-side replica hopping on Google's side *(cannot be prevented client-side)*

**The math (90% implicit cache discount):**
- **Cold miss on return:** `1.00 × N` uncached tokens.
- **4 keepalive ticks (20 min) + warm return:** `~0.50 × N` — **~50% cheaper** than a single miss (and **70–80% cheaper** if you return after 1–2 ticks).
- **Default `80K` threshold (`80 × 1024 = 81,920` tokens):** skips short 1-question chats and only protects real working sessions.

---

## Installation & Architecture

Full step-by-step setup (`install.sh`, OAuth symlink, `systemd`, reverse proxy & top-5 auth options, `hooks.json`, environment variables):

👉 **[SETUP.md](./SETUP.md)**

> **Tested on:** Ubuntu `26.04 LTS` · `agy` CLI `1.6.1` / Server `2.42.0` (`agy --hub` Web UI on Desktop & Android/PWA).
> **Scope & trade-offs:** built for `agy --hub` Web UI (terminal TUI does not render `metadata.user_markdown`; Desktop/IDE is untested). Native Google PWA push notifications (FCM) are unavailable on custom domains — use an Antigravity `Stop` hook with Telegram, [ntfy.sh](https://ntfy.sh), or Discord for mobile alerts.

---

## License

MIT
