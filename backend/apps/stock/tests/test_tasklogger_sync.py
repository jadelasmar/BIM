"""The Tasklogger client sync: model fields, the HTTP client, the sync rules, the API."""

from django.contrib.auth.models import Group
from django.test import TestCase

from ..models import Client
from ..roles import prepare_bimpos_groups
from ..services import merge_clients
from .helpers import StaffStockTestMixin


class TaskloggerFieldsTests(StaffStockTestMixin, TestCase):
    def test_fields_default_empty(self):
        client = Client.objects.create(name="Acme")
        self.assertIsNone(client.tasklogger_id)
        self.assertEqual(client.tasklogger_name, "")

    def test_merge_hands_tasklogger_id_to_kept_client(self):
        source = Client.objects.create(name="Old", tasklogger_id=9278, tasklogger_name="***Old")
        target = Client.objects.create(name="New")
        merge_clients(source, target)
        source.refresh_from_db()
        target.refresh_from_db()
        self.assertEqual(target.tasklogger_id, 9278)
        self.assertEqual(target.tasklogger_name, "***Old")
        self.assertIsNone(source.tasklogger_id)
        self.assertEqual(source.tasklogger_name, "")

    def test_merge_keeps_target_tasklogger_id(self):
        source = Client.objects.create(name="Old", tasklogger_id=1, tasklogger_name="Old")
        target = Client.objects.create(name="New", tasklogger_id=2, tasklogger_name="New")
        merge_clients(source, target)
        source.refresh_from_db()
        target.refresh_from_db()
        self.assertEqual(target.tasklogger_id, 2)
        self.assertEqual(target.tasklogger_name, "New")
        self.assertIsNone(source.tasklogger_id)

    def test_admin_and_it_support_get_sync_clients(self):
        prepare_bimpos_groups()
        codename = "sync_clients"
        self.assertTrue(Group.objects.get(name="Administrator").permissions.filter(codename=codename).exists())
        self.assertTrue(Group.objects.get(name="IT Support").permissions.filter(codename=codename).exists())
        self.assertFalse(Group.objects.get(name="Viewer").permissions.filter(codename=codename).exists())
