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
  [DllImport("gdi32.dll", CharSet = CharSet.Unicode)]
  public static extern int AddFontResourceEx(string path, uint flags, IntPtr reserved);
  [DllImport("gdi32.dll", CharSet = CharSet.Unicode)]
  public static extern bool RemoveFontResourceEx(string path, uint flags, IntPtr reserved);
  public static object OpenReadOnly(object app, string path) {
    dynamic application = app;
    object documents = application.Documents;
    try {
      return ((dynamic)documents).Open(path, false, true, false);
    } finally {
      Marshal.FinalReleaseComObject(documents);
    }
  }
  private static void CopyRangeFont(object sourceObject, object targetObject) {
    dynamic source = sourceObject;
    dynamic target = targetObject;
    if (source.Characters.Count != target.Characters.Count) throw new InvalidOperationException("Header text changed");
    for (int index = 1; index <= source.Characters.Count; index++) {
      target.Characters.Item(index).Font = source.Characters.Item(index).Font;
    }
  }
  public static void CopyLetterheadContext(object sourceObject, object targetObject) {
    dynamic source = sourceObject;
    dynamic target = targetObject;
    dynamic sourceSection = source.Sections.Item(1);
    dynamic targetSection = target.Sections.Item(1);
    dynamic sourceHeader = sourceSection.Headers.Item(2);
    dynamic targetHeader = targetSection.Headers.Item(2);
    dynamic sourceRange = sourceHeader.Range;
    dynamic targetRange = targetHeader.Range;
    if (sourceRange.Paragraphs.Count != targetRange.Paragraphs.Count || sourceHeader.Shapes.Count != targetHeader.Shapes.Count)
      throw new InvalidOperationException("Header layout changed");
    // Copy effective source formatting inside the header only. This prevents
    // the paper's Normal style from replacing the letterhead's original defaults.
    // The input packages are read-only; no body font, margin or wording changes.
    for (int index = 1; index <= sourceRange.Paragraphs.Count; index++) {
      targetRange.Paragraphs.Item(index).Format = sourceRange.Paragraphs.Item(index).Format;
    }
    CopyRangeFont(sourceRange, targetRange);
    for (int index = 1; index <= sourceHeader.Shapes.Count; index++) {
      dynamic shape = sourceHeader.Shapes.Item(index);
      if (shape.Type == 17 && shape.TextFrame.HasText != 0)
        CopyRangeFont(shape.TextFrame.TextRange, targetHeader.Shapes.Item(index).TextFrame.TextRange);
    }
    targetSection.PageSetup.HeaderDistance = sourceSection.PageSetup.HeaderDistance;
  }
  public static void ReplaceLetterhead(object sourceObject, object targetObject) {
    dynamic source = sourceObject;
    dynamic target = targetObject;
    dynamic sourceSection = source.Sections.Item(1);
    dynamic sourceHeader = sourceSection.Headers.Item(1);
    for (int sectionIndex = 1; sectionIndex <= target.Sections.Count; sectionIndex++) {
      dynamic section = target.Sections.Item(sectionIndex);
      section.PageSetup.DifferentFirstPageHeaderFooter = 0;
      section.PageSetup.OddAndEvenPagesHeaderFooter = 0;
      dynamic header = section.Headers.Item(1);
      header.LinkToPrevious = false;
      for (int index = header.Shapes.Count; index >= 1; index--) header.Shapes.Item(index).Delete();
      header.Range.FormattedText = sourceHeader.Range.FormattedText;
      // Word keeps a mandatory end paragraph when replacing a header story.
      // Remove only the redundant paragraph; never trim any source content.
      if ((string)header.Range.Text == (string)sourceHeader.Range.Text + "\r") {
        dynamic redundant = header.Range.Duplicate;
        redundant.Start = redundant.End - 2;
        redundant.End = redundant.End - 1;
        redundant.Delete();
      }
      if (sourceHeader.Range.Paragraphs.Count != header.Range.Paragraphs.Count || sourceHeader.Shapes.Count != header.Shapes.Count)
        throw new InvalidOperationException("Uploaded header layout could not be copied (paragraphs " + sourceHeader.Range.Paragraphs.Count + "/" + header.Range.Paragraphs.Count + ", shapes " + sourceHeader.Shapes.Count + "/" + header.Shapes.Count + ")");
      for (int index = 1; index <= sourceHeader.Range.Paragraphs.Count; index++)
        header.Range.Paragraphs.Item(index).Format = sourceHeader.Range.Paragraphs.Item(index).Format;
      CopyRangeFont(sourceHeader.Range, header.Range);
      for (int index = 1; index <= sourceHeader.Shapes.Count; index++) {
        dynamic shape = sourceHeader.Shapes.Item(index);
        if (shape.Type == 17 && shape.TextFrame.HasText != 0)
          CopyRangeFont(shape.TextFrame.TextRange, header.Shapes.Item(index).TextFrame.TextRange);
      }
      section.PageSetup.HeaderDistance = sourceSection.PageSetup.HeaderDistance;
      section.PageSetup.TopMargin = Math.Max((float)section.PageSetup.TopMargin, (float)sourceSection.PageSetup.TopMargin);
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
$letterheadDocument = $null
$success = $false
$ownsWordProcess = $false
$ownedProcessId = 0
$ownedProcessTicks = 0L
$originalAutomationSecurity = $null
$originalUpdateLinksAtOpen = $null
$loadedFonts = @()
$knownWordIds = @(Get-Process -Name WINWORD -ErrorAction SilentlyContinue | ForEach-Object { $_.Id })
try {
  if (-not (Test-Path -LiteralPath $WordPath -PathType Leaf)) { exit 30 }
  $inputPath = Join-Path $job 'filled.docx'
  $outputPath = Join-Path $job 'paper.pdf'
  if (-not (Test-Path -LiteralPath $inputPath -PathType Leaf)) { exit 31 }

  # Register only the checksum-pinned supplied fonts for this Windows session.
  # Word runs in a separate process, so FR_PRIVATE would not make them available.
  # No font is installed permanently or downloaded; unload after our Word exits.
  $fontRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..\assets\fonts'))
  $fontManifestPath = Join-Path $PSScriptRoot '..\templates\ministry\letterhead.json'
  $fontManifest = Get-Content -LiteralPath $fontManifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
  if ([System.IO.Path]::GetFileName($fontManifest.file) -ne $fontManifest.file) { throw 'Invalid ministry letterhead' }
  $letterheadPath = Join-Path ([System.IO.Path]::GetDirectoryName($fontRoot)) $fontManifest.file
  if ((Get-FileHash -LiteralPath $letterheadPath -Algorithm SHA256).Hash -ne $fontManifest.sha256) { throw 'Ministry letterhead checksum changed' }
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $sourceArchive = $null
  $inputArchive = $null
  $sourceStream = $null
  $inputStream = $null
  $headerHash = [System.Security.Cryptography.SHA256]::Create()
  $copyLetterheadContext = $false
  $uploadedLetterheadPath = Join-Path $job 'letterhead-source.docx'
  $hasUploadedLetterhead = Test-Path -LiteralPath $uploadedLetterheadPath -PathType Leaf
  if ($hasUploadedLetterhead) {
    $uploadedHashPath = Join-Path $job 'letterhead-source.sha256'
    $expectedUploadedHash = [System.IO.File]::ReadAllText($uploadedHashPath).Trim()
    if ($expectedUploadedHash -notmatch '^[a-f0-9]{64}$' -or
        (Get-FileHash -LiteralPath $uploadedLetterheadPath -Algorithm SHA256).Hash -ne $expectedUploadedHash) { throw 'Uploaded letterhead integrity failure' }
  }
  try {
    $sourceArchive = [System.IO.Compression.ZipFile]::OpenRead($letterheadPath)
    $inputArchive = [System.IO.Compression.ZipFile]::OpenRead($inputPath)
    $sourceEntry = $sourceArchive.GetEntry('word/header1.xml')
    $inputEntry = $inputArchive.GetEntry('word/header2.xml')
    if ($sourceEntry -and $inputEntry) {
      $sourceStream = $sourceEntry.Open()
      $inputStream = $inputEntry.Open()
      $copyLetterheadContext = [Convert]::ToBase64String($headerHash.ComputeHash($sourceStream)) -eq
        [Convert]::ToBase64String($headerHash.ComputeHash($inputStream))
    }
  } finally {
    if ($sourceStream) { $sourceStream.Dispose() }
    if ($inputStream) { $inputStream.Dispose() }
    if ($sourceArchive) { $sourceArchive.Dispose() }
    if ($inputArchive) { $inputArchive.Dispose() }
    $headerHash.Dispose()
  }
  foreach ($font in $fontManifest.fonts) {
    if ($font.file -cnotmatch '^[A-Z0-9 .]+\.TTF$') { throw 'Invalid ministry font' }
    $fontPath = Join-Path $fontRoot $font.file
    if ((Get-FileHash -LiteralPath $fontPath -Algorithm SHA256).Hash -ne $font.sha256) { throw 'Ministry font checksum changed' }
    if ([WordComBridge]::AddFontResourceEx($fontPath, 0, [IntPtr]::Zero) -eq 0) { throw 'Ministry font unavailable' }
    $loadedFonts += $fontPath
  }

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
  if ($hasUploadedLetterhead) {
    $letterheadDocument = [WordComBridge]::OpenReadOnly($word, $uploadedLetterheadPath)
    [WordComBridge]::ReplaceLetterhead($letterheadDocument, $document)
    $letterheadDocument.Close(0)
    [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($letterheadDocument)
    $letterheadDocument = $null
  } elseif ($copyLetterheadContext) {
    $letterheadDocument = [WordComBridge]::OpenReadOnly($word, $letterheadPath)
    [WordComBridge]::CopyLetterheadContext($letterheadDocument, $document)
    $letterheadDocument.Close(0)
    [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($letterheadDocument)
    $letterheadDocument = $null
  }
  [WordComBridge]::ExportPdf($document, $outputPath)
  if (-not (Test-Path -LiteralPath $outputPath -PathType Leaf)) { exit 33 }
  $success = $true
} catch {
  exit 34
} finally {
  if ($letterheadDocument) {
    try { $letterheadDocument.Close(0) } catch { }
    try { [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($letterheadDocument) } catch { }
  }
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
  foreach ($fontPath in $loadedFonts) {
    try { [void][WordComBridge]::RemoveFontResourceEx($fontPath, 0, [IntPtr]::Zero) } catch { }
  }
  if ($success) { try { Remove-Item -LiteralPath $marker -Force -ErrorAction SilentlyContinue } catch { } }
}

if ($success) { exit 0 }
exit 35
