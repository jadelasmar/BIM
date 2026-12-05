"""Client markers (Client ID, Silverlight, Closed, Blacklisted), their pickers
and lists, and the Tasklogger import."""

import csv
import tempfile
from io import StringIO
from pathlib import Path

from django.contrib.auth.models import Group, User
from django.core.management import call_command
from django.test import TestCase

from ..models import Client, DeliveryRecord, RecordChange, RepairRecord, ReservationRecord
from ..selectors import client_count, client_markers, global_search
from ..tasklogger_import import normalize_name
from .helpers import InventoryApiTestCase, react_declarations

COLUMNS = ("client_id", "company", "business_name", "is_silverlight", "is_closed", "is_black_listed")


class ClientMarkerApiTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(username="marker-support", password="test-pass")
        self.user.groups.set([Group.objects.get(name="IT Support")])
        self.client.force_login(self.user)

    def _post(self, **data):
        return self.client.post("/api/stock/clients/", data, content_type="application/json")

    def test_code_is_optional_and_unique_when_set(self):
        self.assertEqual(self._post(name="No Code One").status_code, 201)
        self.assertEqual(self._post(name="No Code Two").status_code, 201)
        self.assertEqual(self._post(name="Acme", client_code=" ACM1 ").json()["client_code"], "ACM1")

        taken = self._post(name="Beta", client_code="acm1")

        self.assertEqual(taken.status_code, 400)
        self.assertIn("already belongs to Acme", taken.json()["client_code"][0])

    def test_edits_are_logged_and_active_is_separate(self):
        acme = Client.objects.create(name="Acme")

        response = self.client.patch(
            f"/api/stock/clients/{acme.pk}/",
            {"client_code": "ACM1", "is_silverlight": True, "is_closed": True, "is_blacklisted": True},
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 200, response.content)
        acme.refresh_from_db()
        self.assertTrue(acme.isactive and acme.is_closed)
        history = self.client.get(f"/api/stock/record-history/?type=client&id={acme.pk}").json()
        self.assertEqual(
            {row["field_label"] for row in history},
            {"Client ID", "Silverlight", "Closed", "Blacklisted"},
        )
        self.assertEqual({row.changed_by for row in RecordChange.objects.all()}, {self.user})

    def test_list_searches_by_code_and_keeps_closed_clients(self):
        Client.objects.create(name="Acme", client_code="ZZQ9", is_closed=True)
        Client.objects.create(name="Beta")

        rows = self.client.get("/api/stock/clients/?q=zzq").json()

        self.assertEqual([(row["name"], row["is_closed"]) for row in rows], [("Acme", True)])

    def test_global_search_always_finds_closed_clients(self):
        closed = Client.objects.create(
            name="Old Cafe", client_code="OLD1", is_closed=True, isactive=False
        )

        for query in ("Old Cafe", "old1"):
            groups = {group["key"]: group for group in global_search(self.user, query)}
            self.assertEqual(groups["clients"]["results"][0]["client_id"], closed.pk)

    def test_page_data_markers_and_open_count(self):
        marked = Client.objects.create(name="Acme", is_silverlight=True, is_blacklisted=True)
        closed = Client.objects.create(name="Beta", is_closed=True)
        Client.objects.create(name="Plain")

        self.assertEqual(client_markers(), {str(marked.pk): "sb", str(closed.pk): "c"})
        self.assertEqual(client_count(), 2)
        self.assertEqual(
            self.client.get("/clients/").context["initial_data"]["clientMarkers"], client_markers()
        )


class ClosedClientRecordsTests(InventoryApiTestCase):
    def test_a_closed_clients_records_stay_listed(self):
        user = self._user_with_permissions(
            "view_deliveryrecord", "view_reservationrecord", "view_repairrecord",
            "view_clientreturnrecord",
        )
        self.client.force_login(user)
        _unit, delivery, _item = self._sold_unit_with_delivery(customer_name="Gone Co")
        gone = delivery.client
        reservation = ReservationRecord.objects.create(
            reserved_for=gone.name, reserved_for_type=ReservationRecord.TYPE_CLIENT,
            reserved_for_client=gone, reserved_by=user,
        )
        repair = RepairRecord.objects.create(source_client=gone, repair_reason="Screen")
        other = Client.objects.create(name="Other")
        DeliveryRecord.objects.create(client=other, customer_name="Other", delivery_date=delivery.delivery_date)
        Client.objects.filter(pk=gone.pk).update(is_closed=True)

        for endpoint, expected in (
            ("deliveries", [delivery.pk]),
            ("reservations", [reservation.pk]),
            ("repairs", [repair.pk]),
            ("client-returns", []),
        ):
            with self.subTest(endpoint):
                rows = self.client.get(f"/api/stock/{endpoint}/?client={gone.pk}").json()
                self.assertEqual([row["id"] for row in rows], expected)
                self.assertEqual(self.client.get(f"/api/stock/{endpoint}/?client=x").json(), [])


class ClientPickerSourceTests(TestCase):
    def test_picker_hides_closed_until_included_and_warns_without_blocking(self):
        picker = react_declarations("ClientPicker")

        self.assertIn("useState(false)", picker)
        self.assertIn("includeClosed ? undefined : (client) => flagsOf(client).is_closed", picker)
        self.assertIn("Include closed", picker)
        self.assertIn("warnBlacklisted && selectedFlags?.is_blacklisted", picker)
        self.assertNotIn("disabled={selectedFlags", picker)

    def test_reservations_deliveries_and_requests_warn(self):
        for name in ("CreateDeliveryPage", "CreateClientRequestPage", "ReservedForPicker"):
            with self.subTest(name):
                source = react_declarations(name)
                self.assertIn("<ClientPicker", source)
                self.assertIn("warnBlacklisted", source)
        self.assertNotIn("warnBlacklisted", react_declarations("RepairSourcePicker"))


class TaskloggerImportTests(TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / "companies.csv"

    def _row(self, client_id, company, business_name=None, silverlight="false", closed="0", black="0"):
        return (client_id, company, business_name or company, silverlight, closed, black)

    def _run(self, *rows, apply=False):
        with open(self.path, "w", encoding="utf-8-sig", newline="") as handle:
            writer = csv.writer(handle)
            writer.writerow(COLUMNS)
            writer.writerows(rows)
        out = StringIO()
        call_command("import_tasklogger_clients", str(self.path), *(["--apply"] if apply else []), stdout=out)
        return out.getvalue()

    def _state(self):
        return list(
            Client.objects.order_by("pk").values_list(
                "name", "client_code", "notes", "is_silverlight", "is_closed", "is_blacklisted", "isactive"
            )
        )

    def test_names_match_ignoring_case_spaces_and_punctuation(self):
        self.assertEqual(normalize_name("  Joe's   S.A.R.L "), normalize_name("joes sarl"))
        self.assertNotEqual(normalize_name("Joes"), normalize_name("Joe Two"))

    def test_dry_run_writes_nothing(self):
        report = self._run(self._row("A1", "Acme"))

        self.assertIn("DRY RUN", report)
        self.assertIn("Clients would be created: 1", report)
        self.assertFalse(Client.objects.exists())

    def test_create_and_match_with_markers_then_a_second_run_changes_nothing(self):
        existing = Client.objects.create(name="Joe's  Cafe", isactive=False, is_closed=True)
        coded = Client.objects.create(name="Renamed Here", client_code="CODE1")
        Client.objects.create(name="Not In File")
        rows = (
            self._row("J1", " joes cafe ", silverlight="true", black="1"),
            self._row("code1", "Old Spelling", closed="1"),
            self._row("N1", "New Co", "New Co Downtown", closed="1"),
            self._row("N2", "Same Co", "SAME CO"),
        )

        report = self._run(*rows, apply=True)

        existing.refresh_from_db()
        self.assertEqual(
            (existing.name, existing.client_code, existing.isactive, existing.is_closed,
             existing.is_silverlight, existing.is_blacklisted),
            ("Joe's  Cafe", "J1", False, False, True, True),
        )
        coded.refresh_from_db()
        self.assertEqual((coded.name, coded.client_code, coded.is_closed), ("Renamed Here", "CODE1", True))
        new = Client.objects.get(client_code="N1")
        self.assertEqual((new.notes, new.is_closed, new.isactive), ("New Co Downtown", True, True))
        self.assertEqual(Client.objects.get(client_code="N2").notes, "")
        self.assertIn("Clients created: 2", report)
        self.assertIn("Client IDs filled on existing clients: 1", report)
        self.assertIn("Joe's  Cafe <- joes cafe", report)
        self.assertIn("  Not In File", report)
        self.assertTrue(RecordChange.objects.filter(record_type="client", record_id=existing.pk).exists())

        state, history = self._state(), RecordChange.objects.count()
        again = self._run(*rows, apply=True)

        self.assertEqual((self._state(), RecordChange.objects.count()), (state, history))
        self.assertIn("Clients created: 0", again)
        self.assertIn("Existing clients matched: 4 (changed: 0)", again)

    def test_anything_doubtful_is_skipped_and_reported_never_guessed(self):
        Client.objects.create(name="Twin")
        Client.objects.create(name="twin.")
        Client.objects.create(name="Taken", client_code="T0")
        Client.objects.create(name="Chain")
        before = self._state()
        rows = (
            self._row("A1", "Twin"),
            self._row("A2", "Taken"),
            self._row("A3", "Chain", "Chain North"),
            self._row("A4", "Chain", "Chain South"),
            self._row("A5", "Fresh", "Fresh One"),
            self._row("A6", "Fresh", "Fresh Two"),
            self._row("DUP", "First"),
            self._row("dup", "Second"),
            self._row("A7", "  "),
            self._row("A8", "Odd", closed="maybe"),
        )

        for _attempt in range(2):
            report = self._run(*rows, apply=True)

            self.assertEqual(self._state(), before)
            self.assertIn("Rows skipped: 2", report)
            self.assertIn("Rows ambiguous (skipped): 8", report)
        for reason in (
            "name matches 2 existing clients", "which already has Client ID T0",
            "2 rows share this company name", "Client ID DUP appears on 2 rows",
            "no company name", "unreadable value in is_closed",
        ):
            self.assertIn(reason, report)
