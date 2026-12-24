"""The demo data command runs end to end and can be cleared again."""

from io import StringIO

from django.core.management import call_command
from django.test import TestCase

from ..models import ClientReturnRecord, DeliveryRecord


class SeedDemoDataTests(TestCase):
    def test_seeds_then_clears(self):
        call_command("seed_demo_data", stdout=StringIO())
        self.assertTrue(ClientReturnRecord.objects.exists())
        self.assertTrue(DeliveryRecord.objects.exists())
        call_command("seed_demo_data", "--clear", stdout=StringIO())
        self.assertFalse(ClientReturnRecord.objects.exists())
