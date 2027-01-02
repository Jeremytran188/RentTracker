param(
    [string]$Supabase = "supabase",
    [string]$VerifyFile,
    [switch]$BeforeSharingMigration,
    # Skip if a verified snapshot is newer than this. Lets the scheduled task check hourly.
    [double]$MinHoursSinceLast = 0
)
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Security
$project = "onvhriqsglthlzmtpuqd"
$scope = [Security.Cryptography.DataProtectionScope]::CurrentUser
$directory = Join-Path $env:LOCALAPPDATA "RentTracker\Backups\$project"

if ($VerifyFile) {
    $path = (Resolve-Path -LiteralPath $VerifyFile).Path
} else {
    if ($MinHoursSinceLast -gt 0) {
        $last = Get-ChildItem -LiteralPath $directory -Filter "*.dpapi" -File -ErrorAction SilentlyContinue |
            Sort-Object LastWriteTimeUtc | Select-Object -Last 1
        if ($last -and $last.LastWriteTimeUtc -gt [DateTime]::UtcNow.AddHours(-$MinHoursSinceLast)) {
            Write-Output "Skipped. Recent backup: $($last.FullName)"
            exit 0
        }
    }
    $query = Join-Path $PSScriptRoot "snapshot.sql"
    if ($BeforeSharingMigration) {
        $query = Join-Path $PSScriptRoot "snapshot-before-sharing.sql"
    }
    $output = & $Supabase db query "--remote=$project" --read-only --file $query --output json
    if ($LASTEXITCODE -ne 0) { throw "Snapshot query failed" }
    # Extract just the base64 payload. CLI output may contain a result envelope.
    $payload = [regex]::Matches(($output -join ""), '"snapshot"\s*:\s*"([A-Za-z0-9+/=]+)"')
    if ($payload.Count -ne 1) { throw "Missing or ambiguous snapshot" }
    $bytes = [Convert]::FromBase64String($payload[0].Groups[1].Value)
    $encrypted = [Security.Cryptography.ProtectedData]::Protect($bytes, $null, $scope)
    [void][IO.Directory]::CreateDirectory($directory)
    $path = Join-Path $directory ("renttracker-" + [DateTime]::UtcNow.ToString("yyyyMMddTHHmmssfffZ") + ".dpapi")
    [IO.File]::WriteAllBytes($path, $encrypted)
}

try {
    $plain = [Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($path), $null, $scope)
    [Convert]::ToBase64String($plain) | node (Join-Path $PSScriptRoot "restore-check.mjs")
    if ($LASTEXITCODE -ne 0) { throw "Restore verification failed" }
} catch {
    # Keep the file for investigation, but never count it as a recent backup.
    if (-not $VerifyFile) { Move-Item -LiteralPath $path -Destination "$path.unverified" }
    throw
}
Write-Output "Verified $path"
