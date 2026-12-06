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
import re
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


_SEPARATORS = " -\u2013\u2014,;:|/&#."
_LEGAL_WORDS = {"sal", "sarl", "llc", "fz-llc", "fze", "ltd", "limited", "pvt", "inc", "corp", "co", "company", "offshore"}
_LEGAL_DOTTED = re.compile(r"^(?:s\.a\.?|s\.a\.l\.?|s\.a\.r\.l\.?|l\.l\.c\.?)$", re.IGNORECASE)
_MOF = re.compile(r"\bMOF\b", re.IGNORECASE)


_INNER_LEGAL = re.compile(
    r"(?<![\w.])(?:fz-?llc|fze|l\.?l\.?c\.?|s\.?a\.?r\.?l\.?|s\.?a\.?l\.?)(?![\w'’])", re.IGNORECASE
)
_DASHES = re.compile(r"\s*[-–—]\s*(?:[-–—]\s*)+")


def clean_brand(text):
    """A company or trade name without the legal and tax clutter: everything from
    "MOF#" on goes, then trailing legal suffixes (SAL, SARL, LLC, Co, & Co ...) and
    the separators around them."""
    text = _MOF.split(text, maxsplit=1)[0].strip(_SEPARATORS)
    while True:
        words = text.split()
        if not words:
            return ""
        last = words[-1]
        if last.casefold().strip(".") in _LEGAL_WORDS or _LEGAL_DOTTED.match(last):
            words.pop()
        elif last.casefold() in ("and", "&", "et") and len(words) > 1:
            words.pop()
        elif len(last) > 4 and last.casefold().endswith("sarl"):
            words[-1] = last[:-4]
        else:
            text = _INNER_LEGAL.sub(" ", " ".join(words))
            text = _DASHES.sub(" - ", " ".join(text.split()))
            return text.strip(_SEPARATORS)
        text = " ".join(words).strip(_SEPARATORS)


def clean_branch(text):
    """A branch without legal words at either end ("SARL Abidjan"), or nothing
    when no letter or digit is left."""
    text = clean_brand(text)
    words = text.split()
    while words and (words[0].casefold().strip(".") in _LEGAL_WORDS or _LEGAL_DOTTED.match(words[0])):
        words.pop(0)
    text = " ".join(words).strip(_SEPARATORS)
    return text if any(char.isalnum() for char in text) else ""


def _alnum(text):
    return "".join(char for char in text.casefold() if char.isalnum())


def split_branch(business_name, brand):
    """What follows the brand at the start of business_name, or None when the
    business name does not start with the brand (case, punctuation and spacing
    ignored; the brand must end at a word boundary)."""
    wanted, seen = _alnum(brand), ""
    if not wanted:
        return None
    for index, char in enumerate(business_name):
        if char.isalnum():
            seen += char.casefold()
            if seen == wanted:
                rest = business_name[index + 1 :]
                if rest and rest[0].isalnum():
                    return None
                return rest.strip(_SEPARATORS)
            if not wanted.startswith(seen):
                return None
    return None


def row_names(rows):
    """{line: {"brand", "name", "rule"}}, decided from the whole file so a second
    run names every row the same way. Brand is the cleaned company, spelled the
    way most of its rows spell it. Rules: "branch" (Brand - Branch), "brand"
    (business name is just the brand), "trade" (business name does not start with
    the brand, used as it is), "blank" (no business name: the brand)."""
    spellings = defaultdict(Counter)
    for row in rows:
        brand = clean_brand(row["company"])
        if brand:
            spellings[normalize_name(brand)][brand] += 1
    names = {}
    for row in rows:
        brand = clean_brand(row["company"])
        if brand:
            brand = spellings[normalize_name(brand)].most_common(1)[0][0]
        business = clean_brand(row["business_name"])
        branch = split_branch(business, brand) if brand and business else None
        branch = clean_branch(branch) if branch else branch
        if not business:
            name, rule = brand, "blank"
        elif branch is None:
            name, rule = business, "trade"
        elif branch:
            name, rule = f"{brand} - {branch}", "branch"
        else:
            name, rule = brand, "brand"
        names[row["line"]] = {"brand": brand, "name": name, "rule": rule}
    return names


def plan_import(rows):
    """What each row would do. Writes nothing. A row finds its existing client by
    Client ID, then by its new name, then by its business name, then by its brand;
    the last two only when no other row reaches the same client."""
    clients = list(Client.objects.order_by("name"))
    by_code = {client.client_code.casefold(): client for client in clients if client.client_code}
    by_name = defaultdict(list)
    for client in clients:
        by_name[normalize_name(client.name)].append(client)

    info = row_names(rows)
    code_count = Counter(row["client_id"].casefold() for row in rows if row["client_id"])
    # A Client ID on several rows belongs to the first; the others are only reported.
    seen_codes, repeats = set(), set()
    for row in rows:
        code = row["client_id"].casefold()
        if code and code in seen_codes:
            repeats.add(row["line"])
        seen_codes.add(code)
    imported = [row for row in rows if row["line"] not in repeats]
    name_count = Counter(normalize_name(info[row["line"]]["name"]) for row in imported if info[row["line"]]["name"])
    # Rows still open for each brand: a brand names an existing client only when
    # exactly one open row has it.
    open_brand_rows = Counter(
        normalize_name(info[row["line"]]["brand"])
        for row in imported
        if info[row["line"]]["brand"] and not _markers(row)["is_closed"]
    )
    max_name = Client._meta.get_field("name").max_length

    plan = {"create": [], "match": [], "skipped": [], "ambiguous": [], "fallback_shared": []}
    pending = []
    for row in rows:
        code = row["client_id"].casefold()
        item = info[row["line"]]
        if row["line"] in repeats:
            plan["ambiguous"].append(
                (row, f"Client ID {row['client_id']} appears on {code_count[code]} rows; the first one is imported")
            )
        elif _unreadable(row):
            plan["skipped"].append((row, _unreadable(row)))
        elif code in by_code:
            plan["match"].append((row, by_code[code], "Client ID"))
        elif not item["name"] or len(item["name"]) > max_name:
            plan["skipped"].append((row, "name is too long" if item["name"] else "no usable name"))
        else:
            pending.append(row)

    taken = {client.pk for _row, client, _how in plan["match"]}
    still = []
    for row in pending:
        name = info[row["line"]]["name"]
        key = normalize_name(name)
        candidates = by_name.get(key, [])
        if len(candidates) > 1:
            existing = ", ".join(client.name for client in candidates)
            plan["ambiguous"].append((row, f"name matches {len(candidates)} existing clients: {existing}"))
        elif name_count[key] > 1 or (
            candidates and (candidates[0].client_code or candidates[0].pk in taken)
        ):
            # Another row (or an existing client with its own Client ID) has this
            # name: import it with its Client ID appended.
            unique = f"{name} ({row['client_id']})" if row["client_id"] else ""
            if not unique or len(unique) > max_name:
                plan["ambiguous"].append((row, "name is shared and cannot be told apart"))
            else:
                info[row["line"]] = {**info[row["line"]], "name": unique, "rule": "shared"}
                still.append(row)
        elif candidates:
            taken.add(candidates[0].pk)
            plan["match"].append((row, candidates[0], "name"))
        else:
            still.append(row)

    for how, text_of in (
        ("business_name", lambda row: row["business_name"]),
        ("brand", lambda row: info[row["line"]]["brand"]),
    ):
        # Brand: only a brand with exactly one open row can name an existing client.
        def eligible(row, how=how):
            if how != "brand":
                return True
            item = info[row["line"]]
            return not _markers(row)["is_closed"] and open_brand_rows[normalize_name(item["brand"])] == 1

        claims = defaultdict(list)
        for row in still:
            text = text_of(row)
            for client in by_name.get(normalize_name(text), []) if text and eligible(row) else []:
                if not client.client_code and client.pk not in taken:
                    claims[client.pk].append((row, client))
        rows_claiming = Counter(row["line"] for group in claims.values() for row, _client in group)
        matched_lines = set()
        for group in claims.values():
            client = group[0][1]
            if len(group) > 1:
                plan["fallback_shared"].append((client, len(group), how))
                continue
            row = group[0][0]
            if rows_claiming[row["line"]] > 1:
                plan["ambiguous"].append((row, f"its {how} matches several existing clients"))
            else:
                taken.add(client.pk)
                plan["match"].append((row, client, how))
            matched_lines.add(row["line"])
        still = [row for row in still if row["line"] not in matched_lines]
        ambiguous_lines = {row["line"] for row, _reason in plan["ambiguous"]}
        still = [row for row in still if row["line"] not in ambiguous_lines]

    for row in still:
        item = info[row["line"]]
        business = row["business_name"]
        plan["create"].append(
            (
                row,
                {
                    "name": item["name"],
                    "client_code": row["client_id"],
                    "group": item["brand"],
                    "notes": business
                    if business and normalize_name(business) != normalize_name(item["name"])
                    else "",
                    **_markers(row),
                },
                "no company" if not item["brand"] and item["rule"] == "trade" else item["rule"],
            )
        )

    not_applied = []
    matches = []
    for row, client, how in plan["match"]:
        markers = _markers(row)
        brand = info[row["line"]]["brand"]
        changes = {}
        if row["client_id"] and not client.client_code:
            changes["client_code"] = row["client_id"]
        if brand and not client.group:
            changes["group"] = brand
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
    brands = {}
    for item in info.values():
        if item["brand"]:
            brands[normalize_name(item["brand"])] = item["brand"]
    # An unmatched client named like a brand of the file gets that Group only.
    # Brands that reach an existing client but are not matched: shared, or no single open row.
    shared = {client.pk for client, _count, _how in plan["fallback_shared"]}
    for client in plan["unmatched_clients"]:
        key = normalize_name(client.name)
        if client.pk not in shared and key in brands and not client.client_code:
            plan["fallback_shared"].append(
                (client, sum(1 for item in info.values() if normalize_name(item["brand"]) == key), "brand")
            )
    plan["grouped"] = [
        (client, brands[normalize_name(client.name)])
        for client in plan["unmatched_clients"]
        if normalize_name(client.name) in brands
    ]
    # Report only, among the clients not already linked by Client ID: nothing is
    # merged or renamed.
    plan["duplicates"] = possible_duplicates([client for client in clients if not client.client_code])
    created = defaultdict(list)
    for row, values, _rule in plan["create"]:
        for text in (row["business_name"], info[row["line"]]["brand"]):
            if text:
                created[normalize_name(text)].append(values["name"])
    plan["lookalikes"] = [
        (client, name)
        for client in plan["unmatched_clients"]
        if not client.client_code
        for name in created.get(normalize_name(client.name), [])
    ]
    plan["info"] = info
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
    for _row, values, _rule in plan["create"]:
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
    rules = Counter(rule for _row, _values, rule in create)
    done = "" if applied else "would be "
    lines = [
        "APPLIED" if applied else "DRY RUN: nothing was written",
        f"Rows in file: {len(rows)}",
        f"Clients {done}created: {len(create)}",
        f"  Brand - Branch: {rules['branch']}, brand only: {rules['brand']}, trade name as it is: {rules['trade']},"
        f" no business name (brand): {rules['blank']}, no company (business name): {rules['no company']},"
        f" shared name, Client ID appended: {rules['shared']}",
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
        created = sum(1 for _row, values, _rule in create if values[field])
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
    lines += ["", "Brand matches an existing client but not exactly one open row has it, left alone (Group only):"]
    lines += [
        f"  {client.name}: {count} rows have this {how}" for client, count, how in plan["fallback_shared"]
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

    lines += ["", "Names shared by several rows, imported with the Client ID appended:"]
    lines += [f"  {values['name']}" for _row, values, rule in create if rule == "shared"]

    lines += ["", "Clients to create:" if not applied else "Clients created:"]
    for _row, values, _rule in create:
        group = f" (group {values['group']})" if values["group"] else ""
        lines.append(f"  {values['name']} [{values['client_code']}]{group}")
    return lines
