"""Client markers (Client ID, Silverlight, Closed, Blacklisted), their pickers
and lists, and the Tasklogger import."""

import csv
import json
import shutil
import subprocess
import tempfile
from io import StringIO
from pathlib import Path

from django.conf import settings
from django.contrib.auth.models import Group, User
from django.core.management import CommandError, call_command
from django.test import TestCase

from ..models import Client, DeliveryRecord, RecordChange, RepairRecord, ReservationRecord
from ..selectors import client_count, client_markers, global_search
from ..tasklogger_import import clean_brand, normalize_name, similarity, split_branch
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


class ClientPickerSearchRuleTests(TestCase):
    """The picker's search rules, run for real: Node imports utils/clientSearch.js."""

    CLIENTS = [
        {"id": 1, "name": "Zed Cafe", "client_code": "ZED101", "group": "Zed Brand"},
        {"id": 2, "name": "Old Bakery", "client_code": "OLD202", "group": "Crumbs", "is_closed": True},
        {"id": 3, "name": "Old Bakery - Two", "client_code": "OLD303", "group": "Crumbs", "is_closed": True},
        {"id": 4, "name": "Plain", "client_code": "", "group": ""},
    ]

    def search(self, query, include_closed=False):
        node = shutil.which("node")
        if not node:
            self.skipTest("node is not installed")
        module = (Path(settings.BASE_DIR).parent / "frontend/src/utils/clientSearch.js").as_uri()
        hidden = "undefined" if include_closed else "(client) => Boolean(client.is_closed)"
        script = (
            f"import {{ searchClients }} from {json.dumps(module)};"
            f"const r = searchClients({json.dumps(self.CLIENTS)}, {json.dumps(query)}, {hidden});"
            "console.log(JSON.stringify({ ...r, matches: r.matches.map((c) => c.id) }));"
        )
        done = subprocess.run(
            [node, "--input-type=module", "-e", script], capture_output=True, text=True, check=True
        )
        return json.loads(done.stdout)

    def test_matches_name_client_id_and_group(self):
        for query in ("zed caf", "ZED101", "zed1", "zed brand"):
            with self.subTest(query):
                result = self.search(query)
                self.assertEqual(result["matches"], [1])

    def test_only_closed_matches_offers_to_show_them_not_create(self):
        for query in ("old bak", "OLD303", "crumbs"):
            with self.subTest(query):
                result = self.search(query)
                self.assertEqual(result["matches"], [])
                self.assertGreater(result["closedMatches"], 0)
        self.assertEqual(self.search("crumbs")["closedMatches"], 2)
        included = self.search("crumbs", include_closed=True)
        self.assertEqual((included["matches"], included["closedMatches"]), ([2, 3], 0))

    def test_exact_closed_name_is_pointed_out_beside_open_matches(self):
        self.CLIENTS = self.CLIENTS + [{"id": 5, "name": "Old Bakery Express"}]
        result = self.search("old bakery")
        self.assertEqual((result["matches"], result["closedMatches"]), ([5], 2))
        self.assertEqual(self.search("old bak")["closedMatches"], 0)

    def test_create_unless_exact_name_or_client_id(self):
        # Partial matches (name, Client ID or Group) no longer block Create.
        for query in ("zed caf", "zed brand", "old bak", "crumbs", "Cafe 24", "Brand New Place"):
            with self.subTest(query):
                result = self.search(query)
                self.assertTrue(result["canCreate"])
                self.assertEqual(result["emptyText"], "No matches found.")
        # An exact name blocks it, case and spacing aside, open or closed.
        for query in ("Zed Cafe", " zed CAFE ", "old bakery", "Plain", "Old Bakery - Two"):
            with self.subTest(query):
                self.assertFalse(self.search(query)["canCreate"])
        self.assertFalse(self.search("old bakery", include_closed=True)["canCreate"])
        # Anything that looks like a Client ID blocks it, known or not.
        for query in ("ZED101", "zed1", "ABC123", "abc1", " Xyz999 "):
            with self.subTest(query):
                result = self.search(query)
                self.assertFalse(result["canCreate"])
                self.assertEqual(result["emptyText"], "No client with that ID")
        self.assertFalse(self.search("")["canCreate"])


class ClientPickerSourceTests(TestCase):
    def test_picker_hides_closed_until_included_and_warns_without_blocking(self):
        picker = react_declarations("ClientPicker")

        self.assertIn("useState(false)", picker)
        self.assertIn("includeClosed ? undefined : (client) => flagsOf(client).is_closed", picker)
        self.assertIn("Include closed", picker)
        self.assertIn("search={searchClients}", picker)
        self.assertIn("filterClients(offered, search)", react_declarations("UpdaterRolloutPage"))
        self.assertIn("onShowHidden={() => setIncludeClosed(true)}", picker)
        self.assertIn("closed ${count === 1 ?", picker)
        self.assertIn("warnBlacklisted && selectedFlags?.is_blacklisted", picker)
        self.assertNotIn("disabled={selectedFlags", picker)

    def test_nothing_is_offered_before_the_client_list_arrives(self):
        self.assertIn("options === NOT_LOADED", react_declarations("ClientPicker"))
        self.assertIn("isNew && !loading", react_declarations("SearchableCreatableSelect"))
        self.assertIn("clients: NOT_LOADED", react_declarations("usePartyLookups"))
        self.assertIn("useState(NOT_LOADED)", react_declarations("CreateDeliveryPage"))

    def test_reservations_deliveries_and_requests_warn(self):
        for name in ("CreateDeliveryPage", "CreateClientRequestPage", "ReservedForPicker"):
            with self.subTest(name):
                source = react_declarations(name)
                self.assertIn("<ClientPicker", source)
                self.assertIn("warnBlacklisted", source)
        self.assertNotIn("warnBlacklisted", react_declarations("RepairSourcePicker"))


class TaskloggerImportTests(TestCase):
    """The import works from two review files the user edits: tests make them with
    make_tasklogger_review, edit them like the user would, then import."""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.path = self.folder / "companies.csv"
        self.open_path = self.folder / "review-open-companies.csv"
        self.existing_path = self.folder / "review-existing-clients.csv"

    def _row(self, client_id, company, business_name=None, silverlight="false", closed="0", black="0"):
        return (client_id, company, business_name or company, silverlight, closed, black)

    def _source(self, *rows):
        with open(self.path, "w", encoding="utf-8-sig", newline="") as handle:
            writer = csv.writer(handle)
            writer.writerow(COLUMNS)
            writer.writerows(rows)

    def _review(self, *rows, force=False):
        self._source(*rows)
        out = StringIO()
        call_command("make_tasklogger_review", str(self.path), *(["--force"] if force else []), stdout=out)
        return out.getvalue()

    def _edit(self, path, edit):
        """edit(row) for every row of a review file; the file is written back as it was."""
        with open(path, encoding="utf-8-sig", newline="") as handle:
            reader = csv.DictReader(handle)
            columns, rows = reader.fieldnames, list(reader)
        for row in rows:
            edit(row)
        with open(path, "w", encoding="utf-8-sig", newline="") as handle:
            writer = csv.DictWriter(handle, fieldnames=columns)
            writer.writeheader()
            writer.writerows(rows)

    def _read(self, path):
        with open(path, encoding="utf-8-sig", newline="") as handle:
            return list(csv.DictReader(handle))

    def _approve(self, **names):
        """Set approved_name by Client ID."""
        self._edit(self.open_path, lambda row: row.update(approved_name=names.get(row["client_id"], row["approved_name"])))

    def _import(self, apply=False):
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
        self.assertEqual(similarity(["Casper & Gambini's"], ["casper gambinis"]), 1.0)
        self.assertLess(similarity(["Tezkar"], ["Dipndip"]), 0.5)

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

    def test_review_file_proposes_names_flags_and_sorts_flagged_first(self):
        Client.objects.create(name="Hayat Doner")
        Client.objects.create(name="Twin")
        report = self._review(
            self._row("Z1", "Zeta SARL - MOF# 1", "Zeta Downtown"),
            self._row("H1", "Hayat Doner SAL", "Hayat Doner Bliss"),
            self._row("S1", "Solo", "Solo", silverlight="true"),
            self._row("B1", "Black Co", "Black Co North", black="1"),
            self._row("T1", "Chain", "Trade Name"),
            self._row("G1", "Hiboucou", "Hiboucou Aley"),
            self._row("G2", "Hibouco", "Hibouco Jal"),
            self._row("W1", "Twin", "Twin"),
            self._row("W2", "Twin Two", "Twin"),
            self._row("X1", "Gone", "Gone Cafe", closed="1"),
            ("Z1", "Zeta Again", "Zeta Again", "false", "0", "0"),
        )

        rows = self._read(self.open_path)
        by_id = {row["client_id"]: row for row in rows}

        self.assertEqual(self.open_path.read_bytes()[:3], b"\xef\xbb\xbf")
        self.assertEqual(set(by_id), {"Z1", "H1", "S1", "B1", "T1", "G1", "G2", "W1", "W2"})
        zeta = by_id["Z1"]
        self.assertEqual(
            (zeta["proposed_brand"], zeta["proposed_branch"], zeta["proposed_name"], zeta["proposed_group"], zeta["flags"]),
            ("Zeta", "Downtown", "Zeta - Downtown", "Zeta", ""),
        )
        self.assertEqual((zeta["approved_name"], zeta["approved_group"], zeta["link_existing_client"]), ("Zeta - Downtown", "Zeta", ""))
        self.assertEqual(by_id["H1"]["existing_bim_client"], "Hayat Doner")
        self.assertEqual(by_id["H1"]["flags"], "POSSIBLE_EXISTING")
        self.assertEqual(by_id["S1"]["flags"], "SILVERLIGHT")
        self.assertEqual(by_id["B1"]["flags"], "BLACKLISTED")
        self.assertEqual(by_id["T1"]["flags"], "NOT_BRAND_BRANCH")
        self.assertIn("GROUP_SPELLING_VARIANT", by_id["G1"]["flags"])
        self.assertIn("GROUP_SPELLING_VARIANT", by_id["G2"]["flags"])
        self.assertEqual(by_id["W1"]["flags"], "POSSIBLE_EXISTING;NAME_COLLISION")
        self.assertIn("NAME_COLLISION", by_id["W2"]["flags"])
        flagged = [bool(row["flags"]) for row in rows]
        self.assertEqual(flagged, sorted(flagged, reverse=True))
        self.assertEqual([row["client_id"] for row in rows if not row["flags"]], ["Z1"])
        for expected in ("Open rows for review: 9", "NAME_COLLISION: 2", "SILVERLIGHT: 1", "Rows repeating an earlier Client ID, left out: 1"):
            self.assertIn(expected, report)

        existing = {row["bim_client"]: row for row in self._read(self.existing_path)}
        self.assertEqual(set(existing), {"Hayat Doner", "Twin"})
        self.assertEqual(existing["Hayat Doner"]["confirm_client_id"], "")
        self.assertEqual(existing["Hayat Doner"]["candidate_1_client_id"], "H1")
        self.assertEqual(existing["Hayat Doner"]["candidate_1_status"], "open")
        self.assertFalse(Client.objects.exclude(name__in=["Hayat Doner", "Twin"]).exists())

    def test_review_files_are_never_replaced_unless_forced(self):
        self._review(self._row("A1", "Acme"))
        self._approve(A1="Edited By Hand")

        with self.assertRaises(CommandError):
            self._review(self._row("A1", "Acme"))
        self.assertEqual(self._read(self.open_path)[0]["approved_name"], "Edited By Hand")

        self._review(self._row("A1", "Acme"), force=True)
        self.assertEqual(self._read(self.open_path)[0]["approved_name"], "Acme")

    def test_open_rows_are_created_exactly_as_approved_and_closed_rows_with_cleaned_names(self):
        rows = (
            self._row("S1", "Solo SARL - MOF# 123", "Solo Downtown", silverlight="true", black="1"),
            self._row("C1", "Chain", "Chain North"),
            self._row("O1", "Old Place SAL", "Old Place Hamra", closed="1", silverlight="true"),
            self._row("O2", "Old Place SAL", "Old Place Hamra", closed="1"),
            self._row("O3", "Solo SARL", "Solo - Downtown", closed="1"),
            self._row("O4", "", "   ", closed="1"),
            self._row("C2", "Chain", "Chain South", closed="1"),
        )
        self._review(*rows)
        self._edit(self.open_path, lambda row: row.update(approved_group="Hand Group") if row["client_id"] == "C1" else None)
        self._approve(S1="Solo (Downtown)")

        dry = self._import()
        self.assertIn("DRY RUN", dry)
        self.assertIn("Clients would be created: 6", dry)
        self.assertFalse(Client.objects.exists())

        report = self._import(apply=True)

        self.assertIn("Rows skipped: 1", report)
        by_code = {client.client_code: client for client in Client.objects.all()}
        self.assertEqual(set(by_code), {"S1", "C1", "C2", "O1", "O2", "O3"})
        solo = by_code["S1"]
        self.assertEqual(
            (solo.name, solo.group, solo.isactive, solo.is_silverlight, solo.is_closed, solo.is_blacklisted),
            ("Solo (Downtown)", "Solo", True, True, False, True),
        )
        self.assertEqual((by_code["C1"].name, by_code["C1"].group), ("Chain - North", "Hand Group"))
        self.assertEqual(
            {code: (by_code[code].name, by_code[code].group, by_code[code].is_closed) for code in ("O1", "O2", "O3")},
            {
                "O1": ("Old Place - Hamra (O1)", "Old Place", True),
                "O2": ("Old Place - Hamra (O2)", "Old Place", True),
                "O3": ("Solo - Downtown (O3)", "Solo", True),
            },
        )
        self.assertTrue(by_code["O1"].is_silverlight)
        self.assertEqual((by_code["C2"].name, by_code["C2"].group), ("Chain - South", "Hand Group"))

        state, history = self._state(), RecordChange.objects.count()
        again = self._import(apply=True)

        self.assertEqual((self._state(), RecordChange.objects.count()), (state, history))
        self.assertIn("Clients created: 0", again)
        self.assertIn("Rows already imported (found by Client ID): 6", again)

    def test_a_group_held_by_one_client_is_left_blank_and_a_shared_group_is_kept(self):
        joes = Client.objects.create(name="Joe's Cafe")
        self._review(
            self._row("S1", "Solo SARL", "Solo Downtown"),
            self._row("P1", "Pair SAL", "Pair North"),
            self._row("P2", "Pair SAL", "Pair South"),
            self._row("J1", "Joes Cafe", "Joes Cafe"),
            self._row("R1", "Reviewed", "Reviewed One"),
            self._row("R2", "Reviewed", "Reviewed Two"),
            self._row("C1", "Pair SAL", "Pair East", closed="1"),
            self._row("C2", "Lonely", "Lonely Place", closed="1"),
        )
        # A reviewed group is held to the same rule: R1 is moved to a group nobody else has.
        self._edit(self.open_path, lambda row: row.update(approved_group="Moved") if row["client_id"] == "R1" else None)
        self._edit(
            self.open_path,
            lambda row: row.update(link_existing_client="Joe's Cafe") if row["client_id"] == "J1" else None,
        )

        dry = self._import()
        self.assertIn("Groups with 2+ clients: 1; left blank because only one client holds them: 5", dry)
        self.assertFalse(Client.objects.exclude(pk=joes.pk).exists())

        self._import(apply=True)

        joes.refresh_from_db()
        groups = {client.client_code: client.group for client in Client.objects.exclude(pk=joes.pk)}
        self.assertEqual(
            groups,
            {"S1": "", "P1": "Pair", "P2": "Pair", "R1": "", "R2": "", "C1": "Pair", "C2": ""},
        )
        self.assertEqual((joes.client_code, joes.group), ("J1", ""))

    def test_a_shared_group_counts_clients_found_by_name_and_clients_linked(self):
        Client.objects.create(name="Twin Two")
        linked = Client.objects.create(name="Twin Existing")
        self._review(
            self._row("T1", "Twin Two", "Twin Two North"),
            self._row("T2", "Twin Two", "Twin Two Link"),
        )
        self._edit(
            self.open_path,
            lambda row: row.update(link_existing_client="Twin Existing") if row["client_id"] == "T2" else None,
        )

        self._import(apply=True)

        linked.refresh_from_db()
        # T1 is created, "Twin Two" (unlinked, named like the brand) is given the Group, T2 links: 3 clients.
        self.assertEqual(linked.group, "Twin Two")
        self.assertEqual(
            {c.name: c.group for c in Client.objects.all()},
            {"Twin Two": "Twin Two", "Twin Existing": "Twin Two", "Twin Two - North": "Twin Two"},
        )

    def test_new_clients_get_the_tasklogger_company_in_their_notes(self):
        self._review(
            self._row("A1", "Acme SARL - MOF# 12", "Acme Hamra SARL - MOF# 12"),
            self._row("A2", "Plain Co", "Plain Co"),
            self._row("A3", "Gone SAL", "Gone Place", closed="1"),
        )
        self._import(apply=True)

        notes = {client.client_code: client.notes for client in Client.objects.all()}
        self.assertEqual(notes["A1"], "Acme Hamra SARL - MOF# 12 (Tasklogger company: Acme SARL - MOF# 12)")
        self.assertEqual(notes["A2"], "Plain Co (Tasklogger company: Plain Co)")
        self.assertEqual(notes["A3"], "Tasklogger company: Gone SAL")

    def test_a_closed_names_group_that_is_too_long_is_refused(self):
        self._review(self._row("A1", "Acme"), self._row("A2", "Acme Old", "Acme Old Place", closed="1"))
        longest = Client._meta.get_field("group").max_length
        (self.folder / "closed-names.csv").write_text(
            "client_id,name,group" + chr(10) + "A2,Acme - Old," + "G" * (longest + 1) + chr(10), encoding="utf-8"
        )

        out = StringIO()
        with self.assertRaises(CommandError):
            call_command("import_tasklogger_clients", str(self.path), "--apply", stdout=out)
        self.assertIn("closed-names.csv line 2 [A2]: group is too long", out.getvalue())
        self.assertFalse(Client.objects.exists())

    def test_the_groups_report_lists_only_groups_with_two_or_more_clients(self):
        self._review(
            self._row("P1", "Pair SAL", "Pair North"),
            self._row("P2", "Pair SAL", "Pair South"),
            self._row("S1", "Solo", "Solo Place"),
        )
        target = self.folder / "review-groups.csv"
        out = StringIO()
        call_command("import_tasklogger_clients", str(self.path), "--groups-report", str(target), stdout=out)

        rows = self._read(target)
        self.assertEqual(len(rows), 1)
        self.assertEqual(
            (rows[0]["group"], rows[0]["client_count"], rows[0]["client_names"], rows[0]["client_ids"], rows[0]["tasklogger_companies"]),
            ("Pair", "2", "Pair - North | Pair - South", "P1 | P2", "Pair SAL"),
        )
        self.assertFalse(Client.objects.exists())

    def test_it_refuses_blank_or_duplicated_names_and_lists_the_rows(self):
        Client.objects.create(name="Taken")
        self._review(
            self._row("A1", "Alpha"),
            self._row("A2", "Beta"),
            self._row("A3", "Gamma"),
            self._row("A4", "Delta"),
            self._row("A5", "Epsilon"),
        )
        self._approve(A1="", A2="Same", A3="same.", A5="TAKEN")
        before = self._state()

        for apply in (False, True):
            out = StringIO()
            with self.assertRaises(CommandError):
                call_command("import_tasklogger_clients", str(self.path), *(["--apply"] if apply else []), stdout=out)
            report = out.getvalue()
            for expected in (
                "line 2 [A1]: approved_name is blank",
                "approved_name 'Same' is used by 2 rows: line 3 [A2]; line 6 [A3]",
                "[A5]: approved_name 'TAKEN' is already the name of client Taken",
            ):
                self.assertIn(expected, report)
            self.assertNotIn("[A4]", report)
            self.assertEqual(self._state(), before)

    def test_it_refuses_open_rows_missing_from_the_review_file(self):
        self._review(self._row("A1", "Alpha"))
        self._source(self._row("A1", "Alpha"), self._row("A2", "Beta"))
        out = StringIO()

        with self.assertRaises(CommandError):
            call_command("import_tasklogger_clients", str(self.path), stdout=out)

        self.assertIn("1 open rows of the Tasklogger file are not in it: A2", out.getvalue())

    def test_a_link_updates_the_existing_client_and_never_renames_it(self):
        joes = Client.objects.create(name="Joe's Cafe", isactive=False)
        hayat = Client.objects.create(name="Hayat Doner")
        coded = Client.objects.create(name="Has Code", client_code="OLD1")
        self._review(
            self._row("J1", "Joes Cafe", "Joes Cafe", silverlight="true", black="1"),
            self._row("H1", "Hayat Doner", "Hayat Doner Bliss"),
            self._row("H2", "Hayat Doner", "Hayat Doner Zalka"),
            self._row("N1", "Nobody", "Nobody"),
            self._row("K1", "Keeper", "Keeper One", closed="1", silverlight="true", black="1"),
        )
        self._edit(
            self.open_path,
            lambda row: row.update(link_existing_client={"J1": "Joe's Cafe", "H1": "yes"}.get(row["client_id"], "")),
        )
        self._edit(
            self.existing_path,
            lambda row: row.update(confirm_client_id="K1") if row["bim_client"] == "Has Code" else None,
        )

        out = StringIO()
        with self.assertRaises(CommandError):
            call_command("import_tasklogger_clients", str(self.path), "--apply", stdout=out)
        self.assertIn("the client already has Client ID OLD1", out.getvalue())
        self.assertFalse(Client.objects.filter(client_code="J1").exists())

        coded.client_code = ""
        coded.save()
        report = self._import(apply=True)

        for client in (joes, hayat, coded):
            client.refresh_from_db()
        self.assertEqual(
            (joes.name, joes.client_code, joes.group, joes.is_silverlight, joes.is_blacklisted, joes.is_closed, joes.isactive),
            ("Joe's Cafe", "J1", "", True, True, False, False),
        )
        self.assertEqual((hayat.name, hayat.client_code, hayat.group), ("Hayat Doner", "H1", "Hayat Doner"))
        self.assertEqual(
            (coded.name, coded.client_code, coded.group, coded.is_closed, coded.is_silverlight, coded.is_blacklisted),
            ("Has Code", "K1", "", True, True, True),
        )
        self.assertEqual(
            sorted(Client.objects.exclude(pk__in=[joes.pk, hayat.pk, coded.pk]).values_list("name", "client_code")),
            [("Hayat Doner - Zalka", "H2"), ("Nobody", "N1")],
        )
        self.assertIn("Existing clients linked: 3 (changed: 3)", report)
        self.assertTrue(RecordChange.objects.filter(record_type="client", record_id=joes.pk).exists())

        state, history = self._state(), RecordChange.objects.count()
        again = self._import(apply=True)

        self.assertEqual((self._state(), RecordChange.objects.count()), (state, history))
        self.assertIn("(changed: 0)", again)
        self.assertIn("Clients created: 0", again)

    def test_conflicting_links_are_refused(self):
        one = Client.objects.create(name="One")
        Client.objects.create(name="Two")
        self._review(self._row("A1", "Alpha"), self._row("A2", "Beta"), self._row("A3", "Gamma", closed="1"))
        self._edit(
            self.open_path,
            lambda row: row.update(link_existing_client={"A1": "One", "A2": "One", "A9": "x"}.get(row["client_id"], "")),
        )
        self._edit(
            self.existing_path,
            lambda row: row.update(confirm_client_id="ZZZ" if row["bim_client"] == "Two" else ""),
        )
        out = StringIO()

        with self.assertRaises(CommandError):
            call_command("import_tasklogger_clients", str(self.path), "--apply", stdout=out)

        report = out.getvalue()
        self.assertIn("One is already linked to [A1]", report)
        self.assertIn("confirm_client_id 'ZZZ' is not in the Tasklogger file", report)
        self.assertEqual(Client.objects.count(), 2)
        one.refresh_from_db()
        self.assertEqual(one.client_code, "")

    def test_excluded_rows_are_left_out_and_a_repeated_id_is_created_without_one(self):
        self._review(
            self._row("A1", "Alpha"),
            self._row("T1", "Test Co"),
            self._row("D1", "Dar SARL", "Dar HO"),
            self._row("d1", "Dar SARL", "Dar Mtayleb"),
        )
        excluded = self.folder / "excluded-rows.csv"
        excluded.write_text("client_id,reason" + chr(10) + "T1,test account" + chr(10) + "ZZ9,gone" + chr(10), encoding="utf-8")
        out = StringIO()

        with self.assertRaises(CommandError):
            call_command("import_tasklogger_clients", str(self.path), stdout=out)
        self.assertIn("[ZZ9]: not in the Tasklogger file", out.getvalue())

        excluded.write_text("client_id,reason" + chr(10) + "T1,test account" + chr(10), encoding="utf-8")
        self._edit(self.open_path, lambda row: row.update(approved_name="") if row["client_id"] == "T1" else None)
        report = self._import(apply=True)

        self.assertEqual(
            sorted(Client.objects.values_list("name", "client_code")),
            [("Alpha", "A1"), ("Dar - HO", "D1"), ("Dar - Mtayleb", "")],
        )
        self.assertIn("Rows excluded (test and junk): 1", report)
        self.assertIn("created without one: 1", report)
        state = self._state()
        again = self._import(apply=True)
        self.assertEqual(self._state(), state)
        self.assertIn("Clients created: 0", again)

    def test_unlinked_clients_named_like_a_brand_get_the_group_and_closed_rows_use_the_names_file(self):
        chain = Client.objects.create(name="Hayat Doner")
        has_group = Client.objects.create(name="Chain Two", group="Mine")
        other = Client.objects.create(name="Unrelated")
        self._review(
            self._row("H1", "Hayat Doner SAL", "Hayat Doner Bliss"),
            self._row("K1", "Chain Two", "Chain Two North"),
            self._row("X1", "Hibouco SARL", "24/7 -Twenty Four Seven - Gemayzeh", closed="1"),
            self._row("X2", "Other SARL", "Other Place", closed="1"),
            self._row("Z1", "Brand Z", "Brand Z North"),
            self._row("Z2", "", "Brand Z", closed="1"),
        )
        names = self.folder / "closed-names.csv"
        names.write_text("client_id,name,group" + chr(10) + "X1,24/7 - Gemayzeh,24/7" + chr(10), encoding="utf-8")

        report = self._import(apply=True)

        for client in (chain, has_group, other):
            client.refresh_from_db()
        self.assertEqual((chain.group, chain.client_code, chain.name), ("Hayat Doner", "", "Hayat Doner"))
        self.assertEqual((has_group.group, other.group), ("Mine", ""))
        self.assertEqual(
            {c.client_code: (c.name, c.group) for c in Client.objects.exclude(pk__in=[chain.pk, has_group.pk, other.pk])},
            {"H1": ("Hayat Doner - Bliss", "Hayat Doner"), "K1": ("Chain Two - North", ""),
             "X1": ("24/7 - Gemayzeh", ""), "X2": ("Other - Place", ""),
             "Z1": ("Brand Z - North", "Brand Z"), "Z2": ("Brand Z", "Brand Z")},
        )
        self.assertIn("given a Group: 1 (left alone: 2)", report)
        self.assertIn("Closed names changed by the brand naming rules: 1", report)
        state = self._state()
        again = self._import(apply=True)
        self.assertEqual(self._state(), state)
        self.assertIn("given a Group: 0", again)

