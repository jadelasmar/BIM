"""Finds clients that look like the same company under different spellings, so
the owner can merge them (services.merge_clients). Read-only: nothing here
changes a client.

Names are compared in a compact form (case, punctuation, spacing and a leading
"The" ignored). Pairs are found through shared keys, not all-pairs, so ~2,000
clients take well under a second."""

import re
from collections import Counter
import unicodedata
from difflib import SequenceMatcher
from itertools import combinations

from .models import Client, ClientDuplicateDismissal
from .services import client_relation_counts

RATIO_MIN = 0.85
BUCKET_MAX = 400  # a key shared by more clients than this (a very common word) is skipped
_PAREN_NUMBER = re.compile(r"\(\s*(\d+)\s*\)\s*$")


def _words(text):
    text = unicodedata.normalize("NFKD", text).casefold()
    text = "".join(" " if unicodedata.category(char)[0] in ("P", "S") else char for char in text)
    return text.split()


_DASH = re.compile(r"\s[-\u2013\u2014]|[-\u2013\u2014]\s")
COMMON_WORD_CLIENTS = 12  # a word in this many clients (market, bakery, cafe) proves nothing alone


def _strip(name):
    name = name.strip()
    number = ""
    match = _PAREN_NUMBER.search(name)
    if match:
        number = match.group(1)
        name = name[: match.start()]
    words = _words(name)
    if not number and len(words) > 1 and words[-1].isdigit():
        number = words.pop()
    if len(words) > 1 and words[0] == "the":
        words = words[1:]
    return words, number


def normalise(name):
    """(words, number, brand): the name as words, without a leading "the" or a
    trailing number such as "(3)" or "2"; the number is returned separately
    because "Pizza 1" and "Pizza 2" are different branches, not a typo. brand is
    the compact text before a " - " ("Wooden Bakery" in "Wooden Bakery - NBK"):
    the company a branch belongs to, which is not a duplicate of the branch."""
    words, number = _strip(name)
    brand_words, _n = _strip(_DASH.split(name, maxsplit=1)[0]) if _DASH.search(name) else ([], "")
    return words, number, "".join(brand_words)


def _initials_match(short, words):
    """"LU" for "Lebanese University Cafeteria": the short name is the initials
    of the first words of the longer one."""
    if len(words) < 2 or len(short) < 2:
        return False
    initials = "".join(word[0] for word in words)
    return initials.startswith(short) and len(short) >= 2


def _ratio(left, right):
    if 2 * min(len(left), len(right)) < RATIO_MIN * (len(left) + len(right)):
        return 0.0
    matcher = SequenceMatcher(None, left, right)
    if matcher.real_quick_ratio() < RATIO_MIN or matcher.quick_ratio() < RATIO_MIN:
        return 0.0
    return matcher.ratio()


BRAND_REASON = "Same company name as this branch"


def _name_reasons(a_name, b_name, common, allow_brand=False):
    """[(score, reason)] from the two names alone; a_name/b_name are normalise() results.
    allow_brand: "Wooden Bakery" also matches "Wooden Bakery - NBK" (used when an old
    hand-made client is matched to imported branches)."""
    (a_words, a_number, a_brand), (b_words, b_number, b_brand) = a_name, b_name
    if a_number and b_number and a_number != b_number:
        return []
    a_compact, b_compact = "".join(a_words), "".join(b_words)
    if not a_compact or not b_compact:
        return []
    if a_compact == b_compact:
        if a_number != b_number:  # "Safa Bakery" / "Safa Bakery - 2": likely a branch
            return [(0.6, "Same name, one of them numbered (a branch?)")]
        return [(1.0, SAME_NAME_REASON)]
    reasons = []
    ratio = _ratio(a_compact, b_compact)
    if ratio >= RATIO_MIN:
        reasons.append((ratio, "Very similar name"))
    (short_words, short, _sb), (long_words, long, long_brand) = sorted(
        ((a_words, a_compact, a_brand), (b_words, b_compact, b_brand)), key=lambda item: len(item[1])
    )
    if allow_brand and short == long_brand and long_brand != long:
        reasons.append((0.85, BRAND_REASON))
    elif len(short) >= 2 and len(long_words) > 1 and not (short == long_brand and long_brand != long):
        found = False
        for start in range(len(long_words)):
            for end in range(start + 1, len(long_words) + 1):
                if end - start == len(long_words):
                    continue
                run_words = long_words[start:end]
                if all(word in common for word in run_words):
                    continue
                run = "".join(run_words)
                if run == short or (
                    len(short_words) == 1 and len(short) >= 6 and len(run_words) == 1 and _ratio(short, run) >= RATIO_MIN
                ):
                    found = True
        if found:
            reasons.append((0.9, "One name is inside the other"))
        elif _initials_match(short, long_words):
            reasons.append((0.8, "One name looks like the initials of the other"))
    return reasons


def _phone_key(phone):
    digits = "".join(char for char in phone if char.isdigit())
    return digits[-7:] if len(digits) >= 7 else ""


def _client_keys(words, email, phone):
    compact = "".join(words)
    keys = set()
    if compact:
        keys.add(("name", compact[:3]))
    for word in words:
        if len(word) >= 2:
            keys.add(("word", word[:3]))
    if len(words) > 1:
        initials = "".join(word[0] for word in words)
        keys.update(("word", initials[:size]) for size in (2, 3))
    if email:
        keys.add(("email", email))
    if phone:
        keys.add(("phone", phone))
    return keys


def _suggest_target(a, b):
    if bool(a["client_code"]) != bool(b["client_code"]):
        return a["id"] if a["client_code"] else b["id"]
    return a["id"] if a["records"] >= b["records"] else b["id"]


def _card(client, counts):
    per_model = counts.get(client.pk, {})
    return {
        "id": client.pk,
        "name": client.name,
        "client_code": client.client_code,
        "group": client.group,
        "contact_person": client.contact_person,
        "phone": client.phone,
        "email": client.email,
        "is_closed": client.is_closed,
        "is_blacklisted": client.is_blacklisted,
        "counts": per_model,
        "records": sum(per_model.values()),
    }


def _prepare(clients):
    """(info, buckets, common): per-client name/email/phone data, the shared-key
    buckets and the words too common to prove anything."""
    info = {}
    buckets = {}
    for client in clients:
        name_info = normalise(client.name)
        words = name_info[0]
        email = client.email.strip().casefold()
        phone = _phone_key(client.phone)
        info[client.pk] = (name_info, email, phone)
        for key in _client_keys(words, email, phone):
            buckets.setdefault(key, []).append(client.pk)

    word_counts = Counter(word for name_info, _e, _p in info.values() for word in set(name_info[0]))
    common = {word for word, count in word_counts.items() if count >= COMMON_WORD_CLIENTS}
    return info, buckets, common


def _usable(key, members):
    if len(members) < 2:
        return False
    return not (len(members) > BUCKET_MAX and key[0] in ("name", "word"))


def _candidate_pairs(buckets):
    candidates = set()
    for key, members in buckets.items():
        if _usable(key, members):
            candidates.update(combinations(members, 2))  # members are in pk order
    return candidates


def _pair_reasons(info, common, a_id, b_id, allow_brand=False):
    a_name, a_email, a_phone = info[a_id]
    b_name, b_email, b_phone = info[b_id]
    reasons = _name_reasons(a_name, b_name, common, allow_brand)
    if a_email and a_email == b_email:
        reasons.append((1.0, "Same email"))
    if a_phone and a_phone == b_phone:
        reasons.append((0.95, "Same phone number"))
    return reasons


def find_duplicate_client_pairs(limit=None):
    """Candidate duplicate pairs among active clients, best first. Each pair:
    {score, reasons, a, b, suggested_target_id}; a.id < b.id, no pair twice,
    pairs the owner dismissed are left out."""
    clients = list(Client.objects.filter(isactive=True).order_by("pk"))
    info, buckets, common = _prepare(clients)
    candidates = _candidate_pairs(buckets)

    dismissed = set(ClientDuplicateDismissal.objects.values_list("client_a_id", "client_b_id"))
    found = []
    for a_id, b_id in candidates - dismissed:
        reasons = _pair_reasons(info, common, a_id, b_id)
        if reasons:
            found.append((max(score for score, _ in reasons), a_id, b_id, reasons))

    found.sort(key=lambda item: (-item[0], item[1], item[2]))
    if limit:
        found = found[:limit]
    by_id = {client.pk: client for client in clients}
    ids = {pk for _score, a_id, b_id, _r in found for pk in (a_id, b_id)}
    counts = client_relation_counts(ids) if ids else {}
    pairs = []
    for score, a_id, b_id, reasons in found:
        a, b = _card(by_id[a_id], counts), _card(by_id[b_id], counts)
        pairs.append(
            {
                "score": round(score, 2),
                "reasons": [reason for _score, reason in sorted(reasons, key=lambda item: -item[0])],
                "a": a,
                "b": b,
                "suggested_target_id": _suggest_target(a, b),
            }
        )
    return pairs


OLD_CANDIDATE_MAX = 5
SAME_NAME_REASON = "Same name apart from spacing or punctuation"


def old_client_matches():
    """Active clients without a Client ID (made by hand before the Tasklogger
    import), each with the imported clients (Client ID set) that look like the
    same company: [{client, candidates: [card + score + reasons]}]. Clients with
    candidates come first, best score first; then the ones with none. Same exact
    name ranks before everything else; at most OLD_CANDIDATE_MAX candidates each;
    dismissed pairs are left out."""
    clients = list(Client.objects.filter(isactive=True).order_by("pk"))
    imported_ids = {client.pk for client in clients if client.client_code}
    old_clients = [client for client in clients if not client.client_code]
    if not old_clients:
        return []
    info, buckets, common = _prepare(clients)
    old_ids = {client.pk for client in old_clients}
    pairs = set()
    for key, members in buckets.items():
        if not _usable(key, members):
            continue
        olds = [pk for pk in members if pk in old_ids]
        news = [pk for pk in members if pk in imported_ids]
        pairs.update((old, new) for old in olds for new in news)
    dismissed = set(ClientDuplicateDismissal.objects.values_list("client_a_id", "client_b_id"))
    matches = {}
    for old_id, new_id in pairs:
        if tuple(sorted((old_id, new_id))) in dismissed:
            continue
        reasons = _pair_reasons(info, common, old_id, new_id, allow_brand=True)
        if reasons:
            matches.setdefault(old_id, []).append((max(score for score, _ in reasons), new_id, reasons))

    def rank(item):
        score, new_id, reasons = item
        exact = any(reason == SAME_NAME_REASON for _s, reason in reasons)
        return (not exact, -score, new_id)

    chosen = {old_id: sorted(items, key=rank)[:OLD_CANDIDATE_MAX] for old_id, items in matches.items()}
    by_id = {client.pk: client for client in clients}
    ids = set(old_ids) | {new_id for items in chosen.values() for _s, new_id, _r in items}
    counts = client_relation_counts(ids)
    rows = []
    for client in old_clients:
        candidates = []
        for score, new_id, reasons in chosen.get(client.pk, []):
            card = _card(by_id[new_id], counts)
            card["score"] = round(score, 2)
            card["reasons"] = [reason for _s, reason in sorted(reasons, key=lambda item: -item[0])]
            candidates.append(card)
        rows.append({"client": _card(client, counts), "candidates": candidates})
    rows.sort(key=lambda row: (not row["candidates"], -(row["candidates"][0]["score"] if row["candidates"] else 0), row["client"]["id"]))
    return rows
