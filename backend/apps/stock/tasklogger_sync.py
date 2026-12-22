"""Brings BIM's clients in step with Tasklogger's companies (the "Update from Tasklogger" button).

plan_sync() reads the database and says what each company would do; it writes nothing.
apply_sync() carries the plan out in one transaction. run_sync() is fetch + plan + apply and
returns the summary the API sends.

A company is matched by Client.tasklogger_id (Tasklogger's own id, which never changes), else by
the Client ID of an active client that has no Tasklogger link yet. A client's Client ID and name
follow Tasklogger; its flags (Closed, Blacklisted, Silverlight = name starts with ***) follow it
both ways. A name is only changed when Tasklogger's business name changed since the last sync
(Client.tasklogger_name), so the hand-reviewed names are not overwritten by the first run.
Group is never touched. Every change goes through update_client, so it is in record history.
"""

from django.db import transaction

from .models import Client
from .services import update_client
from .tasklogger_client import fetch_companies

SILVERLIGHT_PREFIX = "***"
MAX_COMPANIES = 20000


class CompaniesFileError(ValueError):
    """The companies file made in the user's browser is not usable; the message is safe to show."""


def parse_companies(payload):
    """The five fields of every company in a file the browser bookmark made (the same shape
    tasklogger_client.fetch_companies returns). Anything else in the file is dropped."""
    if not isinstance(payload, list) or not payload:
        raise CompaniesFileError("The file has no companies in it.")
    if len(payload) > MAX_COMPANIES:
        raise CompaniesFileError(f"The file has more than {MAX_COMPANIES} companies, which is not a normal Tasklogger export.")
    rows = []
    for item in payload:
        pk = item.get("id") if isinstance(item, dict) else None
        if isinstance(pk, bool) or not isinstance(pk, int):
            raise CompaniesFileError("This is not a Tasklogger companies file (a company has no id).")
        rows.append(
            {
                "id": pk,
                "client_id": str(item.get("client_id") or "").strip(),
                "business_name": str(item.get("business_name") or "").strip(),
                "is_closed": bool(item.get("is_closed")),
                "is_black_listed": bool(item.get("is_black_listed")),
            }
        )
    return rows


def clean_name(business_name):
    """A business name without the leading *** (Silverlight marker) and extra spaces."""
    text = (business_name or "").strip()
    if text.startswith(SILVERLIGHT_PREFIX):
        text = text[len(SILVERLIGHT_PREFIX):]
    return " ".join(text.split())


def _label(company):
    return f"[{company['client_id'] or 'no Client ID'}] {company['business_name'] or '(no name)'}"


def plan_sync(companies):
    """What the sync would do. Returns a dict (nothing is written):
    update  [(client, changes)]  existing clients with something to write
    create  [values]             new clients
    unchanged, linked, updated   counts
    created_names, renamed, client_id_changed, conflicts, skipped, missing   for the result panel."""
    max_name = Client._meta.get_field("name").max_length
    max_code = Client._meta.get_field("client_code").max_length
    clients = list(Client.objects.all())
    by_link = {c.tasklogger_id: c for c in clients if c.tasklogger_id is not None}
    code_owner = {c.client_code.casefold(): c for c in clients if c.client_code}
    name_taken = {c.name.casefold() for c in clients}
    seen_ids = set()
    handled = set()  # clients already matched by an earlier company of this run

    plan = {
        "update": [], "create": [], "unchanged": 0, "linked": 0, "updated": 0,
        "created_names": [], "renamed": [], "client_id_changed": [], "conflicts": [], "skipped": [], "missing": [],
    }

    for company in companies:
        if company["id"] in seen_ids:
            continue  # a company read twice (added to Tasklogger while its pages were being read)
        seen_ids.add(company["id"])
        code = company["client_id"]
        new_name = clean_name(company["business_name"])
        if not new_name:
            plan["skipped"].append(f"{_label(company)}: no usable name")
            continue
        flags = {
            "is_silverlight": company["business_name"].startswith(SILVERLIGHT_PREFIX),
            "is_closed": company["is_closed"],
            "is_blacklisted": company["is_black_listed"],
        }

        client = by_link.get(company["id"])
        if client is None and code:
            owner = code_owner.get(code.casefold())
            if owner is not None and owner.pk is not None and owner.isactive and owner.tasklogger_id is None:
                client = owner
            elif owner is not None:
                plan["conflicts"].append(f"{_label(company)}: Client ID {code} already belongs to {owner.name}")
                continue
        if client is not None:
            if client.pk in handled:
                plan["conflicts"].append(f"{_label(company)}: appears more than once in Tasklogger, the first one was used")
                continue
            handled.add(client.pk)

        if client is None:
            problem = None
            if len(code) > max_code:
                problem = f"Client ID is longer than {max_code} characters"
            name = new_name
            if not problem and name.casefold() in name_taken:
                name = f"{new_name} ({code})" if code else ""
            if not problem and (not name or name.casefold() in name_taken):
                problem = "the name is already used by another client"
            if not problem and len(name) > max_name:
                problem = f"the name is longer than {max_name} characters"
            if problem:
                plan["conflicts"].append(f"{_label(company)}: not created, {problem}")
                continue
            name_taken.add(name.casefold())
            if code:
                code_owner[code.casefold()] = Client(name=name, client_code=code)
            plan["create"].append(
                {
                    "name": name, "client_code": code, "tasklogger_id": company["id"],
                    "tasklogger_name": company["business_name"], **flags,
                }
            )
            plan["created_names"].append(name)
            continue

        changes = {}
        visible = False
        if client.tasklogger_id is None:
            changes["tasklogger_id"] = company["id"]
        for field, value in flags.items():
            if getattr(client, field) != value:
                changes[field] = value
                visible = True
        if code and code.casefold() != client.client_code.casefold():
            owner = code_owner.get(code.casefold())
            if len(code) > max_code:
                plan["conflicts"].append(f"{_label(company)}: Client ID not changed, longer than {max_code} characters")
            elif owner is not None and owner.pk != client.pk:
                plan["conflicts"].append(f"{_label(company)}: Client ID not changed, it belongs to {owner.name}")
            else:
                code_owner.pop(client.client_code.casefold(), None)
                code_owner[code.casefold()] = client
                plan["client_id_changed"].append({"name": client.name, "from": client.client_code, "to": code})
                changes["client_code"] = code
                visible = True
        elif code and code != client.client_code:
            changes["client_code"] = code  # only the letter case differs
            visible = True
        name_refused = False
        if client.tasklogger_name and company["business_name"] != client.tasklogger_name and new_name != client.name:
            name = new_name
            if name.casefold() in name_taken and name.casefold() != client.name.casefold():
                name = f"{new_name} ({code})" if code else ""
            if not name or (name.casefold() in name_taken and name.casefold() != client.name.casefold()):
                plan["conflicts"].append(f"{_label(company)}: name not changed, it is used by another client")
                name_refused = True
            elif len(name) > max_name:
                plan["conflicts"].append(f"{_label(company)}: name not changed, longer than {max_name} characters")
                name_refused = True
            else:
                name_taken.discard(client.name.casefold())
                name_taken.add(name.casefold())
                plan["renamed"].append({"from": client.name, "to": name})
                changes["name"] = name
                visible = True
        # A refused rename keeps the old Tasklogger name, so the next run tries it again.
        if company["business_name"] != client.tasklogger_name and not name_refused:
            changes["tasklogger_name"] = company["business_name"]

        if not changes:
            plan["unchanged"] += 1
            continue
        if "tasklogger_id" in changes:
            plan["linked"] += 1
        if visible:
            plan["updated"] += 1
        plan["update"].append((client, changes))

    plan["missing"] = sorted(
        c.name for c in clients if c.tasklogger_id is not None and c.isactive and c.tasklogger_id not in seen_ids
    )
    return plan


@transaction.atomic
def apply_sync(plan, changed_by=None):
    """Write the plan: all of it or none of it."""
    for client, changes in plan["update"]:
        update_client(client, changed_by=changed_by, **changes)
    for values in plan["create"]:
        Client.objects.create(**values)


def run_sync(changed_by=None, companies=None):
    """Plan and apply. The companies come from the file the browser bookmark made, or (none given)
    straight from Tasklogger, which raises TaskloggerError before any change."""
    plan = plan_sync(companies if companies is not None else fetch_companies())
    apply_sync(plan, changed_by)
    return {
        "updated": plan["updated"],
        "created": len(plan["create"]),
        "linked": plan["linked"],
        "unchanged": plan["unchanged"],
        "created_names": plan["created_names"],
        "renamed": plan["renamed"],
        "client_id_changed": plan["client_id_changed"],
        "conflicts": plan["conflicts"],
        "skipped": plan["skipped"],
        "missing": plan["missing"],
    }
