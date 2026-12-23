"""Clears the stock records made while testing, keeping the master data.

Deleted: every stock unit, receiving, delivery, reservation, issue, repair, client return and
removal record, every client request, the stock movements, signatures, and the edit history of
those records. Kept: products, brands, categories, groups, suppliers, clients, employees,
updaters, users and the quotation import, and the edit history of clients, groups, updaters and
upgrades. Client upgrade records are kept unless --include-upgrades is given.

It only lists what it would delete unless --apply is given. Before deleting it copies the
database file next to itself (db.backup-<time>.sqlite3). It refuses to run on the production
database.
"""

import sqlite3
from datetime import datetime
from pathlib import Path

from django.core.management.base import BaseCommand, CommandError
from django.db import connection, transaction

from apps.stock.models import (
    ClientRequest,
    ClientReturnRecord,
    ClientUpgradeRecord,
    DeliveryRecord,
    IssueRecord,
    ProductUnit,
    ReceivingRecord,
    RecordChange,
    RecordSignature,
    RemovalRecord,
    RepairRecord,
    ReservationRecord,
    StockMovement,
)

# Edit history of records that stay is kept (RecordChange.record_type).
KEPT_HISTORY_TYPES = ("client", "client_upgrade", "product_group", "updater")

# Children first: items that protect their unit or line go before the unit or line.
CLEAR_ORDER = [
    StockMovement,
    RecordSignature,
    ClientReturnRecord,
    RemovalRecord,
    RepairRecord,
    IssueRecord,
    ReservationRecord,
    DeliveryRecord,
    ReceivingRecord,
    ClientRequest,
    ProductUnit,
]


class Command(BaseCommand):
    help = "List (default) or delete (--apply) the stock records made while testing. Master data is kept."

    def add_arguments(self, parser):
        parser.add_argument("--apply", action="store_true", help="Really delete, after backing up the database.")
        parser.add_argument("--include-upgrades", action="store_true", help="Also delete client upgrade records.")

    def handle(self, *args, **options):
        database = Path(connection.settings_dict["NAME"])
        if "prod" in database.name.lower():
            raise CommandError(f"{database.name} looks like the production database. This command is for dev only.")
        models = CLEAR_ORDER + ([ClientUpgradeRecord] if options["include_upgrades"] else [])

        history = RecordChange.objects.exclude(record_type__in=KEPT_HISTORY_TYPES)
        self.stdout.write(f"Database: {database.name}")
        for model in models:
            self.stdout.write(f"  {model._meta.verbose_name_plural}: {model.objects.count()}")
        self.stdout.write(f"  edit history of those records: {history.count()}")
        if not options["apply"]:
            self.stdout.write("Nothing deleted. Run again with --apply to delete these (a backup is made first).")
            return

        backup = database.with_name(f"db.backup-{datetime.now():%Y%m%d-%H%M%S}.sqlite3")
        source = sqlite3.connect(database)
        target = sqlite3.connect(backup)
        with target:
            source.backup(target)
        source.close()
        target.close()
        self.stdout.write(f"Backup written: {backup.name}")

        with transaction.atomic():
            for model in models:
                model.objects.all().delete()
            history.delete()
        self.stdout.write(self.style.SUCCESS("Done."))
