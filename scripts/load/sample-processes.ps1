param(
  [Parameter(Mandatory = $true)][int]$PortalId,
  [int]$MySqlId = 0,
  [int]$MySqlPort = 0,
  [Parameter(Mandatory = $true)][string]$StopFile,
  [Parameter(Mandatory = $true)][string]$OutputFile
)
$ErrorActionPreference = 'Stop'
$existingWordIds = @(Get-Process -Name WINWORD -ErrorAction SilentlyContinue | ForEach-Object { $_.Id })
$databaseListenerVerified = $false
if ($MySqlPort -gt 1024 -and $MySqlPort -ne 3306) {
  $listener = Get-NetTCPConnection -LocalPort $MySqlPort -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($listener) {
    $candidate = Get-Process -Id $listener.OwningProcess -ErrorAction SilentlyContinue
    if ($candidate.ProcessName -eq 'mysqld') { $MySqlId = $candidate.Id; $databaseListenerVerified = $true }
  }
}
$watch = [System.Diagnostics.Stopwatch]::StartNew()
$cpuByProcess = @{}
$peakPortal = 0L
$peakDatabase = 0L
$peakWord = 0L
$peakWordCount = 0
$samples = 0
while (!(Test-Path -LiteralPath $StopFile) -and $watch.Elapsed.TotalSeconds -lt 900) {
  $portal = Get-Process -Id $PortalId -ErrorAction SilentlyContinue
  if (!$portal) { break }
  $database = if ($MySqlId -gt 0) { Get-Process -Id $MySqlId -ErrorAction SilentlyContinue } else { $null }
  $words = @(Get-Process -Name WINWORD -ErrorAction SilentlyContinue | Where-Object { $_.Id -notin $existingWordIds })
  $peakPortal = [Math]::Max($peakPortal, [long]$portal.WorkingSet64)
  if ($database) { $peakDatabase = [Math]::Max($peakDatabase, [long]$database.WorkingSet64) }
  $wordMemory = 0L
  foreach ($word in $words) {
    $wordMemory += $word.WorkingSet64
    $cpuByProcess[[string]$word.Id] = [double]$word.CPU
  }
  $peakWord = [Math]::Max($peakWord, $wordMemory)
  $peakWordCount = [Math]::Max($peakWordCount, $words.Count)
  $samples++
  Start-Sleep -Milliseconds 250
}
$cpuTotal = 0.0
foreach ($value in $cpuByProcess.Values) { $cpuTotal += $value }
@{
  intervalMs = 250
  samples = $samples
  elapsedSeconds = [Math]::Round($watch.Elapsed.TotalSeconds, 1)
  excludedPreexistingWordProcesses = $existingWordIds.Count
  observedNewWordProcesses = $cpuByProcess.Count
  peakConcurrentNewWordProcesses = $peakWordCount
  peakPortalWorkingSetMiB = [Math]::Round($peakPortal / 1MB, 1)
  peakDatabaseWorkingSetMiB = if ($databaseListenerVerified) { [Math]::Round($peakDatabase / 1MB, 1) } else { $null }
  databaseListenerVerified = $databaseListenerVerified
  peakNewWordWorkingSetMiB = [Math]::Round($peakWord / 1MB, 1)
  sampledNewWordCpuSeconds = [Math]::Round($cpuTotal, 1)
  caveat = '250ms sampling can miss short-lived processes or final CPU increments; new unrelated Word processes cannot be distinguished'
} | ConvertTo-Json | Set-Content -LiteralPath $OutputFile -Encoding UTF8
