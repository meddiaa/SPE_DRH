param(
  [Parameter(Mandatory = $true)][ValidateSet('prepare', 'convert', 'cleanup')][string]$Action,
  [Parameter(Mandatory = $true)][string]$JobDirectory,
  [Parameter(Mandatory = $true)][string]$TempRoot,
  [Parameter(Mandatory = $true)][string]$WordPath
)

$ErrorActionPreference = 'Stop'
if ($Action -eq 'convert' -and -not ('WordComBridge' -as [type])) {
  $runtimeBinderPath = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\Microsoft.CSharp.dll'
  if (-not (Test-Path -LiteralPath $runtimeBinderPath -PathType Leaf)) {
    $runtimeBinderPath = Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\Microsoft.CSharp.dll'
  }
  Add-Type -ReferencedAssemblies $runtimeBinderPath -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class WordComBridge {
  public static object OpenReadOnly(object app, string path) {
    dynamic application = app;
    object documents = application.Documents;
    try {
      return ((dynamic)documents).Open(path, false, true, false);
    } finally {
      Marshal.FinalReleaseComObject(documents);
    }
  }
  public static void ExportPdf(object document, string path) {
    dynamic doc = document;
    doc.ExportAsFixedFormat(
      OutputFileName: path, ExportFormat: 17, OpenAfterExport: false, OptimizeFor: 0,
      Range: 0, From: 1, To: 1, Item: 0, IncludeDocProps: false, KeepIRM: false,
      CreateBookmarks: 0, DocStructureTags: true, BitmapMissingFonts: true,
      UseISO19005_1: false, FixedFormatExtClassPtr: Type.Missing);
  }
}
'@
}
$job = [System.IO.Path]::GetFullPath($JobDirectory)
$root = [System.IO.Path]::GetFullPath($TempRoot)
$prefix = 'spe-word-pdf-'
if ([System.IO.Path]::GetDirectoryName($job) -ne $root -or
    -not [System.IO.Path]::GetFileName($job).StartsWith($prefix, [System.StringComparison]::Ordinal)) {
  exit 20
}

if ($Action -eq 'prepare') {
  try {
    $directory = Get-Item -LiteralPath $job -Force
    if (-not $directory.PSIsContainer -or ($directory.Attributes -band [IO.FileAttributes]::ReparsePoint)) { exit 21 }
    $security = New-Object System.Security.AccessControl.DirectorySecurity
    $security.SetAccessRuleProtection($true, $false)
    $inheritance = [System.Security.AccessControl.InheritanceFlags]::ContainerInherit -bor
      [System.Security.AccessControl.InheritanceFlags]::ObjectInherit
    $currentSid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User
    foreach ($sid in @($currentSid, [System.Security.Principal.SecurityIdentifier]::new('S-1-5-18'))) {
      $rule = New-Object System.Security.AccessControl.FileSystemAccessRule(
        $sid, [System.Security.AccessControl.FileSystemRights]::FullControl, $inheritance,
        [System.Security.AccessControl.PropagationFlags]::None, [System.Security.AccessControl.AccessControlType]::Allow)
      [void]$security.AddAccessRule($rule)
    }
    Set-Acl -LiteralPath $job -AclObject $security
    exit 0
  } catch { exit 22 }
}

$marker = Join-Path $job 'word-owner.txt'
if ($Action -eq 'cleanup') {
  try {
    if (-not (Test-Path -LiteralPath $marker -PathType Leaf)) { exit 0 }
    $parts = [System.IO.File]::ReadAllText($marker).Split('|')
    if ($parts.Length -ne 3) { exit 23 }
    $ownedId = 0
    $ownedTicks = 0L
    if (-not [int]::TryParse($parts[0], [ref]$ownedId) -or -not [long]::TryParse($parts[1], [ref]$ownedTicks)) { exit 23 }
    $expectedWord = [System.IO.Path]::GetFullPath($WordPath)
    if ([System.IO.Path]::GetFullPath($parts[2]) -ne $expectedWord) { exit 23 }
    $process = Get-Process -Id $ownedId -ErrorAction SilentlyContinue
    if ($process) {
      $actualPath = $process.Path
      $actualTicks = $process.StartTime.ToUniversalTime().Ticks
      if ($actualPath -and [System.IO.Path]::GetFullPath($actualPath) -eq $expectedWord -and $actualTicks -eq $ownedTicks) {
        Stop-Process -Id $ownedId -Force
      }
    }
    exit 0
  } catch { exit 24 }
}

$word = $null
$wordOptions = $null
$document = $null
$success = $false
$ownsWordProcess = $false
$ownedProcessId = 0
$ownedProcessTicks = 0L
$originalAutomationSecurity = $null
$originalUpdateLinksAtOpen = $null
$knownWordIds = @(Get-Process -Name WINWORD -ErrorAction SilentlyContinue | ForEach-Object { $_.Id })
try {
  if (-not (Test-Path -LiteralPath $WordPath -PathType Leaf)) { exit 30 }
  $inputPath = Join-Path $job 'filled.docx'
  $outputPath = Join-Path $job 'paper.pdf'
  if (-not (Test-Path -LiteralPath $inputPath -PathType Leaf)) { exit 31 }

  $word = New-Object -ComObject Word.Application
  $expectedWordPath = [System.IO.Path]::GetFullPath($WordPath)
  $newWordProcesses = @()
  $processDeadline = [DateTime]::UtcNow.AddSeconds(10)
  do {
    $newWordProcesses = @(Get-Process -Name WINWORD -ErrorAction SilentlyContinue | Where-Object {
      $knownWordIds -notcontains $_.Id -and $_.Path -and
      [System.IO.Path]::GetFullPath($_.Path) -eq $expectedWordPath
    })
    if ($newWordProcesses.Count -gt 0) { break }
    Start-Sleep -Milliseconds 100
  } while ([DateTime]::UtcNow -lt $processDeadline)
  if ($newWordProcesses.Count -ne 1) { exit 38 }
  $wordProcess = $newWordProcesses[0]
  $actualWordPath = [System.IO.Path]::GetFullPath($wordProcess.Path)
  if ($actualWordPath -ne $expectedWordPath) { exit 39 }
  $processId = $wordProcess.Id
  $ownedProcessId = $processId
  $ownedProcessTicks = $wordProcess.StartTime.ToUniversalTime().Ticks
  $ownsWordProcess = $true
  [System.IO.File]::WriteAllText($marker, "$ownedProcessId|$ownedProcessTicks|$actualWordPath",
    [System.Text.Encoding]::ASCII)

  $word.Visible = $false
  $word.DisplayAlerts = 0
  $originalAutomationSecurity = $word.AutomationSecurity
  $wordOptions = $word.Options
  $originalUpdateLinksAtOpen = $wordOptions.UpdateLinksAtOpen
  $word.AutomationSecurity = 3
  $wordOptions.UpdateLinksAtOpen = $false

  $document = [WordComBridge]::OpenReadOnly($word, $inputPath)
  $document.UpdateStylesOnOpen = $false
  [WordComBridge]::ExportPdf($document, $outputPath)
  if (-not (Test-Path -LiteralPath $outputPath -PathType Leaf)) { exit 33 }
  $success = $true
} catch {
  exit 34
} finally {
  if ($document) {
    try { $document.Close(0) } catch { }
    try { [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($document) } catch { }
  }
  if ($word) {
    if ($ownsWordProcess) {
      if ($wordOptions -and $null -ne $originalUpdateLinksAtOpen) { try { $wordOptions.UpdateLinksAtOpen = $originalUpdateLinksAtOpen } catch { } }
      if ($null -ne $originalAutomationSecurity) { try { $word.AutomationSecurity = $originalAutomationSecurity } catch { } }
      if ($wordOptions) {
        try { [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($wordOptions) } catch { }
        $wordOptions = $null
      }
      try { $word.Quit(0) } catch { }
    }
    try { [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($word) } catch { }
  }
  if ($wordOptions) {
    try { [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($wordOptions) } catch { }
  }
  [GC]::Collect()
  [GC]::WaitForPendingFinalizers()
  if ($ownedProcessId -gt 0) {
    try {
      # Export is synchronous and the read-only document has already been closed.
      # Give our private Word instance a short grace period after Quit, then use
      # the existing PID/start-time/executable checks to reap only that instance.
      $deadline = [DateTime]::UtcNow.AddMilliseconds(500)
      do {
        $remaining = Get-Process -Id $ownedProcessId -ErrorAction SilentlyContinue
        if (-not $remaining) { break }
        Start-Sleep -Milliseconds 100
      } while ([DateTime]::UtcNow -lt $deadline)
      if ($remaining -and [System.IO.File]::Exists($marker)) {
        $parts = [System.IO.File]::ReadAllText($marker).Split('|')
        if ($parts.Length -eq 3 -and [int]$parts[0] -eq $ownedProcessId -and
            [long]$parts[1] -eq $ownedProcessTicks -and
            [System.IO.Path]::GetFullPath($remaining.Path) -eq [System.IO.Path]::GetFullPath($WordPath) -and
            $remaining.StartTime.ToUniversalTime().Ticks -eq $ownedProcessTicks) {
          Stop-Process -Id $ownedProcessId -Force
          [void]$remaining.WaitForExit(1000)
        }
      }
    } catch { }
  }
  if ($success) { try { Remove-Item -LiteralPath $marker -Force -ErrorAction SilentlyContinue } catch { } }
}

if ($success) { exit 0 }
exit 35
