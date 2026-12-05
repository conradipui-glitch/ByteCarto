param([ValidateSet("places", "pick")][string]$Mode)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
if ($Mode -eq 'places') {
  $items = @()
  foreach ($kind in @('DesktopDirectory','MyDocuments','UserProfile')) {
    $location = [Environment]::GetFolderPath([Environment+SpecialFolder]$kind)
    if ($location -and [IO.Directory]::Exists($location)) {
      $items += [PSCustomObject]@{ id=$kind; path=$location }
    }
  }
  foreach ($drive in [IO.DriveInfo]::GetDrives()) {
    if ($drive.DriveType -eq [IO.DriveType]::Fixed -or $drive.DriveType -eq [IO.DriveType]::Removable) {
      try { if ($drive.IsReady) { $items += [PSCustomObject]@{ id=$drive.Name; path=$drive.RootDirectory.FullName } } } catch {}
    }
  }
  ConvertTo-Json -InputObject @($items) -Compress
} else {
  Add-Type -AssemblyName System.Windows.Forms
  $dialog = New-Object System.Windows.Forms.FolderBrowserDialog
  $dialog.Description = 'ByteCarto: choose a local folder'
  $dialog.ShowNewFolderButton = $false
  try {
    if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
      ConvertTo-Json -InputObject ([PSCustomObject]@{path=$dialog.SelectedPath}) -Compress
    } else { 'null' }
  } finally { $dialog.Dispose() }
}
