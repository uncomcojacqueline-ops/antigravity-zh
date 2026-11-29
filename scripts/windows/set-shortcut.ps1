# Add the debug flag to the Antigravity desktop shortcut (Windows).
#
# Antigravity is an Electron app. Starting it with --remote-debugging-port lets
# this service reach its windows over the DevTools protocol. That flag only
# takes effect when it is part of the launch arguments, so the shortcut is the
# right place to put it.
#
# This script edits shortcut files only. It never touches Antigravity's own
# installation directory, and it keeps a .bak copy of anything it changes.
#
# Usage:
#   powershell -ExecutionPolicy Bypass -File scripts/windows/set-shortcut.ps1
#   powershell -ExecutionPolicy Bypass -File scripts/windows/set-shortcut.ps1 -Port 9333
#   powershell -ExecutionPolicy Bypass -File scripts/windows/set-shortcut.ps1 -Revert

[CmdletBinding()]
param(
  [int]$Port = 9222,
  [switch]$Revert,
  [string[]]$ShortcutPaths
)

$ErrorActionPreference = 'Stop'
$BackupSuffix = '.bak-agy-zh'

if (-not $ShortcutPaths -or $ShortcutPaths.Count -eq 0) {
  $ShortcutPaths = @(
    (Join-Path ([Environment]::GetFolderPath('Desktop')) 'Antigravity.lnk'),
    (Join-Path ([Environment]::GetFolderPath('Programs')) 'Antigravity.lnk')
  )
}

$shell = New-Object -ComObject WScript.Shell
$changed = 0
$missing = 0

foreach ($path in $ShortcutPaths) {
  if (-not (Test-Path -LiteralPath $path)) {
    $missing++
    continue
  }

  $backup = "$path$BackupSuffix"

  if ($Revert) {
    if (Test-Path -LiteralPath $backup) {
      Copy-Item -LiteralPath $backup -Destination $path -Force
      Write-Host "restored  $path"
      $changed++
    } else {
      Write-Host "no backup $path (nothing to revert)"
    }
    continue
  }

  if (-not (Test-Path -LiteralPath $backup)) {
    Copy-Item -LiteralPath $path -Destination $backup -Force
  }

  $shortcut = $shell.CreateShortcut($path)
  $existing = $shortcut.Arguments

  if ($existing -match '--remote-debugging-port=\d+') {
    $updated = $existing -replace '--remote-debugging-port=\d+', "--remote-debugging-port=$Port"
  } else {
    $updated = ("$existing --remote-debugging-port=$Port").Trim()
  }

  if ($updated -ne $existing) {
    $shortcut.Arguments = $updated
    $shortcut.Save()
    Write-Host "updated   $path"
    Write-Host "          arguments: $updated"
    $changed++
  } else {
    Write-Host "unchanged $path"
  }
}

if ($changed -eq 0 -and $missing -gt 0 -and -not $Revert) {
  Write-Warning "No Antigravity shortcut found. Pass -ShortcutPaths with the .lnk you actually use."
}

if (-not $Revert -and $changed -gt 0) {
  Write-Host ''
  Write-Host 'Done. Quit Antigravity completely, then start it again from the shortcut.'
}
