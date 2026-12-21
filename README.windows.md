# AGY Cache Pulse — Windows Notes

The main [README.md](./README.md) targets **Linux (Ubuntu 26.04 LTS)**. On **Windows 10/11**, here is what works natively out of the box:

## Option A: 0-Token Turn Meter (Zero Dependencies, No Python Needed)

Windows 10/11 ships with `powershell.exe` built in, so `hooks/ctx_meter.ps1` runs natively with zero extra installs.

1. Download the PowerShell hook:
   ```powershell
   New-Item -ItemType Directory -Force -Path "$env:USERPROFILE\.gemini\config" | Out-Null
   Invoke-WebRequest https://raw.githubusercontent.com/khativari/agy-cache-pulse/main/hooks/ctx_meter.ps1 `
     -OutFile "$env:USERPROFILE\.gemini\config\ctx_meter.ps1"
   ```

2. Add the `PreInvocation` hook to `%USERPROFILE%\.gemini\config\hooks.json`:
   ```json
   {
     "hooks": {
       "PreInvocation": [
         {
           "matcher": "",
           "hooks": [
             {
               "type": "command",
               "command": "powershell.exe -NoProfile -ExecutionPolicy Bypass -File \"%USERPROFILE%\\.gemini\\config\\ctx_meter.ps1\"",
               "timeout": 5
             }
           ]
         }
       ]
     }
   }
   ```

*(If you already have Python 3 installed on Windows, you can alternatively use `hooks/ctx_meter.py` with `"command": "py -3 -I %USERPROFILE%\\.gemini\\config\\ctx_meter.py"`.)*

- Toggle off anytime by creating an empty file `%USERPROFILE%\.gemini\config\ctx-meter-off`.
- Set environment variable `AGY_CTX_LANG=ru` for Russian labels (default is `en`).

## Option B: Full Self-Hosted `agy --hub` Stack

The full background service stack (`systemd` + `nginx` + `agy-hub-run` + `agy-pulse-server`) is designed for a **Linux VPS** or **WSL2** (Ubuntu). On Windows desktop, run Option B inside WSL2 or on a remote Linux VPS and open it in your Windows browser.
