"""Erases an issue made by mistake: the issue, the units it issued, their movements, and (with
--employee) the employee it was for. The stock ledger is normally kept for good, so this refuses
unless nothing else touches what it would delete.

  python manage.py remove_test_issue ISS-2026-0002 --employee "Moulin Mansourieh"          (lists only)
  python manage.py remove_test_issue ISS-2026-0002 --employee "Moulin Mansourieh" --apply  (deletes)

It stops, deleting nothing, when a unit has any history besides its manual add and this issue, when
a unit is on another record, or when the employee is used anywhere else. Back up the database
first: deploy\\remove-test-issue.ps1 does that for production.
"""

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from apps.stock.models import (
    DeliveryItem,
    InternalParty,
    IssueItem,
    IssueRecord,
    RecordChange,
    RepairItem,
    RepairRecord,
    ReservationItem,
    ReservationRecord,
    ClientReturnItem,
    StockMovement,
)


class Command(BaseCommand):
    help = "List (default) or erase (--apply) a mistaken issue with its units and employee."

    def add_arguments(self, parser):
        parser.add_argument("issue_number", help="For example ISS-2026-0002")
        parser.add_argument("--employee", default="", help="Also delete this employee, when nothing else uses them.")
        parser.add_argument("--apply", action="store_true", help="Really delete.")

    def handle(self, *args, **options):
        issue = IssueRecord.objects.filter(issue_number=options["issue_number"]).first()
        if issue is None:
            raise CommandError(f"No issue {options['issue_number']}.")
        units = [item.product_unit for item in issue.items.select_related("product_unit")]

        problems = []
        for unit in units:
            other_types = (
                StockMovement.objects.filter(product_unit=unit)
                .exclude(movement_type=StockMovement.TYPE_MANUAL_ADD)
                .exclude(issue_record=issue)
                .values_list("movement_type", flat=True)
            )
            if other_types:
                problems.append(f"{unit.serial_number} has other history: {', '.join(other_types)}")
            if IssueItem.objects.filter(product_unit=unit).exclude(issue=issue).exists():
                problems.append(f"{unit.serial_number} is on another issue")
            for model, label in (
                (DeliveryItem, "a delivery"),
                (RepairItem, "a repair"),
                (ReservationItem, "a reservation"),
                (ClientReturnItem, "a client return"),
            ):
                if model.objects.filter(product_unit=unit).exists():
                    problems.append(f"{unit.serial_number} is on {label}")

        person = None
        if options["employee"]:
            person = InternalParty.objects.filter(
                kind=InternalParty.KIND_EMPLOYEE, name=options["employee"]
            ).first()
            if person is None:
                raise CommandError(f"No employee named {options['employee']}.")
            other_issues = IssueRecord.objects.filter(assigned_to=person).exclude(pk=issue.pk).count()
            reservations = ReservationRecord.objects.filter(reserved_for_internal=person).count()
            repairs = RepairRecord.objects.filter(source_internal=person).count()
            if other_issues or reservations or repairs:
                problems.append(
                    f"{person.name} is also used by {other_issues} other issue(s), {reservations} reservation(s), {repairs} repair(s)"
                )
        if problems:
            raise CommandError("Nothing deleted. " + "; ".join(problems))

        self.stdout.write(f"Issue {issue.issue_number} ({issue.get_status_display()}) for {issue.issued_to}")
        for unit in units:
            moves = StockMovement.objects.filter(product_unit=unit).count()
            self.stdout.write(f"  unit {unit.serial_number} ({unit.product}) with {moves} movement(s): will be deleted")
        if person:
            self.stdout.write(f"  employee {person.name}: will be deleted")
        if not options["apply"]:
            self.stdout.write("Nothing deleted. Add --apply to delete these.")
            return

        with transaction.atomic():
            StockMovement.objects.filter(product_unit__in=units).delete()
            RecordChange.objects.filter(record_type="issue", record_id=issue.pk).delete()
            issue.delete()
            for unit in units:
                unit.delete()
            if person:
                person.delete()
        self.stdout.write(self.style.SUCCESS("Deleted."))
