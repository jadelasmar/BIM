"""Calendar (.ics, RFC 5545) file for one planned client upgrade, built with the
standard library only. It reads an upgrade record and never changes anything."""

from datetime import datetime, timedelta, timezone as dt_timezone

from django.utils import timezone

# How long a timed event lasts; the app only records when it starts.
EVENT_LENGTH = timedelta(hours=1)
# (trigger relative to the start, wording of the reminder)
ALARMS = (("-P1D", "in 1 day"), ("-PT1H", "in 1 hour"))
_LINE_BYTES = 75


def _text(value):
    """Escapes a TEXT value."""
    value = value.replace("\r\n", "\n").replace("\r", "\n")
    value = "".join(char for char in value if char in "\n\t" or ord(char) >= 32)
    for old, new in (("\\", "\\\\"), (";", "\\;"), (",", "\\,"), ("\n", "\\n")):
        value = value.replace(old, new)
    return value


def _fold(line):
    """Splits a content line into lines of at most 75 bytes, between characters;
    continuation lines start with a space."""
    parts = []
    current = ""
    size = 0
    for char in line:
        width = len(char.encode("utf-8"))
        if size + width > _LINE_BYTES:
            parts.append(current)
            current, size = " ", 1
        current += char
        size += width
    parts.append(current)
    return "\r\n".join(parts)


def _utc(moment):
    return moment.astimezone(dt_timezone.utc).strftime("%Y%m%dT%H%M%SZ")


def _when(upgrade):
    """DTSTART and DTEND: a timed event in UTC, or an all-day event."""
    if upgrade.upgrade_time is None:
        end = upgrade.upgrade_date + timedelta(days=1)
        return (
            f"DTSTART;VALUE=DATE:{upgrade.upgrade_date:%Y%m%d}",
            f"DTEND;VALUE=DATE:{end:%Y%m%d}",
        )
    start = timezone.make_aware(
        datetime.combine(upgrade.upgrade_date, upgrade.upgrade_time),
        timezone.get_default_timezone(),
    )
    return f"DTSTART:{_utc(start)}", f"DTEND:{_utc(start + EVENT_LENGTH)}"


def build_upgrade_event(upgrade, record_url, now=None):
    """The whole file as text. The upgrade must have a planned date."""
    updater = upgrade.updater.number if upgrade.updater else "not set"
    summary = f"Client upgrade: {upgrade.client_name} - updater {updater}"
    planned = upgrade.upgrade_date.isoformat()
    if upgrade.upgrade_time:
        planned = f"{planned} {upgrade.upgrade_time:%H:%M}"
    description = "\n".join(
        (
            f"Client: {upgrade.client_name}",
            f"Updater: {updater}",
            f"Planned: {planned}",
            f"Record: {upgrade.upgrade_number}",
            record_url,
        )
    )
    start, end = _when(upgrade)
    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//BIMPOS//BIM Nexus//EN",
        "CALSCALE:GREGORIAN",
        "METHOD:PUBLISH",
        "BEGIN:VEVENT",
        f"UID:client-upgrade-{upgrade.pk}@bim-nexus",
        f"DTSTAMP:{_utc(now or timezone.now())}",
        start,
        end,
        f"SUMMARY:{_text(summary)}",
        f"DESCRIPTION:{_text(description)}",
        f"URL:{record_url}",
    ]
    for trigger, wording in ALARMS:
        lines += [
            "BEGIN:VALARM",
            "ACTION:DISPLAY",
            f"DESCRIPTION:{_text(f'{summary} ({wording})')}",
            f"TRIGGER:{trigger}",
            "END:VALARM",
        ]
    lines += ["END:VEVENT", "END:VCALENDAR"]
    return "".join(f"{_fold(line)}\r\n" for line in lines)
