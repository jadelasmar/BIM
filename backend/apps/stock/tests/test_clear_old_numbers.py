from importlib import import_module

from django.apps import apps
from django.test import TestCase

from apps.stock.models import ClientRequest, DeliveryRecord, ReceivingRecord, RecordChange

migration = import_module("apps.stock.migrations.0060_clear_old_record_numbers")


class ClearOldRecordNumbersTests(TestCase):
    def test_an_invoiced_order_stays_invoiced_without_its_number(self):
        request = ClientRequest(invoice_date="2026-12-01")
        self.assertEqual(request.ready_stage, ClientRequest.STATUS_INVOICED)

    def test_numbers_are_blanked_and_kept_in_history(self):
        delivery = DeliveryRecord.objects.create(customer_name="Makhlouf", invoice_number="26-1093")
        receiving = ReceivingRecord.objects.create(po_number="PO-7")
        untouched = DeliveryRecord.objects.create(customer_name="Ladky")

        migration.clear_numbers(apps, None)

        delivery.refresh_from_db()
        receiving.refresh_from_db()
        self.assertEqual((delivery.invoice_number, delivery.customer_name), ("", "Makhlouf"))
        self.assertEqual(receiving.po_number, "")
        self.assertEqual(
            sorted(RecordChange.objects.values_list("record_type", "record_id", "old_value", "new_value")),
            [("delivery", delivery.pk, "26-1093", ""), ("receiving", receiving.pk, "PO-7", "")],
        )
        self.assertFalse(RecordChange.objects.filter(record_type="delivery", record_id=untouched.pk).exists())
