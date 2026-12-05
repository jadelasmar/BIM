# Refresh the development database and media from production's newest daily backup
# (see docs\Development.md, "Refreshing dev data from production").
# It only ever READS from the release checkout; everything it writes is in this one:
#   1. refuse to run while the dev server is listening
#   2. save the current db.sqlite3 to backend\backups\dev\db_dev_*.sqlite3 (newest 5 kept)
#   3. copy the newest db_prod_daily_*.sqlite3 next to db.sqlite3, PRAGMA integrity_check
#      the copy, and only then put it in place of db.sqlite3
#   4. copy production media with robocopy /E (never /MIR)
#   5. migrate the dev database to match this code
#   6. print a summary
#
# The parameters default to the real locations; pass others to test against
# throwaway folders.

param(
    [string]$RepoRoot    = (Split-Path -Parent $PSScriptRoot),
    [string]$ReleaseRoot = "C:\Projects\BIM-Release",
    [string]$PythonExe   = "",
    [int]$DevPort        = 8001,
    [int]$KeepDev        = 5
)

$ErrorActionPreference = "Stop"

function Fail($msg) {
    Write-Host "FAILED: $msg" -ForegroundColor Red
    exit 1
}

function Step($msg) {
    Write-Host ""
    Write-Host "== $msg" -ForegroundColor Cyan
}

# Run the project's python and return its stdout. stderr goes to the console and
# never aborts the script by itself; the caller checks $LASTEXITCODE.
# Python code passed with -c must not contain double quotes (PowerShell 5.1 drops them).
function Invoke-Python {
    $ErrorActionPreference = "Continue"
    & $PythonExe @args
}

$RepoRoot    = [IO.Path]::GetFullPath($RepoRoot).TrimEnd('\')
$ReleaseRoot = [IO.Path]::GetFullPath($ReleaseRoot).TrimEnd('\')

# The release checkout pulls this script too: never let it write there.
foreach ($protected in @($ReleaseRoot, "C:\Projects\BIM-Release")) {
    if (($RepoRoot + '\').StartsWith($protected + '\', [StringComparison]::OrdinalIgnoreCase)) {
        Fail "this is the production checkout ($RepoRoot). Run the script from the development checkout."
    }
}
if (Test-Path -LiteralPath (Join-Path $RepoRoot "db_prod.sqlite3")) {
    Fail "$RepoRoot holds db_prod.sqlite3, so it looks like a production checkout. Nothing was changed."
}

if (-not $PythonExe) { $PythonExe = Join-Path $RepoRoot ".venv\Scripts\python.exe" }
$BackendDir    = Join-Path $RepoRoot "backend"
$DevDb         = Join-Path $RepoRoot "db.sqlite3"
$IncomingDb    = Join-Path $RepoRoot "db_incoming.sqlite3"
$DevBackupDir  = Join-Path $BackendDir "backups\dev"
$MediaDir      = Join-Path $BackendDir "media"
$ProdBackupDir = Join-Path $ReleaseRoot "backend\backups"
$ProdMediaDir  = Join-Path $ReleaseRoot "backend\media"

# 1. The dev database must not be in use.
$listener = Get-NetTCPConnection -State Listen -LocalPort $DevPort -ErrorAction SilentlyContinue | Select-Object -First 1
if ($listener) {
    Fail "the dev server is running on port $DevPort (process $($listener.OwningProcess)). Stop it (Ctrl+C in its terminal), then run this script again. Nothing was changed."
}

if (-not (Test-Path -LiteralPath $PythonExe)) { Fail "python not found at $PythonExe" }
if (-not (Test-Path -LiteralPath (Join-Path $BackendDir "manage.py"))) { Fail "manage.py not found in $BackendDir" }
if (-not (Test-Path -LiteralPath $ProdBackupDir)) { Fail "production backup folder not found: $ProdBackupDir" }

# Newest by the timestamp in the name; *.failed copies are not .sqlite3 files.
$source = Get-ChildItem -LiteralPath $ProdBackupDir -Filter "db_prod_daily_*.sqlite3" |
    Where-Object { $_.Extension -eq ".sqlite3" } |
    Sort-Object Name -Descending |
    Select-Object -First 1
if (-not $source) { Fail "no db_prod_daily_*.sqlite3 backup in $ProdBackupDir" }

$taken = $source.LastWriteTime
if ($source.BaseName -match '(\d{8}_\d{6})$') {
    $taken = [datetime]::ParseExact($Matches[1], "yyyyMMdd_HHmmss", [Globalization.CultureInfo]::InvariantCulture)
}
$age = (Get-Date) - $taken
$ageText = "{0} day(s) {1} hour(s) {2} minute(s)" -f $age.Days, $age.Hours, $age.Minutes

# 2. Save the current dev database (SQLite online backup, then integrity check).
Step "Saving the current dev database"
$saved = $null
if (Test-Path -LiteralPath $DevDb) {
    New-Item -ItemType Directory -Force -Path $DevBackupDir | Out-Null
    $saved = Join-Path $DevBackupDir ("db_dev_{0}.sqlite3" -f (Get-Date -Format "yyyyMMdd_HHmmss"))
    $saveScript = "import sqlite3,sys; s=sqlite3.connect(sys.argv[1]); d=sqlite3.connect(sys.argv[2]); s.backup(d); r=d.execute('PRAGMA integrity_check').fetchone()[0]; d.close(); s.close(); sys.exit(0 if r == 'ok' else 1)"
    Invoke-Python -c $saveScript $DevDb $saved
    if ($LASTEXITCODE -ne 0) { Fail "could not save a valid copy of $DevDb. It was not changed." }
    Write-Host $saved

    # Only this script's own files are ever pruned.
    Get-ChildItem -LiteralPath $DevBackupDir -Filter "db_dev_*.sqlite3" |
        Where-Object { $_.Name -match '^db_dev_\d{8}_\d{6}\.sqlite3$' } |
        Sort-Object Name -Descending |
        Select-Object -Skip $KeepDev |
        ForEach-Object { Remove-Item -LiteralPath $_.FullName -Force }
} else {
    Write-Host "No $DevDb yet, nothing to save."
}

# A leftover journal belongs to the old database and would corrupt the new one.
foreach ($suffix in @("-journal", "-wal", "-shm")) {
    if (Test-Path -LiteralPath "$DevDb$suffix") {
        Fail "$DevDb$suffix exists, so something may still be using the dev database. It was not changed."
    }
}

# 3. Copy, check, then replace.
Step "Copying $($source.Name) (taken $ageText ago)"
Copy-Item -LiteralPath $source.FullName -Destination $IncomingDb -Force
(Get-Item -LiteralPath $IncomingDb).IsReadOnly = $false
$checkScript = "import sqlite3,sys; c=sqlite3.connect(sys.argv[1]); r=c.execute('PRAGMA integrity_check').fetchone()[0]; c.close(); print('integrity_check: ' + r); sys.exit(0 if r == 'ok' else 1)"
Invoke-Python -c $checkScript $IncomingDb | Out-Host
if ($LASTEXITCODE -ne 0) {
    Remove-Item -LiteralPath $IncomingDb -Force
    Fail "the copy of $($source.Name) is not a healthy database. $DevDb was not changed."
}
Move-Item -LiteralPath $IncomingDb -Destination $DevDb -Force

# 4. Media: /E adds and overwrites, never deletes local files (not /MIR).
# Robocopy exit codes 0-7 are success, 8 or more is a failure.
Step "Copying media"
$mediaNote = "skipped (production has no media folder)"
if (Test-Path -LiteralPath $ProdMediaDir) {
    robocopy $ProdMediaDir $MediaDir /E /R:2 /W:2 /NFL /NDL /NP /NJH | Out-Host
    $rc = $LASTEXITCODE
    if ($rc -ge 8) { Fail "copying media failed (robocopy exit code $rc). The database was already replaced; run the script again." }
    $mediaNote = "copied (robocopy exit code $rc)"
}
Write-Host $mediaNote

# 5 and 6 use Django against db.sqlite3, whatever the shell or backend\.env says.
$previousDbName = $env:DJANGO_DB_NAME
$env:DJANGO_DB_NAME = "db.sqlite3"
Push-Location $BackendDir
try {
    Step "Migrating the dev database"
    $migrateOutput = @(Invoke-Python manage.py migrate --noinput --no-color)
    $migrateExit = $LASTEXITCODE
    $migrateOutput | Out-Host
    if ($migrateExit -ne 0) {
        Fail "migrate failed. The dev database is a partly migrated production copy; the previous one is $saved"
    }
    $applied = @($migrateOutput | ForEach-Object { if ($_ -match '^\s*Apply(?:ing)? (\S+?)\.\.\.') { $Matches[1] } })

    $countScript = @'
import os, django
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'bim.settings')
django.setup()
from django.db.models import Count
from apps.stock import models as m

def row(label, value):
    print('  %-24s %6d' % (label, value))

by_status = dict(m.ProductUnit.objects.values_list('status').annotate(n=Count('id')).order_by())
print('Units per status:')
for key, label in m.ProductUnit.STATUS_CHOICES:
    row(str(label), by_status.get(key, 0))
row('All units', m.ProductUnit.objects.count())
print('Master data:')
row('Clients', m.Client.objects.count())
row('Products', m.Product.objects.count())
print('Records:')
for label, model in [
    ('Receiving', m.ReceivingRecord),
    ('Delivery', m.DeliveryRecord),
    ('Reservation', m.ReservationRecord),
    ('Issue', m.IssueRecord),
    ('Repair', m.RepairRecord),
    ('Client return', m.ClientReturnRecord),
    ('Removal', m.RemovalRecord),
    ('Client upgrade', m.ClientUpgradeRecord),
    ('Client request', m.ClientRequest),
]:
    row(label, model.objects.count())
'@
    $counts = @(Invoke-Python -c $countScript)
    if ($LASTEXITCODE -ne 0) { Fail "the database was refreshed and migrated, but counting its rows failed." }
} finally {
    Pop-Location
    $env:DJANGO_DB_NAME = $previousDbName
}

Step "Summary"
Write-Host "Backup used:      $($source.FullName)"
Write-Host "Backup age:       $ageText (taken $($taken.ToString('yyyy-MM-dd HH:mm')))"
if ($saved) {
    Write-Host "Dev backup saved: $saved"
} else {
    Write-Host "Dev backup saved: none (there was no dev database)"
}
Write-Host "Media:            $mediaNote"
$counts | ForEach-Object { Write-Host $_ }
if ($applied.Count -eq 0) {
    Write-Host "Migrations applied: none (the backup already matched the code)"
} else {
    Write-Host "Migrations applied: $($applied.Count)"
    $applied | ForEach-Object { Write-Host "  $_" }
}
Write-Host ""
Write-Host "The dev database now holds real company data. Do not share screenshots of it." -ForegroundColor Yellow
exit 0
