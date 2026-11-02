param([ValidateSet('start', 'stop', 'status')][string]$Action = 'status')
$ErrorActionPreference = 'Stop'
$projectRoot = $PSScriptRoot
$entry = Join-Path $projectRoot 'server\server.mjs'
$hash = [System.Security.Cryptography.SHA256]::Create()
try { $projectKey = ([BitConverter]::ToString($hash.ComputeHash([Text.Encoding]::UTF8.GetBytes($projectRoot.ToLowerInvariant())))).Replace('-', '').Substring(0, 16) }
finally { $hash.Dispose() }
$stateDirectory = Join-Path $env:LOCALAPPDATA "SPE-DRH\server-control\$projectKey"
$stateFile = Join-Path $stateDirectory 'process.json'
$mutex = New-Object System.Threading.Mutex($false, "Local\SPE-DRH-$projectKey")
$locked = $false

function Get-OwnedProcess {
    if (-not (Test-Path -LiteralPath $stateFile)) { return $null }
    $saved = Get-Content -LiteralPath $stateFile -Raw | ConvertFrom-Json
    $candidate = Get-CimInstance Win32_Process -Filter "ProcessId=$([int]$saved.processId)"
    if (-not $candidate) { return $null }
    if ($candidate.Name -ne 'node.exe' -or
        $candidate.CreationDate.ToUniversalTime().Ticks.ToString() -ne $saved.createdTicks -or
        $candidate.CommandLine.IndexOf(('"' + $entry + '"'), [StringComparison]::OrdinalIgnoreCase) -lt 0) {
        throw 'Saved process identity does not match this portal. No process was stopped.'
    }
    return $candidate
}

try {
    $locked = $mutex.WaitOne(0)
    if (-not $locked) { throw 'Another start/stop command is in progress. Try again shortly.' }
    $owned = Get-OwnedProcess
    if ($Action -eq 'status') {
        if ($owned) { Write-Output "Running (PID $($owned.ProcessId))." } else { Write-Output 'Stopped.' }
    } elseif ($Action -eq 'stop') {
        if ($owned) {
            Stop-Process -Id $owned.ProcessId -ErrorAction Stop
            Wait-Process -Id $owned.ProcessId -Timeout 10 -ErrorAction SilentlyContinue
            Write-Output 'Stopped the portal. Database records are preserved.'
        } else { Write-Output 'Portal is already stopped.' }
        if (Test-Path -LiteralPath $stateFile) { Remove-Item -LiteralPath $stateFile }
    } elseif ($owned) {
        Write-Output "Portal is already running (PID $($owned.ProcessId))."
    } else {
        $node = (Get-Command node.exe -ErrorAction Stop).Source
        $envFile = Join-Path $projectRoot '.env'
        $envArgument = '--env-file-if-exists="' + $envFile + '"'
        # Read only binding configuration, never database credentials.
        $bindingText = & $node "--env-file-if-exists=$envFile" -p 'JSON.stringify([process.env.HOST,process.env.PORT])' 2>$null
        if ($LASTEXITCODE -ne 0) { throw 'Cannot read server binding. Check Node and the local .env file.' }
        $binding = $bindingText | ConvertFrom-Json
        $portalHost = if ($binding[0]) { [string]$binding[0] } else { '127.0.0.1' }
        $portText = if ($binding[1]) { [string]$binding[1] } else { '3000' }
        if ($portText -notmatch '^\d+$') { throw 'Invalid portal port.' }
        if ($portalHost -notmatch '^(127\.\d{1,3}\.\d{1,3}\.\d{1,3}|::1)$') { throw 'Only loopback bindings are supported.' }
        $portalPort = [int]$portText
        $urlHost = if ($portalHost -eq '::1') { '[::1]' } else { $portalHost }
        $portalUrl = "http://${urlHost}:$portalPort/"
        if ($portalPort -lt 1 -or $portalPort -gt 65535) { throw 'Invalid portal port.' }
        if (Get-NetTCPConnection -State Listen -LocalPort $portalPort -ErrorAction SilentlyContinue) {
            throw "Port $portalPort is already occupied. If started with npm, stop it using Ctrl+C in that terminal. No process was stopped."
        }
        New-Item -ItemType Directory -Path $stateDirectory -Force | Out-Null
        $child = Start-Process -FilePath $node -ArgumentList @($envArgument, ('"' + $entry + '"')) -WorkingDirectory $projectRoot -WindowStyle Hidden -RedirectStandardOutput (Join-Path $stateDirectory 'server.out.log') -RedirectStandardError (Join-Path $stateDirectory 'server.err.log') -PassThru
        $identity = Get-CimInstance Win32_Process -Filter "ProcessId=$($child.Id)"
        if (-not $identity) { throw "Server exited. Check logs in $stateDirectory" }
        @{ processId = $child.Id; createdTicks = $identity.CreationDate.ToUniversalTime().Ticks.ToString() } | ConvertTo-Json | Set-Content -LiteralPath $stateFile -Encoding UTF8
        $ready = $false
        for ($attempt = 0; $attempt -lt 30; $attempt++) {
            $child.Refresh()
            if ($child.HasExited) { break }
            try {
                $responding = (Invoke-WebRequest -UseBasicParsing -Uri ($portalUrl + 'health/ready') -TimeoutSec 1).StatusCode -eq 200
                $listener = Get-NetTCPConnection -State Listen -LocalPort $portalPort -ErrorAction SilentlyContinue | Where-Object { $_.OwningProcess -eq $child.Id }
                $ready = $responding -and [bool]$listener
            } catch { }
            if ($ready) { break }
            Start-Sleep -Milliseconds 500
        }
        if (-not $ready) {
            $failed = Get-OwnedProcess
            if ($failed) { Stop-Process -Id $failed.ProcessId }
            Remove-Item -LiteralPath $stateFile -ErrorAction SilentlyContinue
            throw "Server did not become ready. Check database configuration/migrations and logs in $stateDirectory"
        }
        Write-Output "Started: $portalUrl (PID $($child.Id))."
    }
} catch {
    if ($child -and -not $ready) {
        try { $child.Refresh(); if (-not $child.HasExited) { $child.Kill() } } catch { }
    }
    Write-Error $_.Exception.Message -ErrorAction Continue
    exit 1
} finally {
    if ($locked) { $mutex.ReleaseMutex() }
    $mutex.Dispose()
}
