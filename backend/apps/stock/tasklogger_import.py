"""One-time import of clients from a Tasklogger company export (CSV), driven by
two review files the user edits by hand.

make_review() writes them (it never decides anything): review-open-companies.csv
holds a proposed name and Group for every open row, review-existing-clients.csv
the closest Tasklogger rows for every client already in BIM. plan_import() reads
the edited files and says what each row would do; apply_plan() carries it out.
Nothing is guessed: the import refuses to run while the review files are
incomplete or contradict each other. Running it twice changes nothing the second
time: everything the first run wrote is found again by Client ID.

"company" is a row's brand (cleaned of legal words and MOF numbers) and becomes the
client's Group; the name reads "Brand - Branch".
"""

import csv
import re
import unicodedata
from collections import Counter, defaultdict
from difflib import SequenceMatcher
from pathlib import Path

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
        names[row["line"]] = {"brand": brand, "name": name, "rule": rule, "branch": branch or ""}
    return names


OPEN_REVIEW_FILE = "review-open-companies.csv"
EXISTING_REVIEW_FILE = "review-existing-clients.csv"
EXCLUDED_FILE = "excluded-rows.csv"
CLOSED_NAMES_FILE = "closed-names.csv"
OPEN_COLUMNS = (
    "client_id", "tasklogger_company", "tasklogger_business_name", "proposed_brand", "proposed_branch",
    "proposed_name", "proposed_group", "existing_bim_client", "flags", "approved_name", "approved_group",
    "link_existing_client",
)
EXISTING_COLUMNS = (
    "bim_pk", "bim_client", "bim_client_id", "bim_group",
    "candidate_1_client_id", "candidate_1_business_name", "candidate_1_status", "candidate_1_similarity",
    "candidate_2_client_id", "candidate_2_business_name", "candidate_2_status", "candidate_2_similarity",
    "candidate_3_client_id", "candidate_3_business_name", "candidate_3_status", "candidate_3_similarity",
    "confirm_client_id",
)
FLAGS = (
    "NOT_BRAND_BRANCH", "GROUP_SPELLING_VARIANT", "POSSIBLE_EXISTING", "NAME_COLLISION", "SILVERLIGHT",
    "BLACKLISTED",
)
POSSIBLE_EXISTING_FROM = 0.8  # similarity that makes an existing client a candidate for an open row
CANDIDATE_FROM = 0.6  # similarity that lists a Tasklogger row under an existing client
GROUP_VARIANT_FROM = 0.85
_YES = {"y", "yes", "1", "true", "x"}


def split_repeats(rows):
    """(rows without repeated Client IDs, the repeats): the first row of an ID wins."""
    seen, kept, repeats = set(), [], []
    for row in rows:
        code = row["client_id"].casefold()
        if code in seen:
            repeats.append(row)
        else:
            seen.add(code)
            kept.append(row)
    return kept, repeats


def _squash(text):
    return "".join(char for char in normalize_name(text) if char.isalnum())


def similarity(left, right):
    """0..1: how alike the closest pair of names is (case, punctuation and spacing ignored)."""
    best = 0.0
    for first in {_squash(text) for text in left} - {""}:
        for second in {_squash(text) for text in right} - {""}:
            if first == second:
                return 1.0
            matcher = SequenceMatcher(None, first, second)
            if matcher.real_quick_ratio() > best and matcher.quick_ratio() > best:
                best = max(best, matcher.ratio())
    return best


def _row_texts(row, item, with_brand=True):
    texts = [item["name"], clean_brand(row["business_name"])]
    return texts + [item["brand"]] if with_brand else texts


def _group_variants(groups):
    """The groups spelled almost like another group (Hiboucou / Hibouco): numbered
    variants such as "Pizza 1" and "Pizza 2" are different companies."""
    squashed = {group: _squash(group) for group in groups}
    digitless = {group: "".join(char for char in text if not char.isdigit()) for group, text in squashed.items()}
    variants = set()
    ordered = sorted(groups)
    for index, first in enumerate(ordered):
        for second in ordered[index + 1 :]:
            a, b = squashed[first], squashed[second]
            if len(a) < 4 or len(b) < 4 or a == b or digitless[first] == digitless[second]:
                continue
            matcher = SequenceMatcher(None, a, b)
            if (
                matcher.real_quick_ratio() >= GROUP_VARIANT_FROM
                and matcher.quick_ratio() >= GROUP_VARIANT_FROM
                and matcher.ratio() >= GROUP_VARIANT_FROM
            ):
                variants.update((first, second))
    return variants


def build_review(rows, clients):
    """(open review rows, existing-client review rows, repeats) for the file's rows."""
    rows, repeats = split_repeats(rows)
    info = row_names(rows)
    open_rows = [row for row in rows if not _markers(row)["is_closed"]]
    names = Counter(normalize_name(info[row["line"]]["name"]) for row in open_rows if info[row["line"]]["name"])
    client_names = {normalize_name(client.name) for client in clients}
    groups = {item["brand"] for item in info.values() if item["brand"]}
    variants = _group_variants({normalize_name(group): group for group in groups}.values())

    review = []
    for row in open_rows:
        item = info[row["line"]]
        markers = _markers(row)
        best_score, best = 0.0, None
        for client in clients:
            score = similarity([client.name], _row_texts(row, item))
            if score > best_score:
                best_score, best = score, client
        existing = best.name if best and best_score >= POSSIBLE_EXISTING_FROM else ""
        key = normalize_name(item["name"]) if item["name"] else ""
        flags = [
            flag
            for flag, on in (
                ("NOT_BRAND_BRANCH", item["rule"] == "trade" or not item["name"]),
                ("GROUP_SPELLING_VARIANT", item["brand"] in variants),
                ("POSSIBLE_EXISTING", bool(existing)),
                ("NAME_COLLISION", bool(key) and (names[key] > 1 or key in client_names)),
                ("SILVERLIGHT", markers["is_silverlight"]),
                ("BLACKLISTED", markers["is_blacklisted"]),
            )
            if on
        ]
        review.append(
            {
                "client_id": row["client_id"],
                "tasklogger_company": row["company"],
                "tasklogger_business_name": row["business_name"],
                "proposed_brand": item["brand"],
                "proposed_branch": item["branch"],
                "proposed_name": item["name"],
                "proposed_group": item["brand"],
                "existing_bim_client": existing,
                "flags": ";".join(flags),
                "approved_name": item["name"],
                "approved_group": item["brand"],
                "link_existing_client": "",
            }
        )
    review.sort(
        key=lambda r: (not r["flags"], normalize_name(r["proposed_group"]), normalize_name(r["proposed_name"]), r["client_id"])
    )

    existing_review = []
    for client in clients:
        scored = []
        for row in rows:
            score = similarity([client.name], _row_texts(row, info[row["line"]], with_brand=False))
            if score >= CANDIDATE_FROM:
                scored.append((score, row))
        scored.sort(key=lambda pair: (-pair[0], pair[1]["client_id"]))
        entry = {
            "bim_pk": client.pk, "bim_client": client.name, "bim_client_id": client.client_code,
            "bim_group": client.group, "confirm_client_id": "",
        }
        for number in range(1, 4):
            score, row = scored[number - 1] if number <= len(scored) else (None, None)
            entry[f"candidate_{number}_client_id"] = row["client_id"] if row else ""
            entry[f"candidate_{number}_business_name"] = row["business_name"] if row else ""
            entry[f"candidate_{number}_status"] = ("closed" if _markers(row)["is_closed"] else "open") if row else ""
            entry[f"candidate_{number}_similarity"] = f"{score:.2f}" if row else ""
        existing_review.append(entry)
    return review, existing_review, repeats


def write_review_files(folder, review, existing_review, overwrite=False):
    """Write both files (UTF-8 with BOM, so Excel opens them). Never replaces files the
    user may already have edited unless asked."""
    paths = [(OPEN_REVIEW_FILE, OPEN_COLUMNS, review), (EXISTING_REVIEW_FILE, EXISTING_COLUMNS, existing_review)]
    targets = [(Path(folder) / name, columns, items) for name, columns, items in paths]
    present = [str(path) for path, _columns, _items in targets if path.exists()]
    if present and not overwrite:
        raise ValueError("Already there, not replaced (use --force to replace): " + ", ".join(present))
    for path, columns, items in targets:
        with open(path, "w", encoding="utf-8-sig", newline="") as handle:
            writer = csv.DictWriter(handle, fieldnames=columns)
            writer.writeheader()
            writer.writerows(items)
    return [path for path, _columns, _items in targets]


def flag_counts(review):
    counts = Counter(flag for row in review for flag in row["flags"].split(";") if flag)
    return [(flag, counts[flag]) for flag in FLAGS]


def _read_review(path, required):
    with open(path, encoding="utf-8-sig", newline="") as handle:
        reader = csv.DictReader(handle)
        missing = [column for column in required if column not in (reader.fieldnames or [])]
        if missing:
            raise ValueError(f"{Path(path).name} is missing columns: " + ", ".join(missing))
        return [
            {**{column: (raw.get(column) or "").strip() for column in required}, "line": number}
            for number, raw in enumerate(reader, start=2)
        ]


def read_open_review(path):
    return _read_review(
        path, ("client_id", "approved_name", "approved_group", "existing_bim_client", "link_existing_client")
    )


def read_existing_review(path):
    return _read_review(path, ("bim_pk", "bim_client", "confirm_client_id"))


def read_excluded(path):
    """The Client IDs left out of the import (test and junk accounts), with the reason."""
    return _read_review(path, ("client_id", "reason"))


def read_closed_names(path):
    """Names and Groups for closed rows of brands that were reviewed (client_id, name, group)."""
    return _read_review(path, ("client_id", "name", "group"))


def plan_import(source_rows, open_review, existing_review, excluded=(), closed_names=()):
    """What each row would do, and what stops the import. Writes nothing.

    Rows listed in `excluded` are left out whole (never created, never linked).
    A row repeating an earlier Client ID is created without a Client ID."""
    all_rows, repeats = split_repeats(source_rows)
    info = row_names(all_rows)
    repeat_info = row_names(source_rows)
    out = {entry["client_id"].casefold(): entry for entry in excluded}
    rows = [row for row in all_rows if row["client_id"].casefold() not in out]
    by_id = {row["client_id"].casefold(): row for row in rows}
    clients = list(Client.objects.order_by("name"))
    by_code = {client.client_code.casefold(): client for client in clients if client.client_code}
    by_name = defaultdict(list)
    for client in clients:
        by_name[normalize_name(client.name)].append(client)
    by_pk = {str(client.pk): client for client in clients}
    max_name = Client._meta.get_field("name").max_length
    problems = []

    def problem(where, text):
        problems.append(f"{where}: {text}")

    named = {entry["client_id"].casefold(): entry for entry in closed_names}
    known = {row["client_id"].casefold() for row in all_rows}
    max_group = Client._meta.get_field("group").max_length
    for key, entry in named.items():
        if key not in known:
            problem(f"{CLOSED_NAMES_FILE} line {entry['line']} [{entry['client_id']}]", "not in the Tasklogger file")
        elif len(entry["group"]) > max_group:
            problem(f"{CLOSED_NAMES_FILE} line {entry['line']} [{entry['client_id']}]", "group is too long")
    for key, entry in out.items():
        if key not in known:
            problem(f"excluded-rows line {entry['line']} [{entry['client_id']}]", "not in the Tasklogger file")

    # --- the open review file
    review_by_id, approved = {}, defaultdict(list)
    for entry in open_review:
        where = f"{OPEN_REVIEW_FILE} line {entry['line']} [{entry['client_id']}]"
        key = entry["client_id"].casefold()
        if key in out:
            continue
        source = by_id.get(key)
        if source is None or _markers(source)["is_closed"]:
            problem(where, "not an open row of the Tasklogger file")
            continue
        if key in review_by_id:
            problem(where, "Client ID appears twice in the review file")
            continue
        review_by_id[key] = entry
        if not entry["approved_name"]:
            problem(where, "approved_name is blank")
        elif len(entry["approved_name"]) > max_name:
            problem(where, f"approved_name is longer than {max_name} characters")
        else:
            approved[normalize_name(entry["approved_name"])].append(entry)
        if len(entry["approved_group"]) > max_group:
            problem(where, "approved_group is too long")
    for entries in approved.values():
        if len(entries) > 1:
            names = "; ".join(f"line {e['line']} [{e['client_id']}]" for e in entries)
            problem(OPEN_REVIEW_FILE, f"approved_name '{entries[0]['approved_name']}' is used by {len(entries)} rows: {names}")
    missing = [
        row["client_id"] for row in rows if not _markers(row)["is_closed"] and row["client_id"].casefold() not in review_by_id
    ]
    if missing:
        problem(OPEN_REVIEW_FILE, f"{len(missing)} open rows of the Tasklogger file are not in it: " + ", ".join(missing))

    # A closed row (never reviewed) takes the Group the reviewed open rows of its brand were given.
    reviewed_groups = defaultdict(Counter)
    for key, entry in review_by_id.items():
        brand = info[by_id[key]["line"]]["brand"]
        if brand and entry["approved_group"]:
            reviewed_groups[normalize_name(brand)][entry["approved_group"]] += 1

    def closed_group(row):
        brand = info[row["line"]]["brand"]
        seen = reviewed_groups.get(normalize_name(brand))
        return seen.most_common(1)[0][0] if seen else brand

    # --- links: an existing BIM client to the Tasklogger row it is
    links = {}  # client pk -> (source row, how)
    link_groups = {}  # client pk -> the Group its row gives it
    row_client = {}  # row key -> client pk

    def link(client, row, how, where):
        key = row["client_id"].casefold()
        if links.get(client.pk, (row,))[0] is not row:
            problem(where, f"{client.name} is already linked to [{links[client.pk][0]['client_id']}]")
        elif row_client.get(key, client.pk) != client.pk:
            problem(where, f"[{row['client_id']}] is already linked to another client")
        else:
            links[client.pk] = (row, how)
            row_client[key] = client.pk

    for entry in open_review:
        text = entry["link_existing_client"]
        key = entry["client_id"].casefold()
        if not text or key not in review_by_id:
            continue
        where = f"{OPEN_REVIEW_FILE} line {entry['line']} [{entry['client_id']}]"
        if text.casefold() in _YES:
            text = entry["existing_bim_client"]  # "yes" takes the candidate the file proposed
        target = by_pk.get(text) or next(iter(by_name.get(normalize_name(text), [])), None)
        if len(by_name.get(normalize_name(text), [])) > 1:
            problem(where, f"link_existing_client '{text}' matches several clients")
        elif target is None:
            problem(where, f"link_existing_client '{entry['link_existing_client']}' is not an existing client")
        else:
            link(target, by_id[key], "open review", where)
    for entry in existing_review:
        text = entry["confirm_client_id"]
        if not text:
            continue
        where = f"{EXISTING_REVIEW_FILE} line {entry['line']} [{entry['bim_client']}]"
        if text.casefold() in out:
            problem(where, f"[{text}] is excluded from the import")
            continue
        client = by_pk.get(entry["bim_pk"])
        if client is None or normalize_name(client.name) != normalize_name(entry["bim_client"]):
            matches = by_name.get(normalize_name(entry["bim_client"]), [])
            client = matches[0] if len(matches) == 1 else None
        row = by_id.get(text.casefold())
        if client is None:
            problem(where, "this client no longer exists")
        elif row is None:
            problem(where, f"confirm_client_id '{text}' is not in the Tasklogger file")
        else:
            link(client, row, "existing review", where)

    changes_by_client = []
    for pk, (row, how) in links.items():
        client = next(c for c in clients if c.pk == pk)
        where = f"{client.name} <- [{row['client_id']}]"
        if client.client_code and client.client_code.casefold() != row["client_id"].casefold():
            problem(where, f"the client already has Client ID {client.client_code}")
            continue
        owner = by_code.get(row["client_id"].casefold())
        if owner is not None and owner.pk != pk:
            problem(where, f"Client ID {row['client_id']} already belongs to {owner.name}")
            continue
        entry = review_by_id.get(row["client_id"].casefold())
        group = entry["approved_group"] if entry else closed_group(row)
        link_groups[pk] = group
        markers = _markers(row)
        changes = {}
        if client.client_code.casefold() != row["client_id"].casefold():
            changes["client_code"] = row["client_id"]
        if group and client.group != group:
            changes["group"] = group
        for field in ("is_silverlight", "is_closed", "is_blacklisted"):
            if markers[field] and not getattr(client, field):
                changes[field] = True
        changes_by_client.append((row, client, changes, how))

    # --- new clients: open rows as approved, closed rows with cleaned names
    create, already, skipped = [], [], []
    linked_rows = set(row_client)
    taken = set(by_name) | set(approved)
    for key, entry in review_by_id.items():
        row = by_id[key]
        if key in linked_rows:
            continue
        if key in by_code:
            already.append(row)
            continue
        if not entry["approved_name"] or len(entry["approved_name"]) > max_name:
            continue
        clash = by_name.get(normalize_name(entry["approved_name"]))
        if clash:
            problem(
                f"{OPEN_REVIEW_FILE} line {entry['line']} [{entry['client_id']}]",
                f"approved_name '{entry['approved_name']}' is already the name of client {clash[0].name}"
                " (set link_existing_client to use it)",
            )
            continue
        if _unreadable(row):
            problem(f"{OPEN_REVIEW_FILE} line {entry['line']} [{entry['client_id']}]", _unreadable(row))
            continue
        create.append((row, _new_values(row, entry["approved_name"], entry["approved_group"]), "open"))

    closed = []
    for row in rows:
        key = row["client_id"].casefold()
        if not _markers(row)["is_closed"] or key in linked_rows:
            continue
        if key in by_code:
            already.append(row)
        else:
            closed.append(row)
    def closed_name(row):
        """The reviewed brand's naming rules when the file has them, else the cleaned name."""
        entry = named.get(row["client_id"].casefold())
        return entry["name"] if entry and entry["name"] else info[row["line"]]["name"]

    counts = Counter(normalize_name(closed_name(row)) for row in closed if closed_name(row))
    renamed = []
    for row in closed:
        item = info[row["line"]]
        if _unreadable(row):
            skipped.append((row, _unreadable(row)))
            continue
        wanted = closed_name(row)
        name = wanted if len(wanted) <= max_name else ""
        if not name:
            skipped.append((row, "name is too long" if wanted else "no usable name"))
            continue
        key = normalize_name(name)
        if counts[key] > 1 or key in taken:
            name = f"{name} ({row['client_id']})"
            if len(name) > max_name or normalize_name(name) in taken:
                skipped.append((row, "name is shared and cannot be told apart"))
                continue
            rule = "shared"
        else:
            rule = "closed"
        taken.add(normalize_name(name))
        entry = named.get(row["client_id"].casefold())
        group = entry["group"] if entry and entry["group"] else closed_group(row)
        create.append((row, _new_values(row, name, group), rule))
        if wanted != item["name"]:
            renamed.append((item["name"], name, row["client_id"]))

    # Existing clients that are not linked but are named like a reviewed brand get that Group, nothing else.
    brand_groups = defaultdict(Counter)
    for entry in review_by_id.values():
        if entry["approved_group"]:
            brand_groups[normalize_name(entry["approved_group"])][entry["approved_group"]] += 1
    grouped, untouched = [], []
    for client in clients:
        seen = brand_groups.get(normalize_name(client.name))
        if client.pk in links or client.client_code:
            continue  # linked, or created by this import
        if seen and not client.group:
            grouped.append((client, seen.most_common(1)[0][0]))
        else:
            untouched.append((client, f"already in group {client.group}" if client.group and seen else "no brand of that name in the reviewed rows"))

    # A client created without a Group but named like a reviewed brand gets that Group too.
    for _row, values, _rule in create:
        seen = brand_groups.get(normalize_name(values["name"]))
        if seen and not values["group"]:
            values["group"] = seen.most_common(1)[0][0]

    # Rows repeating an earlier Client ID: created without one, found again by name.
    for row in repeats:
        item = repeat_info[row["line"]]
        if row["client_id"].casefold() in out:
            continue
        name = item["name"]
        if _unreadable(row) or not name or len(name) > max_name:
            skipped.append((row, _unreadable(row) or "no usable name"))
            continue
        clash = by_name.get(normalize_name(name), [])
        if clash and not clash[0].client_code:
            already.append(row)
        elif clash or normalize_name(name) in taken:
            skipped.append((row, f"name '{name}' is already taken"))
        else:
            taken.add(normalize_name(name))
            create.append((row, {**_new_values(row, name, item["brand"]), "client_code": ""}, "repeat"))

    # A Group needs 2+ clients (imported or linked): a Group held by one is left blank.
    # Group is the brand, not the legal owner, so a one-client "brand" is only noise.
    holders = []  # (Group, client name, Client ID, Tasklogger company)
    for row, values, _rule in create:
        holders.append((values["group"], values["name"], values["client_code"], row["company"]))
    for row, client, _changes, _how in changes_by_client:
        holders.append((link_groups[client.pk], client.name, row["client_id"], row["company"]))
    for client, group in grouped:
        holders.append((group, client.name, client.client_code, ""))
    members = defaultdict(list)
    for holder in holders:
        if holder[0]:
            members[normalize_name(holder[0])].append(holder)
    single = {key for key, found in members.items() if len(found) < 2}
    blanked = sorted({found[0][0] for key, found in members.items() if key in single}, key=normalize_name)
    for _row, values, _rule in create:
        if values["group"] and normalize_name(values["group"]) in single:
            values["group"] = ""
    for _row, client, changes, _how in changes_by_client:
        if normalize_name(link_groups[client.pk]) in single:
            changes.pop("group", None)
    kept_grouped = []
    for client, group in grouped:
        if normalize_name(group) in single:
            untouched.append((client, f"Group {group} would have only one client"))
        else:
            kept_grouped.append((client, group))
    grouped = kept_grouped
    shared_groups = [
        {
            "group": Counter(h[0] for h in found).most_common(1)[0][0],
            "clients": len(found),
            "names": [h[1] for h in found],
            "client_ids": [h[2] for h in found if h[2]],
            "companies": sorted({h[3] for h in found if h[3]}),
        }
        for key, found in members.items()
        if key not in single
    ]
    shared_groups.sort(key=lambda item: (-item["clients"], normalize_name(item["group"])))

    return {
        "problems": problems,
        "shared_groups": shared_groups,
        "blanked_groups": blanked,
        "excluded": [by_all for by_all in all_rows if by_all["client_id"].casefold() in out],
        "excluded_reasons": {key: entry["reason"] for key, entry in out.items()},
        "create": create,
        "renamed": renamed,
        "grouped": grouped,
        "untouched": untouched,
        "link": changes_by_client,
        "already": already,
        "skipped": skipped,
        "repeats": repeats,
        "rows": len(source_rows),
        "info": info,
    }


def _notes(row, name):
    """The business name (when it differs from the client's name) with the Tasklogger company beside it."""
    business, company = row["business_name"], row["company"]
    business = business if business and normalize_name(business) != normalize_name(name) else ""
    if business and company:
        return f"{business} (Tasklogger company: {company})"
    return business or (f"Tasklogger company: {company}" if company else "")


def _new_values(row, name, group):
    return {
        "name": name,
        "client_code": row["client_id"],
        "group": group,
        "notes": _notes(row, name),
        **_markers(row),
    }


@transaction.atomic
def apply_plan(plan):
    if plan["problems"]:
        raise ValueError("The import has problems and was not applied.")
    for _row, values, _rule in plan["create"]:
        Client.objects.create(**values)
    for _row, client, changes, _how in plan["link"]:
        if changes:
            update_client(client, changed_by=None, **changes)
    for client, group in plan["grouped"]:
        update_client(client, changed_by=None, group=group)


GROUPS_COLUMNS = ("group", "client_count", "client_names", "client_ids", "tasklogger_companies")


def write_groups_report(path, plan):
    """review-groups.csv: every Group the import would leave with 2+ clients (report only,
    nothing reads it back). UTF-8 with BOM so Excel opens it."""
    with open(path, "w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=GROUPS_COLUMNS)
        writer.writeheader()
        for item in plan["shared_groups"]:
            writer.writerow(
                {
                    "group": item["group"],
                    "client_count": item["clients"],
                    "client_names": " | ".join(item["names"]),
                    "client_ids": " | ".join(item["client_ids"]),
                    "tasklogger_companies": " | ".join(item["companies"]),
                }
            )


TOTALS_END = "Linked to existing clients (client <- Tasklogger row):"


def format_report(plan, applied):
    create, link = plan["create"], plan["link"]
    done = "" if applied else "would be "
    changed = sum(1 for _row, _client, changes, _how in link if changes)
    kinds = Counter(rule for _row, _values, rule in create)
    lines = [
        "APPLIED" if applied else "DRY RUN: nothing was written",
        f"Rows in the Tasklogger file: {plan['rows']}",
        f"Clients {done}created: {len(create)}"
        f" (open, as approved: {kinds['open']}; closed: {kinds['closed']};"
        f" closed with Client ID appended: {kinds['shared']}; repeated Client ID, created without one: {kinds['repeat']})",
        f"Existing clients {done}linked: {len(link)} ({done}changed: {changed})",
        f"Groups with 2+ clients: {len(plan['shared_groups'])}; left blank because only one client holds them: {len(plan['blanked_groups'])}",
        f"Unlinked existing clients {done}given a Group: {len(plan['grouped'])} (left alone: {len(plan['untouched'])})",
        f"Closed names changed by the brand naming rules: {len(plan['renamed'])}",
        f"Rows already imported (found by Client ID): {len(plan['already'])}",
        f"Rows skipped: {len(plan['skipped'])}",
        f"Rows excluded (test and junk): {len(plan['excluded'])}",
        f"Rows repeating an earlier Client ID: {len(plan['repeats'])}",
        "",
        "Markers on created clients (Silverlight / Closed / Blacklisted):",
    ]
    for field in ("is_silverlight", "is_closed", "is_blacklisted"):
        label = Client._meta.get_field(field).verbose_name
        lines.append(f"  {label}: {sum(1 for _row, values, _rule in create if values[field])}")
    lines += ["", TOTALS_END]
    for row, client, changes, how in link:
        fields = ", ".join(f"{Client._meta.get_field(f).verbose_name}={v}" for f, v in changes.items())
        lines.append(f"  {client.name} <- {row['business_name'] or row['company']} [{row['client_id']}] ({how}); {fields or 'no change'}")
    lines += ["", "Existing clients given a Group only (not linked):"]
    lines += [f"  {client.name}: Group={group}" for client, group in plan["grouped"]]
    lines += ["", "Groups left blank (only one client would hold them):"]
    lines += [f"  {group}" for group in plan["blanked_groups"]]
    lines += ["", "Existing clients left without a change:"]
    lines += [f"  {client.name}: {why}" for client, why in plan["untouched"]]
    lines += ["", "Closed names changed by the brand naming rules (before -> after):"]
    lines += [f"  [{code}] {before} -> {after}" for before, after, code in plan["renamed"]]
    lines += ["", "Skipped rows:"]
    lines += [f"  [{row['client_id']}] {row['company']} | {row['business_name']}: {reason}" for row, reason in plan["skipped"]]
    lines += ["", "Excluded rows (test and junk):"]
    lines += [
        f"  [{row['client_id']}] {row['business_name']}: {plan['excluded_reasons'][row['client_id'].casefold()]}"
        for row in plan["excluded"]
    ]
    lines += ["", "Rows repeating an earlier Client ID:"]
    lines += [f"  [{row['client_id']}] {row['company']} | {row['business_name']}" for row in plan["repeats"]]
    lines += ["", "Clients created without a Client ID:"]
    lines += [f"  {values['name']}" for _row, values, rule in create if rule == "repeat"]
    lines += ["", "Names with the Client ID appended:"]
    lines += [f"  {values['name']}" for _row, values, rule in create if rule == "shared"]
    lines += ["", "Clients to create:" if not applied else "Clients created:"]
    for _row, values, _rule in create:
        group = f" (group {values['group']})" if values["group"] else ""
        lines.append(f"  {values['name']} [{values['client_code']}]{group}")
    return lines
