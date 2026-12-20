from datetime import date
from io import StringIO

from django.core.management import call_command
from django.test import TestCase

from ..models import Client, ClientUpgradeRecord, Updater


class CancelScheduledUpgradesCommandTests(TestCase):
    def setUp(self):
        self.client_a = Client.objects.create(name="Client A")
        self.updater = Updater.objects.create(number="741")

    def _record(self, status, upgrade_date):
        return ClientUpgradeRecord.objects.create(
            client=self.client_a,
            client_name=self.client_a.name,
            status=status,
            updater=self.updater if upgrade_date else None,
            upgrade_date=upgrade_date,
        )

    def _run(self, *args):
        out = StringIO()
        call_command("cancel_scheduled_upgrades", *args, stdout=out)
        return out.getvalue()

    def test_dry_run_changes_nothing(self):
        scheduled = self._record(ClientUpgradeRecord.STATUS_NEEDS_UPGRADE, date(2026, 12, 22))

        output = self._run()

        scheduled.refresh_from_db()
        self.assertEqual(scheduled.status, ClientUpgradeRecord.STATUS_NEEDS_UPGRADE)
        self.assertIn("1 scheduled", output)
        self.assertIn("Dry run", output)

    def test_apply_cancels_only_scheduled_upgrades_with_a_reason(self):
        scheduled = self._record(ClientUpgradeRecord.STATUS_NEEDS_UPGRADE, date(2026, 12, 22))
        overdue = self._record(ClientUpgradeRecord.STATUS_NEEDS_UPGRADE, date(2026, 11, 1))
        unscheduled = self._record(ClientUpgradeRecord.STATUS_NEEDS_UPGRADE, None)
        done = self._record(ClientUpgradeRecord.STATUS_UPGRADED, date(2026, 10, 1))

        output = self._run("--apply", "--reason", "Fresh start")

        for record in (scheduled, overdue, unscheduled, done):
            record.refresh_from_db()
        self.assertEqual(scheduled.status, ClientUpgradeRecord.STATUS_CANCELLED)
        self.assertEqual(overdue.status, ClientUpgradeRecord.STATUS_CANCELLED)
        self.assertEqual(scheduled.cancel_reason, "Fresh start")
        self.assertFalse(scheduled.isactive)
        self.assertEqual(unscheduled.status, ClientUpgradeRecord.STATUS_NEEDS_UPGRADE)
        self.assertEqual(done.status, ClientUpgradeRecord.STATUS_UPGRADED)
        self.assertIn("Cancelled 2", output)

    def test_apply_twice_is_harmless(self):
        self._record(ClientUpgradeRecord.STATUS_NEEDS_UPGRADE, date(2026, 12, 22))
        self._run("--apply")

        output = self._run("--apply")

        self.assertIn("0 scheduled", output)
