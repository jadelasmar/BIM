"""The Command Center's backup card: what the scheduled backup last reported.

deploy/backup.ps1 appends one line per run to backend/backups/backup.log
("2026-11-30 13:00:12 OK ..." or "... FAILED ..."). Only the last line counts.
Administrators only.
"""

import os
import re
from datetime import datetime, timedelta

from django.conf import settings
from django.utils import timezone

# Backups run at 13:00 and 23:00, so the longest normal gap is 14 hours; the
# extra hour keeps a slow run from raising the row.
BACKUP_MAX_AGE = timedelta(hours=15)
# How much of the end of the log is read; a log line is a few hundred bytes.
TAIL_BYTES = 8192

LOG_LINE = re.compile(r"(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}) (OK|FAILED)\b")


def _last_line(path):
    """The last non-blank line of the file, reading only its end."""
    with open(path, "rb") as log:
        size = log.seek(0, os.SEEK_END)
        log.seek(max(0, size - TAIL_BYTES))
        tail = log.read().decode("utf-8", errors="replace")
    # Add-Content starts a new UTF-8 file with a byte order mark.
    lines = [line.strip() for line in tail.lstrip("﻿").splitlines() if line.strip()]
    return lines[-1] if lines else ""


def _read_status():
    """(value to show, problem or None) for the last backup run."""
    try:
        line = _last_line(settings.BIM_BACKUP_LOG)
    except FileNotFoundError:
        return "No log found", "backup log is missing, so no backup is confirmed"
    except OSError:
        line = ""

    unreadable = "Log unreadable", "backup log could not be read, so no backup is confirmed"
    match = LOG_LINE.match(line)
    if not match:
        return unreadable
    try:
        # The log holds the server's local time.
        logged_at = timezone.make_aware(datetime.strptime(match[1], "%Y-%m-%d %H:%M:%S"))
    except ValueError:
        return unreadable

    level = match[2]
    when = timezone.localtime(logged_at).strftime("%d %b %Y %H:%M")
    value = f"{when}, {level}"
    if level == "FAILED":
        return value, rf"backup run failed on {when} (see backend\backups\backup.log)"
    if timezone.now() - logged_at > BACKUP_MAX_AGE:
        return value, f"backup is overdue: the last successful one was {when}"
    return value, None


def backup_dashboard(user):
    if not (user.is_superuser or user.groups.filter(name="Administrator").exists()):
        return {"section": None, "attention": []}

    value, problem = _read_status()
    tone = "danger" if problem else None
    # No page lists backups, so neither the card nor the row links anywhere.
    attention = []
    if problem:
        attention.append(
            {
                "key": "backup_status",
                "module": "system",
                "count": 1,
                "label": problem,
                "href": None,
                "tone": "danger",
                "icon": "database",
            }
        )
    section = {
        "key": "backups",
        "title": "Backups",
        "icon": "database",
        "tone": "teal",
        "href": None,
        "linkLabel": "",
        "stats": [{"key": "last_backup", "label": "Last backup", "value": value, "href": None, "tone": tone}],
    }
    return {"section": section, "attention": attention}
