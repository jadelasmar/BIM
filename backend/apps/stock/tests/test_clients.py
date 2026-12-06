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
from ..tasklogger_import import clean_brand, normalize_name, split_branch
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

    def test_group_is_searchable(self):
        outlet = Client.objects.create(name="Bliss Branch", group="Hayat Doner")
        Client.objects.create(name="Other")

        rows = self.client.get("/api/stock/clients/?q=hayat").json()
        groups = {group["key"]: group for group in global_search(self.user, "hayat")}

        self.assertEqual([(row["name"], row["group"]) for row in rows], [("Bliss Branch", "Hayat Doner")])
        self.assertEqual(groups["clients"]["results"][0]["client_id"], outlet.pk)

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
                "name", "client_code", "group", "notes", "is_silverlight", "is_closed", "is_blacklisted", "isactive"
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

    def test_brand_cleaning_drops_tax_and_legal_clutter(self):
        for raw, brand in (
            ("Kamakan SAL - MOF# 3479883", "Kamakan"),
            ("Fun Food SARL - MOF#: 2008884-601", "Fun Food"),
            ("Antventures S.A.L MOF#79572-601", "Antventures"),
            ("Bakers Nassif and Co SAL", "Bakers Nassif"),
            ("FOOD.COMSARL - MOF# 2379759", "FOOD.COM"),
            ("Mama & Co", "Mama"),
            ("Coffee Drop LLC Al Wasel", "Coffee Drop Al Wasel"),
            ("Global Accurate Solutions FZ-LLC", "Global Accurate Solutions"),
            ("Luxury Gifts - L.L.C.-branch 2", "Luxury Gifts - branch 2"),
            ("Hold FZE", "Hold"),
            ("Premart - SaL - Urban Fresh", "Premart - Urban Fresh"),
            ("Sal's Pizza", "Sal's Pizza"),
            ("Faisal", "Faisal"),
        ):
            self.assertEqual(clean_brand(raw), brand, raw)
        self.assertEqual(split_branch("Dipndip Faqra", "Dipndip"), "Faqra")
        self.assertEqual(split_branch("Dip N Dip - Faqra", "DipnDip"), "Faqra")
        self.assertEqual(split_branch("Kamakan", "Kamakan"), "")
        self.assertIsNone(split_branch("Taratorium", "Tarator"))
        self.assertIsNone(split_branch("Caspresso", "Franchise Plus"))

    def test_new_clients_are_named_brand_dash_branch_and_grouped_by_brand(self):
        report = self._run(
            self._row("S1", "Solo SARL - MOF# 123", "Solo Downtown", silverlight="true", closed="1", black="1"),
            self._row("C1", "Chain", "Chain North"),
            self._row("C2", "chain", "CHAIN"),
            self._row("T1", "Legal Holder SAL", "Trade Name - MOF# 9"),
            self._row("B1", "", "No Company Cafe"),
            self._row("P1", "Pop City SARL", "POPCITY - Sarl Event"),
            self._row("N1", "Digits", "Digits 2"),
            apply=True,
        )

        self.assertIn("Brand - Branch: 4, brand only: 1, trade name as it is: 1", report)
        self.assertIn("no company (business name): 1", report)
        solo = Client.objects.get(client_code="S1")
        self.assertEqual(
            (solo.name, solo.group, solo.notes, solo.isactive, solo.is_silverlight, solo.is_closed,
             solo.is_blacklisted),
            ("Solo - Downtown", "Solo", "", True, True, True, True),
        )
        self.assertEqual(
            {client.client_code: (client.name, client.group, client.notes) for client in Client.objects.exclude(client_code="S1")},
            {
                "C1": ("Chain - North", "Chain", ""),
                "C2": ("Chain", "Chain", ""),
                "T1": ("Trade Name", "Legal Holder", "Trade Name - MOF# 9"),
                "B1": ("No Company Cafe", "", ""),
                "P1": ("Pop City - Event", "Pop City", "POPCITY - Sarl Event"),
                "N1": ("Digits - 2", "Digits", ""),
            },
        )

    def test_existing_clients_only_get_code_silverlight_and_group(self):
        existing = Client.objects.create(name="Joe's  Cafe", isactive=False)
        coded = Client.objects.create(name="Renamed Here", client_code="CODE1", group="Kept", is_closed=True)
        chain = Client.objects.create(name="Hayat Doner")
        brand_only = Client.objects.create(name="Tezkar")
        trade = Client.objects.create(name="Kamakan")
        Client.objects.create(name="El Moda Sportswear")
        Client.objects.create(name="ElModa Sportswear")
        Client.objects.create(name="LU Cafeteria")
        Client.objects.create(name="Lebanese University Cafeteria")
        rows = (
            self._row("J1", " joes cafe ", silverlight="true", closed="1", black="1"),
            self._row("code1", "Old Spelling"),
            self._row("H1", "Hayat Doner SAL - MOF# 1", "Hayat Doner Bliss"),
            self._row("H2", "Hayat Doner SAL - MOF# 1", "Hayat Doner Zalka"),
            self._row("K1", "Kamakan SAL - MOF# 3479883", "Kamakan"),
            self._row("T1", "Tezkar", "Tezkar Hamra"),
        )

        report = self._run(*rows, apply=True)

        for client in (existing, coded, chain, brand_only, trade):
            client.refresh_from_db()
        self.assertEqual(
            (existing.name, existing.client_code, existing.group, existing.is_silverlight,
             existing.is_closed, existing.is_blacklisted, existing.isactive),
            ("Joe's  Cafe", "J1", "joes cafe", True, False, False, False),
        )
        self.assertEqual((coded.name, coded.group, coded.is_closed), ("Renamed Here", "Kept", True))
        self.assertEqual((chain.client_code, chain.group, chain.is_closed), ("", "Hayat Doner", False))
        self.assertEqual((brand_only.client_code, brand_only.group), ("T1", "Tezkar"))
        self.assertEqual((trade.client_code, trade.group), ("K1", "Kamakan"))
        self.assertEqual(
            sorted(Client.objects.filter(group="Hayat Doner").exclude(pk=chain.pk).values_list("name", flat=True)),
            ["Hayat Doner - Bliss", "Hayat Doner - Zalka"],
        )
        for expected in (
            "matched a closed company, not applied",
            "matched a blacklisted company, not applied",
            "Hayat Doner: Group=Hayat Doner",
            "Hayat Doner: 2 rows have this brand",
            "Tezkar <- Tezkar [T1] by brand",
            "Kamakan <- Kamakan SAL - MOF# 3479883 [K1] by name",
            "El Moda Sportswear / ElModa Sportswear: same letters",
            "LU Cafeteria / Lebanese University Cafeteria: initials",
            "Hayat Doner / new client Hayat Doner - Bliss",
        ):
            self.assertIn(expected, report)
        self.assertTrue(RecordChange.objects.filter(record_type="client", record_id=chain.pk).exists())

        state, history = self._state(), RecordChange.objects.count()
        again = self._run(*rows, apply=True)

        self.assertEqual((self._state(), RecordChange.objects.count()), (state, history))
        self.assertIn("Clients created: 0", again)
        self.assertIn("(changed: 0)", again)
        self.assertIn("Group only set: 0", again)

    def test_shared_names_get_the_client_id_and_a_repeated_id_imports_once(self):
        Client.objects.create(name="Twin")
        Client.objects.create(name="twin.")
        Client.objects.create(name="Taken", client_code="T0")
        rows = (
            self._row("A1", "Twin"),
            self._row("A2", "Taken"),
            self._row("A3", "Chain SAL", "Chain - Branch"),
            self._row("A4", "Chain", "chain branch."),
            self._row("DUP", "First"),
            self._row("dup", "Second"),
            ("A7", "  ", "  ", "false", "0", "0"),
            self._row("A8", "Odd", closed="maybe"),
        )

        for attempt in range(2):
            report = self._run(*rows, apply=True)

            self.assertEqual(
                sorted(Client.objects.exclude(client_code="T0").exclude(client_code="").values_list("name", flat=True)),
                ["Chain - Branch (A3)", "Chain - branch (A4)", "First", "Taken (A2)"],
            )
            self.assertEqual(Client.objects.count(), 7)
            self.assertIn("Rows skipped: 2", report)
            self.assertIn("Rows ambiguous (skipped): 2", report)
            self.assertIn("shared name, Client ID appended: " + ("3" if attempt == 0 else "0"), report)
        for reason in (
            "name matches 2 existing clients", "Client ID dup appears on 2 rows; the first one is imported",
            "no usable name", "unreadable value in is_closed",
        ):
            self.assertIn(reason, report)

    def test_a_brand_names_an_existing_client_only_through_exactly_one_open_row(self):
        single, closed_only, shared = (Client.objects.create(name=n) for n in ("Tezkar", "Dipndip", "Mixed"))
        rows = (
            self._row("T1", "Tezkar", "Tezkar Hamra"),
            self._row("D1", "Dipndip", "Dipndip Faqra", closed="1"),
            self._row("M1", "Mixed", "Mixed North"),
            self._row("M2", "Mixed", "Mixed South"),
            self._row("L1", "Spaced Out LLC", "Spaced Out L.L.C. Zalka"),
            self._row("L2", "Hold FZ-LLC", "Hold FZE"),
        )

        report = self._run(*rows, apply=True)

        for client in (single, closed_only, shared):
            client.refresh_from_db()
        self.assertEqual((single.client_code, single.group), ("T1", "Tezkar"))
        self.assertEqual((closed_only.client_code, closed_only.group), ("", "Dipndip"))
        self.assertEqual((shared.client_code, shared.group), ("", "Mixed"))
        self.assertTrue(Client.objects.filter(name="Dipndip - Faqra", is_closed=True).exists())
        self.assertTrue(Client.objects.filter(name="Spaced Out - Zalka").exists())
        self.assertTrue(Client.objects.filter(name="Hold", group="Hold").exists())
        self.assertIn("Dipndip: 1 rows have this brand", report)
