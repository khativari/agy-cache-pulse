#!/usr/bin/env bash
# Installs AGY Cache Pulse binaries, web assets, and the optional PreInvocation hook.
# Run as root: sudo ./install.sh
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SHARE_DIR="/usr/local/share/agy-cache-pulse"

install -d -m 0755 /usr/local/bin "$SHARE_DIR"
install -m 0755 "$ROOT_DIR/bin/agy-hub-run" /usr/local/bin/agy-hub-run
install -m 0755 "$ROOT_DIR/bin/agy-pulse-server" /usr/local/bin/agy-pulse-server
install -m 0644 "$ROOT_DIR/web/agy-cache-pulse.js" "$SHARE_DIR/agy-cache-pulse.js"
install -m 0644 "$ROOT_DIR/web/authguard.js" "$SHARE_DIR/authguard.js"
install -m 0644 "$ROOT_DIR/web/manifest.webmanifest" "$SHARE_DIR/manifest.webmanifest"
install -m 0644 "$ROOT_DIR/web/pwa-icon-192.png" "$SHARE_DIR/pwa-icon-192.png"
install -m 0644 "$ROOT_DIR/web/pwa-icon-512.png" "$SHARE_DIR/pwa-icon-512.png"
install -m 0755 "$ROOT_DIR/hooks/ctx_meter.py" "$SHARE_DIR/ctx_meter.py"

cat <<'EOF'
Installed:
  /usr/local/bin/agy-hub-run
  /usr/local/bin/agy-pulse-server
  /usr/local/share/agy-cache-pulse/{agy-cache-pulse.js,authguard.js,ctx_meter.py}

Next steps:
  1. Ensure `agy --hub` shares your CLI OAuth token:
       ln -sfn ~/.gemini/antigravity-cli/antigravity-oauth-token-unified \
               ~/.gemini/jetski-standalone-oauth-token-unified
  2. Install systemd units from systemd/*.service.example
  3. Configure Nginx using nginx/agy-hub.conf.example (or your own reverse proxy)
  4. (Optional) Add hooks/hooks.json.example into ~/.gemini/config/hooks.json
EOF
