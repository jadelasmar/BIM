# Erases mistaken issue / delivery / repair records (with the units only they touched, and optionally
# their employee) from production.
# Lives in the repo at deploy\remove-test-records.ps1; run it from the production checkout AFTER deploy.bat.
#
#   .\deploy\remove-test-records.ps1 -Records ISS-2026-0002,DLV-2026-0029,RPR-2026-0002 -Employee "Moulin Mansourieh"           lists only
#   .\deploy\remove-test-records.ps1 -Records ISS-2026-0002,DLV-2026-0029,RPR-2026-0002 -Employee "Moulin Mansourieh" -Apply     backs up, then deletes
#
# The command refuses, deleting nothing, if a unit has any history besides its manual add and the
# named records, if a unit is on another record, or if the employee is used anywhere else. -Apply makes a
# verified online backup first (backend\backups\db_prod_preremove_*.sqlite3). The service is not stopped.

param(
    [Parameter(Mandatory = $true)][string[]]$Records,
    [string]$Employee = "",
    [switch]$Apply
)

$ErrorActionPreference = "Stop"
$RepoRoot  = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$PythonExe = Join-Path $RepoRoot ".venv\Scripts\python.exe"
$DbFile    = Join-Path $RepoRoot "db_prod.sqlite3"
$BackupDir = Join-Path $RepoRoot "backend\backups"

function Fail($msg) {
    Write-Host ""
    Write-Host "REMOVE FAILED: $msg" -ForegroundColor Red
    exit 1
}

if (-not (Test-Path -LiteralPath $PythonExe)) { Fail "python not found at $PythonExe" }
if (-not (Test-Path -LiteralPath $DbFile)) { Fail "db_prod.sqlite3 not found at $DbFile (run this from the production checkout)" }

Set-Location (Join-Path $RepoRoot "backend")
$env:DJANGO_DB_NAME = "db_prod.sqlite3"

$arguments = @("manage.py", "remove_test_records") + $Records
if ($Employee) { $arguments += @("--employee", $Employee) }

# Always list first: a refusal here stops before anything is written.
Write-Host "--- what would be deleted ---"
& $PythonExe @arguments
if ($LASTEXITCODE -ne 0) { Fail "the command refused (see above). Nothing was changed." }

if (-not $Apply) {
    Write-Host "`nNothing deleted. Check the list, then add -Apply."
    exit 0
}

if (-not (Test-Path -LiteralPath $BackupDir)) { New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null }
$backup = Join-Path $BackupDir ("db_prod_preremove_{0}.sqlite3" -f (Get-Date -Format "yyyyMMdd_HHmmss"))
$backupScript = "import sqlite3,sys; s=sqlite3.connect(sys.argv[1]); d=sqlite3.connect(sys.argv[2]); s.backup(d); r=d.execute('PRAGMA integrity_check').fetchone()[0]; d.close(); s.close(); sys.exit(0 if r == 'ok' else 1)"
& $PythonExe -c $backupScript $DbFile $backup
if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $backup) -or (Get-Item -LiteralPath $backup).Length -eq 0) {
    if (Test-Path -LiteralPath $backup) { Move-Item -LiteralPath $backup "$backup.failed" -Force }
    Fail "could not make a valid backup of db_prod.sqlite3. Nothing was changed."
}
Write-Host "`nBackup created and verified: $backup"

Write-Host "`n--- deleting ---"
& $PythonExe @arguments --apply
if ($LASTEXITCODE -ne 0) { Fail "the delete failed. It runs as one transaction, so nothing was written. Backup: $backup" }

Write-Host "`nDone. Backup before the removal: $backup"
exit 0
