param([ValidateSet("places")][string]$Mode)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$items = @()
foreach ($kind in @('UserProfile','LocalApplicationData','ApplicationData')) {
  $location = [Environment]::GetFolderPath([Environment+SpecialFolder]$kind)
  if ($location -and [IO.Directory]::Exists($location)) {
    $items += [PSCustomObject]@{ id=$kind; path=$location; kind='quick' }
  }
}
foreach ($item in @(
  @{id='UserTemp';path=[IO.Path]::GetTempPath()},
  @{id='WindowsTemp';path=(Join-Path $env:SystemRoot 'Temp')}
)) {
  if ($item.path -and [IO.Directory]::Exists($item.path)) {
    $items += [PSCustomObject]@{ id=$item.id; path=$item.path; kind='quick' }
  }
}
foreach ($drive in [IO.DriveInfo]::GetDrives()) {
  if ($drive.DriveType -eq [IO.DriveType]::Fixed -or $drive.DriveType -eq [IO.DriveType]::Removable) {
    try { if ($drive.IsReady) { $items += [PSCustomObject]@{ id=$drive.Name; path=$drive.RootDirectory.FullName; kind='disk' } } } catch {}
  }
}
ConvertTo-Json -InputObject @($items) -Compress
