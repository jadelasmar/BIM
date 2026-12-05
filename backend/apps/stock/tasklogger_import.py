"""One-time import of clients from a Tasklogger company export (CSV).

plan_import() decides what each row does and writes nothing; apply_plan()
carries the plan out. A row that could mean more than one thing is reported as
ambiguous and left alone, never guessed. Running the same file twice changes
nothing the second time: everything the first run wrote is found by Client ID.
"""

import csv
import unicodedata
from collections import defaultdict

from django.db import transaction

from .models import Client
from .services import update_client

REQUIRED_COLUMNS = (
    "client_id",
    "company",
    "business_name",
    "is_silverlight",
    "is_closed",
    "is_black_listed",
)
MARKER_COLUMNS = (
    ("is_silverlight", "is_silverlight"),
    ("is_closed", "is_closed"),
    ("is_blacklisted", "is_black_listed"),
)
_TRUE = {"1", "true"}
_FALSE = {"0", "false", ""}


def normalize_name(name):
    """Case, punctuation and repeated spaces do not make a different company."""
    text = "".join(
        char for char in name.casefold() if unicodedata.category(char)[0] not in ("P", "S")
    )
    return " ".join(text.split()) or " ".join(name.casefold().split())


def read_rows(path):
    with open(path, encoding="utf-8-sig", newline="") as handle:
        reader = csv.DictReader(handle)
        missing = [column for column in REQUIRED_COLUMNS if column not in (reader.fieldnames or [])]
        if missing:
            raise ValueError("The file is missing columns: " + ", ".join(missing))
        rows = []
        for number, raw in enumerate(reader, start=2):
            row = {column: (raw.get(column) or "").strip() for column in REQUIRED_COLUMNS}
            row["line"] = number
            rows.append(row)
        return rows


def _invalid_reason(row):
    if not row["company"]:
        return "no company name"
    if len(row["company"]) > Client._meta.get_field("name").max_length:
        return "company name is too long"
    if len(row["client_id"]) > Client._meta.get_field("client_code").max_length:
        return "Client ID is too long"
    for _field, column in MARKER_COLUMNS:
        if row[column].casefold() not in _TRUE | _FALSE:
            return f"unreadable value in {column}"
    return ""


def _markers(row):
    return {field: row[column].casefold() in _TRUE for field, column in MARKER_COLUMNS}


def plan_import(rows):
    """{"create": [(row, values)], "match": [(row, client, changes, how)],
    "skipped": [(row, reason)], "ambiguous": [(row, reason)],
    "unmatched_clients": [client]}"""
    clients = list(Client.objects.order_by("name"))
    by_code = {client.client_code.casefold(): client for client in clients if client.client_code}
    by_name = defaultdict(list)
    for client in clients:
        by_name[normalize_name(client.name)].append(client)

    plan = {"create": [], "match": [], "skipped": [], "ambiguous": []}
    code_rows = defaultdict(list)
    for row in rows:
        if row["client_id"]:
            code_rows[row["client_id"].casefold()].append(row)

    usable = []
    for row in rows:
        code = row["client_id"].casefold()
        reason = _invalid_reason(row)
        if code and len(code_rows[code]) > 1:
            plan["ambiguous"].append((row, f"Client ID {row['client_id']} appears on {len(code_rows[code])} rows"))
        elif code in by_code:
            # Found by Client ID: the name is not needed, so a blank one is fine.
            if reason and reason != "no company name":
                plan["skipped"].append((row, reason))
            else:
                plan["match"].append((row, by_code[code], "Client ID"))
        elif reason:
            plan["skipped"].append((row, reason))
        else:
            usable.append(row)

    name_rows = defaultdict(list)
    for row in usable:
        name_rows[normalize_name(row["company"])].append(row)

    for row in usable:
        key = normalize_name(row["company"])
        same_name = len(name_rows[key])
        candidates = by_name.get(key, [])
        if len(candidates) > 1:
            names = ", ".join(client.name for client in candidates)
            plan["ambiguous"].append((row, f"name matches {len(candidates)} existing clients: {names}"))
        elif candidates and candidates[0].client_code:
            client = candidates[0]
            plan["ambiguous"].append(
                (row, f"name matches {client.name}, which already has Client ID {client.client_code}")
            )
        elif same_name > 1:
            existing = f", and matches the existing client {candidates[0].name}" if candidates else ""
            plan["ambiguous"].append((row, f"{same_name} rows share this company name{existing}"))
        elif candidates:
            plan["match"].append((row, candidates[0], "name"))
        else:
            business = row["business_name"]
            values = {
                "name": row["company"],
                "client_code": row["client_id"],
                "notes": business if business and business.casefold() != row["company"].casefold() else "",
                **_markers(row),
            }
            plan["create"].append((row, values))

    matches = []
    for row, client, how in plan["match"]:
        changes = {
            field: value for field, value in _markers(row).items() if getattr(client, field) != value
        }
        if row["client_id"] and not client.client_code:
            changes["client_code"] = row["client_id"]
        matches.append((row, client, changes, how))
    plan["match"] = matches

    # An existing client named by an ambiguous row is "no match" too: nothing
    # from the file reached it.
    matched = {client.pk for _row, client, _changes, _how in matches}
    plan["unmatched_clients"] = [client for client in clients if client.pk not in matched]
    return plan


@transaction.atomic
def apply_plan(plan):
    for _row, values in plan["create"]:
        Client.objects.create(**values)
    for _row, client, changes, _how in plan["match"]:
        if changes:
            update_client(client, changed_by=None, **changes)


def format_report(plan, rows, applied):
    create, match = plan["create"], plan["match"]
    updated = sum(1 for _row, _client, changes, _how in match if changes)
    codes_filled = sum(1 for _row, _client, changes, _how in match if "client_code" in changes)
    done = "" if applied else "would be "
    lines = [
        "APPLIED" if applied else "DRY RUN: nothing was written",
        f"Rows in file: {len(rows)}",
        f"Clients {done}created: {len(create)}",
        f"Existing clients matched: {len(match)} ({done}changed: {updated})",
        f"Client IDs {done}filled on existing clients: {codes_filled}",
        f"Existing clients with no match: {len(plan['unmatched_clients'])}",
        f"Rows skipped: {len(plan['skipped'])}",
        f"Rows ambiguous (skipped): {len(plan['ambiguous'])}",
        "",
        "Markers on the rows being created or matched:",
    ]
    for field, column in MARKER_COLUMNS:
        label = Client._meta.get_field(field).verbose_name
        created = sum(1 for _row, values in create if values[field])
        matched = sum(1 for row, *_rest in match if _markers(row)[field])
        in_file = sum(1 for row in rows if row[column].casefold() in _TRUE)
        lines.append(f"  {label}: {created} created, {matched} matched ({in_file} in the file)")

    lines += ["", "Existing clients matched (client <- Tasklogger company):"]
    for row, client, changes, how in match:
        markers = [
            Client._meta.get_field(field).verbose_name for field, value in _markers(row).items() if value
        ]
        lines.append(
            f"  {client.name} <- {row['company'] or '(no company name)'} [{row['client_id']}] by {how}"
            + (f"; {', '.join(markers)}" if markers else "")
            + (f"; changes {', '.join(sorted(changes))}" if changes else "; no change")
        )
    lines += ["", "Existing clients with no match:"]
    lines += [f"  {client.name}" for client in plan["unmatched_clients"]]

    for key, title in (("skipped", "Skipped rows"), ("ambiguous", "Ambiguous rows")):
        lines += ["", f"{title}:"]
        reasons = defaultdict(int)
        for _row, reason in plan[key]:
            reasons[reason.split(":")[0]] += 1
        for row, reason in sorted(plan[key], key=lambda item: (normalize_name(item[0]["company"]), item[0]["line"])):
            lines.append(
                f"  line {row['line']} [{row['client_id']}] {row['company'] or '(blank)'}"
                f" | {row['business_name']}: {reason}"
            )

    lines += ["", "Clients to create:" if not applied else "Clients created:"]
    for _row, values in create:
        lines.append(f"  {values['name']} [{values['client_code']}]")
    return lines
