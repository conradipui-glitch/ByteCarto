# ByteCarto only: compile the bundled collector, no elevation or policy changes.
$ErrorActionPreference = 'Stop'
try {
    $source = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'WindowsMetadata.cs') -Raw
    Add-Type -TypeDefinition $source
    $code = [ByteCartoWindowsMetadata]::Run($env:BYTECARTO_SCAN_ROOT, [int]$env:BYTECARTO_MAX_ENTRIES, [int]$env:BYTECARTO_MAX_DEPTH)
    exit $code
} catch {
    [Console]::WriteLine("E`thelper-failed")
    exit 2
}
