"""remove_test_records: erases a mistaken issue, its units and the employee, only when nothing else touches them."""

from io import StringIO

from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import TestCase

from ..models import (
    DeliveryRecord,
    DeliveryItem,
    InternalParty,
    IssueItem,
    IssueRecord,
    ProductUnit,
    RecordChange,
    StockMovement,
)
from .helpers import StaffStockTestMixin


class RemoveTestIssueTests(StaffStockTestMixin, TestCase):
    def setUp(self):
        super().setUp()
        self.person = InternalParty.objects.create(kind="employee", name="Mistake")
        self.unit = self._unit("MISTAKE-1")
        StockMovement.objects.create(
            product_unit=self.unit, product=self.product, movement_type=StockMovement.TYPE_MANUAL_ADD
        )
        self.issue = IssueRecord.objects.create(issue_number="ISS-TEST-1", assigned_to=self.person, issued_to="Mistake")
        IssueItem.objects.create(issue=self.issue, product_unit=self.unit, product=self.product)
        self.unit.status = ProductUnit.STATUS_ISSUED
        self.unit.save()
        StockMovement.objects.create(
            product_unit=self.unit, product=self.product, movement_type=StockMovement.TYPE_ISSUED, issue_record=self.issue
        )
        RecordChange.objects.create(record_type="issue", record_id=self.issue.pk, record_number="ISS-TEST-1", field_label="Notes")

    def _run(self, *args):
        out = StringIO()
        call_command("remove_test_records", "ISS-TEST-1", *args, stdout=out)
        return out.getvalue()

    def test_default_run_only_lists(self):
        text = self._run("--employee", "Mistake")
        self.assertIn("Nothing deleted", text)
        self.assertIn("MISTAKE-1", text)
        self.assertTrue(IssueRecord.objects.filter(issue_number="ISS-TEST-1").exists())

    def test_apply_removes_issue_unit_movements_history_and_employee(self):
        self._run("--employee", "Mistake", "--apply")
        self.assertFalse(IssueRecord.objects.filter(issue_number="ISS-TEST-1").exists())
        self.assertFalse(ProductUnit.objects.filter(serial_number="MISTAKE-1").exists())
        self.assertFalse(StockMovement.objects.filter(product=self.product).exists())
        self.assertFalse(RecordChange.objects.filter(record_number="ISS-TEST-1").exists())
        self.assertFalse(InternalParty.objects.filter(name="Mistake").exists())
        self.assertTrue(InternalParty.objects.filter(name="Rami").exists())  # others stay
        self.assertTrue(self.product.__class__.objects.filter(pk=self.product.pk).exists())

    def test_without_employee_flag_the_employee_stays(self):
        self._run("--apply")
        self.assertTrue(InternalParty.objects.filter(name="Mistake").exists())

    def test_refuses_a_unit_with_other_history(self):
        delivery = DeliveryRecord.objects.create(delivery_number="DLV-X")
        DeliveryItem.objects.create(delivery=delivery, product_unit=self.unit, product=self.product)
        with self.assertRaises(CommandError):
            self._run("--apply")
        self.assertTrue(ProductUnit.objects.filter(serial_number="MISTAKE-1").exists())

    def test_refuses_when_the_employee_has_other_uses(self):
        other = IssueRecord.objects.create(issue_number="ISS-TEST-2", assigned_to=self.person, issued_to="Mistake")
        with self.assertRaises(CommandError):
            self._run("--employee", "Mistake", "--apply")
        self.assertTrue(IssueRecord.objects.filter(pk=other.pk).exists())
        self.assertTrue(IssueRecord.objects.filter(issue_number="ISS-TEST-1").exists())

    def test_removes_a_whole_chain_of_issue_delivery_and_repair_on_one_unit(self):
        from ..models import DeliveryItem, DeliveryRecord, RepairItem, RepairRecord

        repair = RepairRecord.objects.create(repair_number="RPR-TEST-1")
        RepairItem.objects.create(repair=repair, product_unit=self.unit, product=self.product)
        delivery = DeliveryRecord.objects.create(delivery_number="DLV-TEST-1")
        DeliveryItem.objects.create(delivery=delivery, product_unit=self.unit, product=self.product)
        StockMovement.objects.create(
            product_unit=self.unit, product=self.product, movement_type=StockMovement.TYPE_SENT_TO_REPAIR, repair_record=repair
        )
        StockMovement.objects.create(
            product_unit=self.unit, product=self.product, movement_type=StockMovement.TYPE_DELIVERED, delivery_record=delivery
        )
        # Only the issue named: the repair and delivery are other records the unit is on, so it refuses.
        with self.assertRaises(CommandError):
            self._run("--apply")
        out = StringIO()
        call_command("remove_test_records", "ISS-TEST-1", "DLV-TEST-1", "RPR-TEST-1", "--employee", "Mistake", "--apply", stdout=out)
        self.assertFalse(ProductUnit.objects.filter(serial_number="MISTAKE-1").exists())
        self.assertFalse(RepairRecord.objects.filter(repair_number="RPR-TEST-1").exists())
        self.assertFalse(DeliveryRecord.objects.filter(delivery_number="DLV-TEST-1").exists())
        self.assertFalse(InternalParty.objects.filter(name="Mistake").exists())

    def test_only_issue_delivery_and_repair_numbers_are_accepted(self):
        with self.assertRaises(CommandError):
            call_command("remove_test_records", "REC-2026-0001", stdout=StringIO())

    def test_unknown_issue_is_an_error(self):
        with self.assertRaises(CommandError):
            call_command("remove_test_records", "ISS-NOPE", stdout=StringIO())
