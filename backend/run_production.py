"""
Production launcher for BIM Nexus.

Unlike `manage.py runserver` (which loads backend/.env via settings.py),
this script explicitly loads backend/.env.production - with overwrite=True,
so it wins even if the process already has stray DJANGO_* variables set -
before Django is imported. That guarantees the deployed service uses the
production DEBUG/ALLOWED_HOSTS/DB_NAME regardless of what backend/.env
currently contains.

Usage (from backend/):
    python run_production.py
    python run_production.py --check-config

--check-config is the preflight deploy.ps1 runs: it loads .env.production the
same way, applies the same checks and exits 0 (safe to serve) or 1 (with the
reasons), without starting the server or printing any configured value.

Nothing here ever prints a secret or a whole .env.production line: a line that
cannot be read is reported by its line number and key name only, and the
launcher tells Django not to load backend/.env (BIM_SKIP_DOTENV), so a
development .env can never supply production settings.

One-time setup before first deploy - create/migrate the production database
(db_prod.sqlite3) without starting the server. Run from backend/:
    Windows (PowerShell):
        $env:DJANGO_DB_NAME="db_prod.sqlite3"; python manage.py migrate
    Windows (cmd.exe):
        set DJANGO_DB_NAME=db_prod.sqlite3 && python manage.py migrate
"""
import logging
import os
import re
import sys
from pathlib import Path

import environ

from bim.env_flags import parse_debug

BASE_DIR = Path(__file__).resolve().parent
ENV_FILE = BASE_DIR / ".env.production"
CHECK_ONLY = __name__ == "__main__" and "--check-config" in sys.argv[1:]

if not ENV_FILE.exists():
    raise SystemExit(
        f"{ENV_FILE} not found - refusing to start without a production config."
    )

# django-environ logs a line it cannot parse in full, secret included.
logging.getLogger("environ.environ").disabled = True

# The line shape django-environ accepts.
_ENV_LINE = re.compile(r"\A(?:export )?([A-Za-z_0-9]+)=")
_KEY_NAME = re.compile(r"[A-Za-z_][A-Za-z0-9_]*")


def scan_env_file(path):
    """(keys set, warnings) for an env file, from its structure alone.

    A line django-environ would skip is reported by line number and, only when
    the text before the first "=" is a plain key name, that name. The rest of
    the line is never read out."""
    keys, warnings = set(), []
    for number, line in enumerate(path.read_text(encoding="utf8").splitlines(), start=1):
        match = _ENV_LINE.match(line)
        if match:
            keys.add(match.group(1))
        elif line.strip() and not line.lstrip().startswith("#"):
            candidate = line.split("=", 1)[0].strip().removeprefix("export ").strip()
            name = candidate if "=" in line and _KEY_NAME.fullmatch(candidate) else None
            warnings.append(
                f"{path.name} line {number}"
                + (f" (key {name})" if name else "")
                + " is not in KEY=value form and was ignored."
            )
    return keys, warnings


_file_keys, _file_warnings = scan_env_file(ENV_FILE)
for _warning in _file_warnings:
    print(f"WARNING: {_warning}", file=sys.stderr)

environ.Env.read_env(ENV_FILE, overwrite=True)
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "bim.settings")
# Django must not also read backend/.env: whatever .env.production leaves out
# comes from the OS or Django's defaults, never from a development file.
os.environ["BIM_SKIP_DOTENV"] = "1"

# Must match the development default in bim/settings.py.
INSECURE_SECRET_KEY = "django-insecure-*85%i(ofy9ff93u84@&*-6)w$wy0b)9cr7ft^^rya@s=blcwao"


def check_production_config():
    """Return a list of problems that make this config unsafe to serve."""
    problems = []
    secret = os.environ.get("DJANGO_SECRET_KEY", "").strip()
    if not secret:
        problems.append("DJANGO_SECRET_KEY is missing from .env.production.")
    elif secret == INSECURE_SECRET_KEY or secret.startswith("django-insecure-"):
        problems.append("DJANGO_SECRET_KEY is the insecure development default; set a real secret.")
    if "DJANGO_DEBUG" not in _file_keys:
        problems.append("DJANGO_DEBUG is missing from .env.production; add DJANGO_DEBUG=False.")
    else:
        try:
            if parse_debug(os.environ.get("DJANGO_DEBUG")):
                problems.append("DJANGO_DEBUG is true; set DJANGO_DEBUG=False for production.")
        except ValueError as exc:
            problems.append(f"{exc} Set DJANGO_DEBUG=False in .env.production.")
    return problems


_problems = check_production_config()
if _problems:
    raise SystemExit(
        "Refusing to start BIM Nexus in production:\n  - " + "\n  - ".join(_problems)
    )

if CHECK_ONLY:
    # Before the email warning below, which prints a configured value.
    print("Production config check passed.")
    sys.exit(0)

_email_backend = os.environ.get("BIM_EMAIL_BACKEND", "")
if not _email_backend or _email_backend.endswith((".console.EmailBackend", ".dummy.EmailBackend", ".locmem.EmailBackend")):
    print(
        "WARNING: no real email backend configured (BIM_EMAIL_BACKEND="
        f"{_email_backend or 'unset -> console'}). Password-setup emails will be "
        "printed to this log, not delivered. Set BIM_EMAIL_BACKEND/BIM_EMAIL_HOST/... "
        "in .env.production.",
        file=sys.stderr,
    )

if __name__ == "__main__":
    from waitress import serve

    from bim.wsgi import application

    host = os.environ.get("WAITRESS_HOST", "0.0.0.0")
    port = os.environ.get("WAITRESS_PORT", "8000")
    print(f"Starting waitress-serve on {host}:{port} "
          f"(DJANGO_DB_NAME={os.environ.get('DJANGO_DB_NAME')}, "
          f"DJANGO_DEBUG={os.environ.get('DJANGO_DEBUG')})", file=sys.stderr)
    serve(application, host=host, port=int(port))
