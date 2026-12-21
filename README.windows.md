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

2. Write `%USERPROFILE%\.gemini\config\hooks.json` (UTF-8 without BOM; Antigravity uses named hook groups with a flat `PreInvocation` array):
   ```powershell
   $q = [char]34
   $p = Join-Path $env:USERPROFILE '.gemini\config\ctx_meter.ps1'
   $h = Join-Path $env:USERPROFILE '.gemini\config\hooks.json'
   $j = @{
     'agy-ctx-meter' = @{
       PreInvocation = @(
         @{
           type    = 'command'
           command = ('powershell.exe -NoProfile -ExecutionPolicy Bypass -File ' + $q + $p + $q)
           timeout = 5
         }
       )
     }
   } | ConvertTo-Json -Depth 6
   [IO.File]::WriteAllText($h, $j, [Text.UTF8Encoding]::new($false))
   ```

   Resulting `hooks.json` format:
   ```json
   {
     "agy-ctx-meter": {
       "PreInvocation": [
         {
           "type": "command",
           "command": "powershell.exe -NoProfile -ExecutionPolicy Bypass -File \"C:\\Users\\<you>\\.gemini\\config\\ctx_meter.ps1\"",
           "timeout": 5
         }
       ]
     }
   }
   ```

*(If you already have Python 3 installed on Windows, you can alternatively use `hooks/ctx_meter.py` with `"command": "py -3 -I %USERPROFILE%\\.gemini\\config\\ctx_meter.py"`.)*

- Toggle off anytime by creating an empty file `%USERPROFILE%\.gemini\config\ctx-meter-off`.
- Set environment variable `AGY_CTX_LANG=ru` for Russian labels (default is `en`).
- **TUI vs Web UI:** the terminal TUI (`agy.exe`) runs the hook cleanly, but does not currently render `metadata.user_markdown` lines in the terminal window. To see the `✦ ... · cache ...%` badge on Windows, use Antigravity Desktop/IDE, Remote Control, or run `agy.exe --hub` and open `http://localhost:4400` in your browser.

## Option B: Full Self-Hosted `agy --hub` Stack

The full background service stack (`systemd` + `nginx` + `agy-hub-run` + `agy-pulse-server`) is designed for a **Linux VPS** or **WSL2** (Ubuntu). On Windows desktop, run Option B inside WSL2 or on a remote Linux VPS and open it in your Windows browser.
