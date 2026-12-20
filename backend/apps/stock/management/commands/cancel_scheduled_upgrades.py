from django.core.management.base import BaseCommand
from django.db import transaction

from apps.stock.models import ClientUpgradeRecord
from apps.stock.services import cancel_client_upgrade_record

DEFAULT_REASON = "Cleared before the new upgrade scheduling went live"


class Command(BaseCommand):
    help = (
        "Cancel every scheduled client upgrade (still needed and with a planned date, overdue ones"
        " included). Uses the same cancel as the Cancel button, so records stay with their reason."
        " Upgrades without a date and finished upgrades are left alone. Dry run unless --apply is given."
    )

    def add_arguments(self, parser):
        parser.add_argument("--apply", action="store_true", help="Write the changes (default: report only).")
        parser.add_argument("--reason", default=DEFAULT_REASON, help="Cancel reason saved on each record.")

    def handle(self, *args, **options):
        scheduled = ClientUpgradeRecord.objects.filter(
            status=ClientUpgradeRecord.STATUS_NEEDS_UPGRADE,
            upgrade_date__isnull=False,
        )
        count = scheduled.count()
        self.stdout.write(f"{count} scheduled upgrade(s) found.")
        if not options["apply"]:
            self.stdout.write("Dry run: nothing changed. Run again with --apply to cancel them.")
            return
        with transaction.atomic():
            for upgrade in scheduled.select_for_update():
                cancel_client_upgrade_record(upgrade, cancel_reason=options["reason"])
        self.stdout.write(self.style.SUCCESS(f"Cancelled {count} scheduled upgrade(s)."))
