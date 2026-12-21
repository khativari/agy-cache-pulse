# PreInvocation context-window & cache-hit meter for Google Antigravity on Windows.
# Zero dependencies: runs on built-in Windows PowerShell 5.1+ / PowerShell 7+ (no Python required).
# Adds ZERO tokens to model context and never breaks the prompt cache (`metadata.user_markdown`).

$ErrorActionPreference = "SilentlyContinue"
[Console]::InputEncoding  = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$offFile = if ($env:AGY_CTX_OFF_FILE) { $env:AGY_CTX_OFF_FILE } else { Join-Path $env:USERPROFILE ".gemini\config\ctx-meter-off" }
if (Test-Path -LiteralPath $offFile) {
    Write-Output "{}"
    exit 0
}

$raw = [Console]::In.ReadToEnd()
if ([string]::IsNullOrWhiteSpace($raw)) {
    Write-Output "{}"
    exit 0
}

try {
    $payload = $raw | ConvertFrom-Json
} catch {
    Write-Output "{}"
    exit 0
}

if ($payload.rootConversationId -and $payload.conversationId -and ($payload.rootConversationId -ne $payload.conversationId)) {
    Write-Output "{}"
    exit 0
}
if ([int]($payload.invocationNum) -ne 0) {
    Write-Output "{}"
    exit 0
}

$isRu = ($env:AGY_CTX_LANG -and $env:AGY_CTX_LANG.ToLower().StartsWith("ru"))

function Get-ContextLimit([string]$model) {
    $low = if ($model) { $model.ToLower() } else { "" }
    if ($low -match "gemini-4-(neon|carbon|hydrogen|argon)") { return 512000 }
    if ($low -match "gemini-3") { return 1000000 }
    if ($low -match "claude") { return 200000 }
    return 512000
}

function Format-K([int]$n) {
    if ($n -ge 1000000 -and ($n % 1000000) -eq 0) { return "$([int]($n / 1000000))M" }
    if ($n -ge 1000) { return "$([int][Math]::Round($n / 1000.0))K" }
    return "$n"
}

$tpath = [string]$payload.transcriptPath
if (-not $tpath -or -not (Test-Path -LiteralPath $tpath)) {
    Write-Output "{}"
    exit 0
}

$prevCache = $null
$last = $null
foreach ($line in [System.IO.File]::ReadLines($tpath, [System.Text.Encoding]::UTF8)) {
    if ($line -notlike '*"PLANNER_RESPONSE"*') { continue }
    try {
        $obj = $line | ConvertFrom-Json
        if ($obj.type -eq "PLANNER_RESPONSE" -and $null -ne $obj.input_tokens) {
            if ($null -ne $last) {
                $prevCache = [int]($last.cache_read_tokens)
            }
            $last = $obj
        }
    } catch {}
}

if ($null -eq $last) {
    Write-Output "{}"
    exit 0
}

$inp = [int]($last.input_tokens)
$cache = [int]($last.cache_read_tokens)
$used = $inp + $cache
$model = if ($last.model) { [string]$last.model } else { [string]$payload.modelName }
$limit = Get-ContextLimit $model
$pct = if ($limit -gt 0) { [Math]::Round(($used / [double]$limit) * 100.0) } else { 0 }
$cachePct = if ($used -gt 0) { [Math]::Round(($cache / [double]$used) * 100.0) } else { 0 }
$cacheLbl = if ($isRu) { "кэш" } else { "cache" }

$lines = New-Object System.Collections.Generic.List[string]
$lines.Add("→ $(Format-K $used) / $(Format-K $limit) ($pct%) · $cacheLbl $cachePct%")

if ($null -ne $prevCache -and $prevCache -ge 10000 -and ($cache -eq 0 -or $cache -lt ($prevCache * 0.5))) {
    $lines.Add("⚠️ cache drop $(Format-K $prevCache)→$(Format-K $cache)")
}

$md = ($lines -join "`n")
$out = @{
    injectSteps = @(
        @{
            systemMessage = @{
                systemMessage = ""
                metadata = @{
                    user_markdown = $md
                }
            }
        }
    )
}

Write-Output ($out | ConvertTo-Json -Depth 6 -Compress)
