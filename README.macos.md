# AGY Cache Pulse — macOS Notes

The main [README.md](./README.md) targets **Linux (Ubuntu 26.04 LTS)**. On **macOS**, note these differences:

## Shell & Python 3
- Default shell is **`zsh`** (`bash` is also available).
- `python3` requires Xcode Command Line Tools on a fresh Mac (`xcode-select --install`); most macOS developer setups already have it.

## Option A: 0-Token Turn Meter (`hooks/ctx_meter.py`)
Works identically to Linux in Web UI (`agy --hub`, Remote Control) and Antigravity Desktop/IDE — zero code changes *(note: the terminal TUI runs the hook, but does not currently render `metadata.user_markdown` lines in the terminal window)*:

```zsh
mkdir -p ~/.gemini/config
curl -fsSL https://raw.githubusercontent.com/khativari/agy-cache-pulse/main/hooks/ctx_meter.py \
  -o ~/.gemini/config/ctx_meter.py
```

Add to `~/.gemini/config/hooks.json`:
```json
{
  "agy-ctx-meter": {
    "PreInvocation": [
      {
        "type": "command",
        "command": "python3 -I $HOME/.gemini/config/ctx_meter.py",
        "timeout": 5
      }
    ]
  }
}
```

## Option B: Full Self-Hosted `agy --hub` Stack
- `bin/agy-hub-run`, `bin/agy-pulse-server`, and `web/agy-cache-pulse.js` work on macOS with Python 3.
- **Background services:** macOS uses **`launchd`** (`~/Library/LaunchAgents/*.plist`) instead of `systemd`.
- **Reverse proxy:** Homebrew `caddy` or `nginx` (or `tailscale serve`) can proxy `127.0.0.1:4400` and `127.0.0.1:4401` using the same rules from `nginx/agy-hub.conf.example`.
- **OAuth symlink:** check if `agy --hub` reads `~/.gemini/jetski-standalone-oauth-token-unified` (or macOS Keychain); if it prompts for login on a headless Mac, symlink the CLI token file as shown in the main README.
