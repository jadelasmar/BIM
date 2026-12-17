# One-time Tasklogger client import for production (lives in the repo at deploy\import-tasklogger.ps1).
# Run it from the production checkout AFTER deploy.bat has brought the code and migrations.
#
#   .\deploy\import-tasklogger.ps1            dry run: reads the reviewed files, writes nothing
#   .\deploy\import-tasklogger.ps1 -Apply     backs up db_prod.sqlite3, applies, then re-checks
#
# It only ever works from the reviewed files in <repo>\imports, never from the raw export alone:
#   tasklogger-lebanon-all-companies.csv   the Tasklogger export (open and closed companies)
#   review-open-companies.csv              approved names / groups / links for the open rows
#   review-existing-clients.csv            confirm_client_id links for existing clients
#   excluded-rows.csv                      test and junk rows left out
#   closed-names.csv                       brand naming rules for closed rows
# All five must exist; the script stops if one is missing. The import refuses to run
# (listing the rows) when the review files are incomplete or contradict each other.
#
# It never stops or restarts the service: SQLite takes the import as one transaction.
# -Apply makes a verified online backup first (backend\backups\db_prod_preimport_*.sqlite3).

param(
    [switch]$Apply
)

$ErrorActionPreference = "Stop"
$RepoRoot  = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$PythonExe = Join-Path $RepoRoot ".venv\Scripts\python.exe"
$DbFile    = Join-Path $RepoRoot "db_prod.sqlite3"
$ImportDir = Join-Path $RepoRoot "imports"
$BackupDir = Join-Path $RepoRoot "backend\backups"
$Source    = Join-Path $ImportDir "tasklogger-lebanon-all-companies.csv"
$Files     = @(
    $Source,
    (Join-Path $ImportDir "review-open-companies.csv"),
    (Join-Path $ImportDir "review-existing-clients.csv"),
    (Join-Path $ImportDir "excluded-rows.csv"),
    (Join-Path $ImportDir "closed-names.csv")
)

function Fail($msg) {
    Write-Host ""
    Write-Host "IMPORT FAILED: $msg" -ForegroundColor Red
    exit 1
}

if (-not (Test-Path -LiteralPath $PythonExe)) { Fail "python not found at $PythonExe" }
if (-not (Test-Path -LiteralPath $DbFile)) { Fail "db_prod.sqlite3 not found at $DbFile (run this from the production checkout)" }
foreach ($file in $Files) {
    if (-not (Test-Path -LiteralPath $file)) { Fail "missing $file. Copy the reviewed files from the development checkout's imports folder first." }
}

Set-Location (Join-Path $RepoRoot "backend")
$env:DJANGO_DB_NAME = "db_prod.sqlite3"

# The code must be deployed and migrated first (the Client ID, markers and Group fields).
& $PythonExe manage.py migrate --check | Out-Null
if ($LASTEXITCODE -ne 0) { Fail "the production database has unapplied migrations. Run deploy.bat first." }

$report = Join-Path $ImportDir $(if ($Apply) { "apply.txt" } else { "dry-run.txt" })

if ($Apply) {
    if (-not (Test-Path -LiteralPath $BackupDir)) { New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null }
    $backup = Join-Path $BackupDir ("db_prod_preimport_{0}.sqlite3" -f (Get-Date -Format "yyyyMMdd_HHmmss"))
    $backupScript = "import sqlite3,sys; s=sqlite3.connect(sys.argv[1]); d=sqlite3.connect(sys.argv[2]); s.backup(d); r=d.execute('PRAGMA integrity_check').fetchone()[0]; d.close(); s.close(); sys.exit(0 if r == 'ok' else 1)"
    & $PythonExe -c $backupScript $DbFile $backup
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $backup) -or (Get-Item -LiteralPath $backup).Length -eq 0) {
        if (Test-Path -LiteralPath $backup) { Move-Item -LiteralPath $backup "$backup.failed" -Force }
        Fail "could not make a valid backup of db_prod.sqlite3. Nothing was changed."
    }
    Write-Host "Backup created and verified: $backup"
}

# A dry run first, always: a refusal here stops before anything is written.
Write-Host "`n--- dry run ---"
& $PythonExe manage.py import_tasklogger_clients $Source --dry-run --report (Join-Path $ImportDir "dry-run.txt")
if ($LASTEXITCODE -ne 0) { Fail "the dry run refused to run (see the list above). Nothing was changed." }

if (-not $Apply) {
    Write-Host "`nDry run only. Full report: $(Join-Path $ImportDir 'dry-run.txt')"
    Write-Host "Check it, then run: .\deploy\import-tasklogger.ps1 -Apply"
    exit 0
}

Write-Host "`n--- apply ---"
& $PythonExe manage.py import_tasklogger_clients $Source --apply --report $report
if ($LASTEXITCODE -ne 0) { Fail "the import failed. It runs as one transaction, so nothing was written. Backup: $backup" }

Write-Host "`n--- rerun: should create 0 and change 0 ---"
$rerunReport = Join-Path $ImportDir "apply-rerun.txt"
& $PythonExe manage.py import_tasklogger_clients $Source --apply --report $rerunReport
if ($LASTEXITCODE -ne 0) { Fail "the rerun failed. The first run was applied; backup: $backup" }

# The rerun must find everything the first run wrote. Anything created or changed means the import is not stable.
$rerunText = Get-Content -LiteralPath $rerunReport -Raw -Encoding UTF8
$created = [regex]::Match($rerunText, "(?m)^Clients created: (\d+)")
$changed = [regex]::Match($rerunText, "\(changed: (\d+)\)")
$grouped = [regex]::Match($rerunText, "(?m)^Unlinked existing clients given a Group: (\d+)")
if (-not ($created.Success -and $changed.Success -and $grouped.Success)) {
    Fail "could not read the totals in $rerunReport, so the rerun check was not done. The import was applied; backup: $backup"
}
if ([int]$created.Groups[1].Value -ne 0 -or [int]$changed.Groups[1].Value -ne 0 -or [int]$grouped.Groups[1].Value -ne 0) {
    Fail ("the rerun was not clean: created {0}, changed {1}, given a Group {2} (all three should be 0). The import was applied and is NOT stable; do not run it again. Look at {3}. Backup: {4}" -f $created.Groups[1].Value, $changed.Groups[1].Value, $grouped.Groups[1].Value, $rerunReport, $backup)
}
Write-Host "Rerun check passed: 0 created, 0 changed." -ForegroundColor Green

Write-Host "`nDone. Full report: $report"
Write-Host "Backup before the import: $backup"
exit 0
