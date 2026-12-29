# Launch Windows Google Chrome with remote debugging enabled and an isolated
# user-data-dir so the chrome-devtools MCP can attach via http://127.0.0.1:9222.

#Requires -Version 5.1
$ErrorActionPreference = 'Stop'

$port = 9222
$endpoint = "http://127.0.0.1:$port/json/version"

function Test-DebugPort {
    try {
        Invoke-RestMethod -Uri $endpoint -TimeoutSec 2 | Out-Null
        return $true
    } catch {
        return $false
    }
}

if (Test-DebugPort) {
    Write-Host "Chrome debug port $port already responding. Not relaunching."
    exit 0
}

$chrome = Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe'
if (-not (Test-Path $chrome)) {
    throw "Google Chrome was not found at $chrome."
}

# Isolated profile so cookies and tokens stay separate from everyday Chrome use.
$profileDir = Join-Path $env:LOCALAPPDATA 'chrome-debug-profile'
New-Item -ItemType Directory -Force -Path $profileDir | Out-Null

Start-Process -FilePath $chrome -ArgumentList @(
    "--remote-debugging-port=$port"
    "--user-data-dir=`"$profileDir`""
)

Write-Host "Launched Chrome (port $port). Waiting for CDP..."
for ($attempt = 0; $attempt -lt 30; $attempt++) {
    if (Test-DebugPort) {
        Write-Host 'Chrome debug port is ready.'
        exit 0
    }
    Start-Sleep -Milliseconds 500
}

[Console]::Error.WriteLine('Chrome launched but debug port did not respond within 15s.')
exit 1
