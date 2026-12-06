"""One-time import of clients from a Tasklogger company export (CSV).

plan_import() decides what each row does and writes nothing; apply_plan()
carries the plan out. A row that could mean more than one thing is reported as
ambiguous and left alone, never guessed. Running the same file twice changes
nothing the second time: everything the first run wrote is found by Client ID.

A row's client is named by "company", or by "business_name" when the company is
blank or shared by several rows (one row per outlet). "company" becomes the
client's Group. On a client that already exists the import only fills the Client
ID, Silverlight and Group: it never renames, closes, blacklists or deactivates.
"""

import csv
import unicodedata
from collections import Counter, defaultdict
from difflib import SequenceMatcher
from itertools import combinations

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
# Markers an existing client is never given by the import: only reported.
NOT_APPLIED = (("is_closed", "closed company"), ("is_blacklisted", "blacklisted company"))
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


def _unreadable(row):
    if len(row["client_id"]) > Client._meta.get_field("client_code").max_length:
        return "Client ID is too long"
    for _field, column in MARKER_COLUMNS:
        if row[column].casefold() not in _TRUE | _FALSE:
            return f"unreadable value in {column}"
    return ""


def _markers(row):
    return {field: row[column].casefold() in _TRUE for field, column in MARKER_COLUMNS}


def company_groups(rows):
    """{normalized company: (spelling to use as Group, number of rows)}. One
    company spelled several ways gets its most common spelling."""
    spellings = defaultdict(Counter)
    for row in rows:
        if row["company"]:
            spellings[normalize_name(row["company"])][row["company"]] += 1
    return {
        key: (counter.most_common(1)[0][0], sum(counter.values()))
        for key, counter in spellings.items()
    }


def _client_name(row, companies):
    """(name, column it came from). Decided from the whole file, so a second run
    names every row the same way."""
    if row["company"] and companies[normalize_name(row["company"])][1] == 1:
        return row["company"], "company"
    return row["business_name"], "business_name"


def _group_of(row, companies):
    return companies[normalize_name(row["company"])][0] if row["company"] else ""


def plan_import(rows):
    """What each row would do. Writes nothing."""
    clients = list(Client.objects.order_by("name"))
    by_code = {client.client_code.casefold(): client for client in clients if client.client_code}
    by_name = defaultdict(list)
    for client in clients:
        by_name[normalize_name(client.name)].append(client)

    companies = company_groups(rows)
    names = {row["line"]: _client_name(row, companies) for row in rows}
    name_count = Counter(normalize_name(name) for name, _source in names.values() if name)
    code_count = Counter(row["client_id"].casefold() for row in rows if row["client_id"])
    max_name = Client._meta.get_field("name").max_length

    plan = {"create": [], "match": [], "skipped": [], "ambiguous": []}
    for row in rows:
        code = row["client_id"].casefold()
        name, source = names[row["line"]]
        if code and code_count[code] > 1:
            plan["ambiguous"].append((row, f"Client ID {row['client_id']} appears on {code_count[code]} rows"))
            continue
        if _unreadable(row):
            plan["skipped"].append((row, _unreadable(row)))
            continue
        if code in by_code:
            plan["match"].append((row, by_code[code], "Client ID"))
            continue
        if not name or len(name) > max_name:
            plan["skipped"].append((row, "name is too long" if name else "no usable name"))
            continue
        key = normalize_name(name)
        candidates = by_name.get(key, [])
        if len(candidates) > 1:
            existing = ", ".join(client.name for client in candidates)
            plan["ambiguous"].append((row, f"name matches {len(candidates)} existing clients: {existing}"))
        elif candidates and candidates[0].client_code:
            client = candidates[0]
            plan["ambiguous"].append(
                (row, f"name matches {client.name}, which already has Client ID {client.client_code}")
            )
        elif name_count[key] > 1:
            existing = f", and matches the existing client {candidates[0].name}" if candidates else ""
            plan["ambiguous"].append((row, f"{name_count[key]} rows would be named {name}{existing}"))
        elif candidates:
            plan["match"].append((row, candidates[0], "name"))
        else:
            business = row["business_name"]
            values = {
                "name": name,
                "client_code": row["client_id"],
                "group": _group_of(row, companies),
                "notes": business if business and business.casefold() != name.casefold() else "",
                **_markers(row),
            }
            plan["create"].append((row, values, source))

    matches, not_applied = [], []
    for row, client, how in plan["match"]:
        markers = _markers(row)
        changes = {}
        if row["client_id"] and not client.client_code:
            changes["client_code"] = row["client_id"]
        if _group_of(row, companies) and not client.group:
            changes["group"] = _group_of(row, companies)
        if markers["is_silverlight"] and not client.is_silverlight:
            changes["is_silverlight"] = True
        for field, label in NOT_APPLIED:
            if markers[field] and not getattr(client, field):
                not_applied.append((client, row, label))
        matches.append((row, client, changes, how))
    plan["match"] = matches
    plan["not_applied"] = not_applied

    matched = {client.pk for _row, client, _changes, _how in matches}
    plan["unmatched_clients"] = [client for client in clients if client.pk not in matched]
    # An unmatched client named like a company of the file gets that Group only.
    plan["grouped"] = [
        (client, companies[normalize_name(client.name)][0])
        for client in plan["unmatched_clients"]
        if normalize_name(client.name) in companies
    ]
    # Report only, among the clients not already linked by Client ID: nothing is
    # merged or renamed.
    unlinked = [client for client in clients if not client.client_code]
    plan["duplicates"] = possible_duplicates(unlinked)
    created = defaultdict(list)
    for row, values, _source in plan["create"]:
        if row["business_name"]:
            created[normalize_name(row["business_name"])].append(values["name"])
    plan["lookalikes"] = [
        (client, name)
        for client in plan["unmatched_clients"]
        if not client.client_code
        for name in created.get(normalize_name(client.name), [])
    ]
    return plan


def _duplicate_reason(first, second):
    a, b = normalize_name(first), normalize_name(second)
    joined_a, joined_b = a.replace(" ", ""), b.replace(" ", "")
    if joined_a == joined_b:
        return "same letters, different spacing or punctuation"
    words_a, words_b = a.split(), b.split()
    for short, long in ((words_a, words_b), (words_b, words_a)):
        initials = "".join(word[0] for word in long[: len(short[0])])
        if 1 < len(short[0]) <= len(long) and short[0] == initials and short[1:] == long[len(short[0]) :]:
            return "initials of the longer name"
        if len(short) < len(long) and long[: len(short)] == short:
            return "one name starts with the other (may be a branch)"
    if SequenceMatcher(None, joined_a, joined_b).ratio() >= 0.85:
        return "very similar spelling"
    return ""


def possible_duplicates(clients):
    pairs = []
    for first, second in combinations(clients, 2):
        reason = _duplicate_reason(first.name, second.name)
        if reason:
            pairs.append((first.name, second.name, reason))
    return pairs


@transaction.atomic
def apply_plan(plan):
    for _row, values, _source in plan["create"]:
        Client.objects.create(**values)
    for _row, client, changes, _how in plan["match"]:
        if changes:
            update_client(client, changed_by=None, **changes)
    for client, group in plan["grouped"]:
        if not client.group:
            update_client(client, changed_by=None, group=group)


MATCH_LIST_TITLE = "Existing clients matched (client <- Tasklogger row):"


def format_report(plan, rows, applied):
    create, match = plan["create"], plan["match"]
    updated = sum(1 for _row, _client, changes, _how in match if changes)
    codes_filled = sum(1 for _row, _client, changes, _how in match if "client_code" in changes)
    grouped = sum(1 for client, _group in plan["grouped"] if not client.group)
    sources = Counter(source for _row, _values, source in create)
    done = "" if applied else "would be "
    lines = [
        "APPLIED" if applied else "DRY RUN: nothing was written",
        f"Rows in file: {len(rows)}",
        f"Clients {done}created: {len(create)}"
        f" (named from company: {sources['company']}, from business_name: {sources['business_name']})",
        f"Existing clients matched: {len(match)} ({done}changed: {updated})",
        f"Client IDs {done}filled on existing clients: {codes_filled}",
        f"Existing clients with no match: {len(plan['unmatched_clients'])}",
        f"Of those, Group only {done}set: {grouped}",
        f"Rows skipped: {len(plan['skipped'])}",
        f"Rows ambiguous (skipped): {len(plan['ambiguous'])}",
        "",
        "Markers (created / on matched rows / in the file):",
    ]
    for field, column in MARKER_COLUMNS:
        label = Client._meta.get_field(field).verbose_name
        created = sum(1 for _row, values, _source in create if values[field])
        matched = sum(1 for row, *_rest in match if _markers(row)[field])
        in_file = sum(1 for row in rows if row[column].casefold() in _TRUE)
        lines.append(f"  {label}: {created} / {matched} / {in_file}")

    lines += ["", MATCH_LIST_TITLE]
    for row, client, changes, how in match:
        fields = ", ".join(
            f"{Client._meta.get_field(field).verbose_name}={value}" for field, value in changes.items()
        )
        lines.append(
            f"  {client.name} <- {row['company'] or row['business_name']} [{row['client_id']}] by {how};"
            f" {fields or 'no change'}"
        )
    lines += ["", "Matched a closed or blacklisted company, not applied:"]
    lines += [
        f"  {client.name} <- {row['business_name'] or row['company']} [{row['client_id']}]:"
        f" matched a {label}, not applied"
        for client, row, label in plan["not_applied"]
    ]
    lines += ["", "Existing clients with no match:"]
    lines += [f"  {client.name}" for client in plan["unmatched_clients"]]
    lines += ["", "Of those, named like a company in the file (Group only):"]
    lines += [
        f"  {client.name}: " + (f"already in group {client.group}" if client.group else f"Group={group}")
        for client, group in plan["grouped"]
    ]
    lines += ["", "Possible duplicates among existing clients (list only, nothing merged or renamed):"]
    lines += [f"  {first} / {second}: {reason}" for first, second, reason in plan["duplicates"]]
    lines += ["", "Existing clients with no match that may be a client being created (list only):"]
    lines += [f"  {client.name} / new client {name}" for client, name in plan["lookalikes"]]

    for key, title in (("skipped", "Skipped rows"), ("ambiguous", "Ambiguous rows")):
        lines += ["", f"{title}:"]
        for row, reason in sorted(plan[key], key=lambda item: (normalize_name(item[0]["company"]), item[0]["line"])):
            lines.append(
                f"  line {row['line']} [{row['client_id']}] {row['company'] or '(blank)'}"
                f" | {row['business_name']}: {reason}"
            )

    lines += ["", "Clients to create:" if not applied else "Clients created:"]
    for _row, values, _source in create:
        group = f" (group {values['group']})" if values["group"] else ""
        lines.append(f"  {values['name']} [{values['client_code']}]{group}")
    return lines
