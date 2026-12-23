"""Erases records made by mistake, with the units that only they touched and (with --employee) the
employee they were for. The stock ledger is normally kept for good, so this refuses, deleting
nothing, unless everything it would delete belongs to the records you name.

  python manage.py remove_test_records ISS-2026-0002 DLV-2026-0029 RPR-2026-0002 --employee "Name"          (lists only)
  python manage.py remove_test_records ISS-2026-0002 DLV-2026-0029 RPR-2026-0002 --employee "Name" --apply  (deletes)

Records: issues (ISS-), deliveries (DLV-) and repairs (RPR-). Each unit on them is deleted with its
stock movements, but only when every movement of the unit is its manual add or belongs to one of the
named records, and the unit is on no other record. The employee is deleted only when nothing outside
the named records uses them. Back up first: deploy\\remove-test-records.ps1 does that for production.
"""

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.db.models import Q

from apps.stock.models import (
    ClientReturnItem,
    DeliveryItem,
    DeliveryRecord,
    InternalParty,
    IssueItem,
    IssueRecord,
    RecordChange,
    RecordSignature,
    RepairItem,
    RepairRecord,
    ReservationItem,
    ReservationRecord,
    StockMovement,
)

# prefix -> (model, number field, record type used by RecordChange / RecordSignature, movement FK, item model, item FK)
KINDS = {
    "ISS-": (IssueRecord, "issue_number", "issue", "issue_record", IssueItem, "issue"),
    "DLV-": (DeliveryRecord, "delivery_number", "delivery", "delivery_record", DeliveryItem, "delivery"),
    "RPR-": (RepairRecord, "repair_number", "repair", "repair_record", RepairItem, "repair"),
}


class Command(BaseCommand):
    help = "List (default) or erase (--apply) mistaken issue/delivery/repair records with their units and employee."

    def add_arguments(self, parser):
        parser.add_argument("numbers", nargs="+", help="For example ISS-2026-0002 DLV-2026-0029 RPR-2026-0002")
        parser.add_argument("--employee", default="", help="Also delete this employee, when nothing else uses them.")
        parser.add_argument("--apply", action="store_true", help="Really delete.")

    def handle(self, *args, **options):
        records = {}  # prefix -> [record]
        for number in options["numbers"]:
            prefix = number[:4].upper()
            if prefix not in KINDS:
                raise CommandError(f"{number}: only ISS-, DLV- and RPR- records can be removed.")
            model, field = KINDS[prefix][0], KINDS[prefix][1]
            record = model.objects.filter(**{field: number}).first()
            if record is None:
                raise CommandError(f"No record {number}.")
            records.setdefault(prefix, []).append(record)

        # The units on the named records, and the filter that says "a movement of these records".
        units = {}
        mine = Q(movement_type=StockMovement.TYPE_MANUAL_ADD)
        for prefix, found in records.items():
            _model, _field, _rtype, move_fk, item_model, item_fk = KINDS[prefix]
            mine |= Q(**{f"{move_fk}__in": found})
            for item in item_model.objects.filter(**{f"{item_fk}__in": found}).select_related("product_unit"):
                units[item.product_unit_id] = item.product_unit

        problems = []
        for unit in units.values():
            strangers = StockMovement.objects.filter(product_unit=unit).exclude(mine)
            if strangers.exists():
                kinds = ", ".join(sorted(set(strangers.values_list("movement_type", flat=True))))
                problems.append(f"{unit.serial_number} has other history: {kinds}")
            for prefix, (_m, _f, _t, _mf, item_model, item_fk) in KINDS.items():
                others = item_model.objects.filter(product_unit=unit)
                if prefix in records:
                    others = others.exclude(**{f"{item_fk}__in": records[prefix]})
                if others.exists():
                    problems.append(f"{unit.serial_number} is also on another {item_fk} record")
            for model, label in ((ReservationItem, "a reservation"), (ClientReturnItem, "a client return")):
                if model.objects.filter(product_unit=unit).exists():
                    problems.append(f"{unit.serial_number} is on {label}")

        person = None
        if options["employee"]:
            person = InternalParty.objects.filter(kind=InternalParty.KIND_EMPLOYEE, name=options["employee"]).first()
            if person is None:
                raise CommandError(f"No employee named {options['employee']}.")
            issues = IssueRecord.objects.filter(assigned_to=person).exclude(pk__in=[r.pk for r in records.get("ISS-", [])])
            repairs = RepairRecord.objects.filter(source_internal=person).exclude(pk__in=[r.pk for r in records.get("RPR-", [])])
            reservations = ReservationRecord.objects.filter(reserved_for_internal=person)
            if issues.exists() or repairs.exists() or reservations.exists():
                problems.append(
                    f"{person.name} is also used by {issues.count()} other issue(s), {repairs.count()} other repair(s), "
                    f"{reservations.count()} reservation(s)"
                )
        if problems:
            raise CommandError("Nothing deleted. " + "; ".join(sorted(set(problems))))

        for prefix, found in records.items():
            for record in found:
                self.stdout.write(f"{getattr(record, KINDS[prefix][1])}: will be deleted")
        for unit in units.values():
            moves = StockMovement.objects.filter(product_unit=unit).count()
            self.stdout.write(f"  unit {unit.serial_number} ({unit.product}, {unit.get_status_display()}) with {moves} movement(s): will be deleted")
        if person:
            self.stdout.write(f"  employee {person.name}: will be deleted")
        if not options["apply"]:
            self.stdout.write("Nothing deleted. Add --apply to delete these.")
            return

        with transaction.atomic():
            StockMovement.objects.filter(product_unit__in=units.values()).delete()
            for prefix, found in records.items():
                rtype = KINDS[prefix][2]
                ids = [r.pk for r in found]
                RecordChange.objects.filter(record_type=rtype, record_id__in=ids).delete()
                RecordSignature.objects.filter(record_type=rtype, record_id__in=ids).delete()
                for record in found:
                    record.delete()
            for unit in units.values():
                unit.delete()
            if person:
                person.delete()
        self.stdout.write(self.style.SUCCESS("Deleted."))
