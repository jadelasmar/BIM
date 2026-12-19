# Quotation import for production (deploy\import-quotations.ps1), run every few minutes
# by the "BIM Nexus Quotation Import" scheduled task (see docs\Development.md).
#
# It runs `manage.py import_quotations` with the production settings: importing
# backend\run_production.py loads backend\.env.production (database, BIM_IMAP_* values)
# and makes Django skip backend\.env, exactly as the BIMNexus service does. Nothing
# here prints a configured value. The mailbox is read only; no mail is changed.
#
# The import does nothing unless .env.production sets BIM_IMAP_ENABLED=true. Never
# enable it in a development checkout.

$ErrorActionPreference = "Stop"
$RepoRoot  = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$PythonExe = Join-Path $RepoRoot ".venv\Scripts\python.exe"
$LogDir    = Join-Path $RepoRoot "backend\backups"
$LogFile   = Join-Path $LogDir "quotation-import.log"

if (-not (Test-Path -LiteralPath $PythonExe)) { Write-Error "python not found at $PythonExe"; exit 1 }
if (-not (Test-Path -LiteralPath $LogDir)) { New-Item -ItemType Directory -Force -Path $LogDir | Out-Null }

Set-Location (Join-Path $RepoRoot "backend")
$code = "import run_production, django; django.setup(); from django.core.management import call_command; call_command('import_quotations')"
# Windows PowerShell turns a native program's stderr lines into errors; with "Stop"
# the first warning would end the script.
$ErrorActionPreference = "Continue"
$output = & $PythonExe -c $code 2>&1
$status = $LASTEXITCODE
$stamp = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
$level = if ($status -eq 0) { "OK" } else { "FAILED" }
foreach ($line in $output) {
    # run_production warns about the email backend on every start; keep the log to the import.
    if ("$line" -match "no real email backend") { continue }
    Add-Content -LiteralPath $LogFile -Value "$stamp $level $line"
}
exit $status
