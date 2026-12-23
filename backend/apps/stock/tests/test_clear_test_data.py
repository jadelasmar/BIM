"""The clear_test_data command: lists by default, keeps master data, refuses production."""

from io import StringIO
from unittest import mock

from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import TestCase

from ..models import Client, ProductUnit, RecordChange, StockMovement
from .helpers import StaffStockTestMixin


class ClearTestDataTests(StaffStockTestMixin, TestCase):
    def setUp(self):
        super().setUp()
        self.unit = self._unit("SN1")
        StockMovement.objects.create(
            product_unit=self.unit, product=self.product, movement_type=StockMovement.TYPE_MANUAL_ADD
        )
        RecordChange.objects.create(record_type="delivery", record_id=1, field_label="Notes")
        RecordChange.objects.create(record_type="client", record_id=1, field_label="Name")
        Client.objects.create(name="Acme")

    def _run(self, *args):
        out = StringIO()
        call_command("clear_test_data", *args, stdout=out)
        return out.getvalue()

    def test_default_run_only_lists(self):
        text = self._run()
        self.assertIn("Nothing deleted", text)
        self.assertEqual(ProductUnit.objects.count(), 1)

    def test_apply_clears_stock_records_and_keeps_master_data(self):
        # The test database has no file to copy; the backup step is only checked to run.
        with mock.patch("sqlite3.connect") as connect, mock.patch(
            "django.db.connection.settings_dict", {"NAME": "dev-test.sqlite3"}
        ):
            self._run("--apply")
        self.assertTrue(connect.called)
        self.assertEqual(ProductUnit.objects.count(), 0)
        self.assertEqual(StockMovement.objects.count(), 0)
        self.assertEqual(list(RecordChange.objects.values_list("record_type", flat=True)), ["client"])
        self.assertEqual(Client.objects.count(), 1)
        self.assertEqual(self.product.__class__.objects.count(), 1)
        self.assertEqual(self.employee.__class__.objects.count(), 1)

    def test_refuses_the_production_database(self):
        with mock.patch("django.db.connection.settings_dict", {"NAME": "db_prod.sqlite3"}):
            with self.assertRaises(CommandError):
                self._run("--apply")
        self.assertEqual(ProductUnit.objects.count(), 1)
