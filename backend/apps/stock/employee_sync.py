"""Brings BIM's employees (InternalParty, kind employee) in step with Tasklogger's users.

The browser extension reads the users in the person's own Tasklogger session and BIM shows them
as a checklist; only the ticked ones arrive here. A user is matched by InternalParty.tasklogger_id,
else by the name of an employee that has no link yet (so people typed in by hand are linked, not
duplicated). A linked employee's name and department follow Tasklogger. Nobody is deactivated
because they are missing, and an employee switched off in BIM stays off.
"""

import re

from django.db import transaction

from .models import InternalParty

MAX_USERS = 2000


class EmployeeUsersError(ValueError):
    """The users list is not usable; the message is safe to show."""


def _tidy(value):
    return re.sub(r"\s+", " ", str(value or "")).strip()


def parse_users(payload):
    """id, full_name and department_name of every user; anything else (email, phone) is dropped."""
    if not isinstance(payload, list) or not payload:
        raise EmployeeUsersError("There are no people to import.")
    if len(payload) > MAX_USERS:
        raise EmployeeUsersError("That is too many people for one import.")
    rows = []
    for item in payload:
        pk = item.get("id") if isinstance(item, dict) else None
        if isinstance(pk, bool) or not isinstance(pk, int) or pk <= 0:
            raise EmployeeUsersError("This is not a Tasklogger users list (a person has no id).")
        name = _tidy(item.get("full_name"))
        if not name:
            raise EmployeeUsersError("A person in the list has no name.")
        rows.append({"id": pk, "full_name": name[:150], "department_name": _tidy(item.get("department_name"))[:100]})
    return rows


def _name_taken(name, exclude_pk):
    return (
        InternalParty.objects.filter(kind=InternalParty.KIND_EMPLOYEE, name__iexact=name)
        .exclude(pk=exclude_pk)
        .exists()
    )


@transaction.atomic
def run_employee_sync(users):
    """Create, link and update employees. Returns the counts and the lists to review."""
    summary = {"created": 0, "linked": 0, "updated": 0, "unchanged": 0, "created_names": [], "conflicts": []}
    seen = set()
    for row in users:
        if row["id"] in seen:
            continue
        seen.add(row["id"])
        name, department = row["full_name"], row["department_name"]
        party = InternalParty.objects.filter(tasklogger_id=row["id"]).first()
        if party is None:
            free = InternalParty.objects.filter(
                kind=InternalParty.KIND_EMPLOYEE, tasklogger_id__isnull=True, name__iexact=name
            ).first()
            if free is not None:
                # Someone typed in by hand: link, keep their name, fill the department.
                free.tasklogger_id = row["id"]
                if department:
                    free.department = department
                free.save(update_fields=["tasklogger_id", "department"])
                summary["linked"] += 1
                continue
            InternalParty.objects.create(
                kind=InternalParty.KIND_EMPLOYEE, name=name, department=department, tasklogger_id=row["id"]
            )
            summary["created"] += 1
            summary["created_names"].append(name)
            continue
        changes = []
        if party.name != name:
            if _name_taken(name, party.pk):
                summary["conflicts"].append(f"{party.name}: Tasklogger now calls them {name}, which another employee already has.")
            else:
                party.name = name
                changes.append("name")
        if department != party.department:
            party.department = department
            changes.append("department")
        if changes:
            party.save(update_fields=changes)
            summary["updated"] += 1
        else:
            summary["unchanged"] += 1
    return summary
