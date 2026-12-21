"""Finding duplicate clients and merging them (services.merge_clients,
client_duplicates.find_duplicate_client_pairs, and their API)."""

import time

from django.contrib.auth.models import Group, User
from django.core.exceptions import ValidationError
from django.test import TestCase

from apps.quotes.models import IncomingQuotation, QuotationAlias

from .. import constants
from ..client_duplicates import find_duplicate_client_pairs, old_client_matches
from ..models import (
    Client,
    ClientDuplicateDismissal,
    ClientRequest,
    ClientReturnRecord,
    ClientUpgradeRecord,
    DeliveryRecord,
    ProductUnit,
    RecordChange,
    RepairRecord,
    ReservationRecord,
    Supplier,
    Updater,
)
from ..services import (
    CLIENT_MERGE_SPECIAL,
    client_relations,
    merge_clients,
    unhandled_client_relations,
)
from .helpers import StaffStockTestMixin, react_declarations


class MergeClientsTests(StaffStockTestMixin, TestCase):
    def setUp(self):
        super().setUp()
        self.old = Client.objects.create(name="El Moda", phone="03 111 222", contact_person="Maya")
        self.new = Client.objects.create(name="ElModa Sportswear", client_code="TL-9", email="a@b.com")
        self.u741 = Updater.objects.create(number="741")

    def _records_of(self, client):
        unit = self._unit("MERGE-1")
        unit.owner_client = client
        unit.save()
        return {
            "delivery": DeliveryRecord.objects.create(client=client, customer_name=client.name),
            "reservation": ReservationRecord.objects.create(
                reserved_for=client.name, reserved_for_type=ReservationRecord.TYPE_CLIENT, reserved_for_client=client
            ),
            "repair": RepairRecord.objects.create(source_client=client, vendor=Supplier.objects.create(name="Fix Co")),
            "return": ClientReturnRecord.objects.create(client=client, customer_name=client.name),
            "upgrade": ClientUpgradeRecord.objects.create(
                client=client, client_name=client.name, updater=self.u741
            ),
            "request": ClientRequest.objects.create(client=client),
            "quotation": IncomingQuotation.objects.create(
                message_id="m1", attachment_name="q.pdf", client=client
            ),
            "unit": unit,
        }

    def test_every_relation_to_client_is_moved(self):
        records = self._records_of(self.old)
        QuotationAlias.objects.create(kind="client", text="elmoda", client=self.old)

        result = merge_clients(self.old, self.new, merged_by=self.user)

        for name, record in records.items():
            record.refresh_from_db()
        self.assertEqual(records["delivery"].client, self.new)
        self.assertEqual(records["reservation"].reserved_for_client, self.new)
        self.assertEqual(records["repair"].source_client, self.new)
        self.assertEqual(records["return"].client, self.new)
        self.assertEqual(records["upgrade"].client, self.new)
        self.assertEqual(records["request"].client, self.new)
        self.assertEqual(records["quotation"].client, self.new)
        self.assertEqual(records["unit"].owner_client, self.new)
        self.assertEqual(QuotationAlias.objects.get().client, self.new)
        self.assertEqual(result["moved"]["bim_stock.DeliveryRecord"], 1)
        self.assertEqual(result["moved"]["bim_quotes.QuotationAlias"], 1)
        # The wording of the day is kept on the moved records.
        self.assertEqual(records["delivery"].customer_name, "El Moda")
        self.assertEqual(records["upgrade"].client_name, "El Moda")

    def test_generic_mover_covers_every_relation_to_client(self):
        """A model that gains a foreign key to Client must be movable by
        merge_clients: add it to CLIENT_MERGE_SPECIAL with its own rule if a
        unique rule covers the key; this test fails until that is done."""
        self.assertEqual(unhandled_client_relations(), [])
        labels = {rel.related_model._meta.label for rel in client_relations()}
        self.assertTrue(set(CLIENT_MERGE_SPECIAL) <= labels)
        self.assertTrue(
            {
                "bim_stock.DeliveryRecord",
                "bim_stock.ReservationRecord",
                "bim_stock.RepairRecord",
                "bim_stock.ClientReturnRecord",
                "bim_stock.ClientUpgradeRecord",
                "bim_stock.ClientRequest",
                "bim_stock.ProductUnit",
                "bim_quotes.IncomingQuotation",
                "bim_quotes.QuotationAlias",
            }
            <= labels
        )

    def test_upgrade_conflict_aborts_everything(self):
        records = self._records_of(self.old)
        ClientUpgradeRecord.objects.create(client=self.new, client_name=self.new.name, updater=self.u741)

        with self.assertRaises(ValidationError) as caught:
            merge_clients(self.old, self.new, merged_by=self.user)

        message = " ".join(caught.exception.messages)
        self.assertIn(records["upgrade"].upgrade_number, message)
        self.assertIn("741", message)
        records["delivery"].refresh_from_db()
        self.assertEqual(records["delivery"].client, self.old)
        self.old.refresh_from_db()
        self.assertTrue(self.old.isactive)

    def test_cancelled_upgrade_does_not_conflict(self):
        ClientUpgradeRecord.objects.create(
            client=self.new, client_name=self.new.name, updater=self.u741, status=ClientUpgradeRecord.STATUS_CANCELLED
        )
        upgrade = ClientUpgradeRecord.objects.create(client=self.old, client_name="El Moda", updater=self.u741)

        merge_clients(self.old, self.new, merged_by=self.user)

        upgrade.refresh_from_db()
        self.assertEqual(upgrade.client, self.new)

    def test_blank_fields_are_filled_and_flags_reported(self):
        self.old.group = "El Moda Group"
        self.old.client_code = "OLD-1"
        self.old.is_blacklisted = True
        self.old.save()
        self.new.client_code = ""
        self.new.contact_person = "Keep Me"
        self.new.save()

        result = merge_clients(self.old, self.new, merged_by=self.user)

        self.new.refresh_from_db()
        self.old.refresh_from_db()
        self.assertEqual(self.new.phone, "03 111 222")
        self.assertEqual(self.new.group, "El Moda Group")
        self.assertEqual(self.new.client_code, "OLD-1")
        self.assertEqual(self.new.contact_person, "Keep Me")
        self.assertEqual(self.new.email, "a@b.com")
        self.assertEqual(sorted(result["filled"]), ["Client ID", "Group", "Phone"])
        self.assertFalse(self.new.is_blacklisted)
        self.assertEqual(result["flags_not_copied"], ["Blacklisted"])
        self.assertEqual(self.old.client_code, "")

    def test_source_stays_inactive_with_a_note_and_history(self):
        self.old.notes = "Old note"
        self.old.save()

        merge_clients(self.old, self.new, merged_by=self.user)

        self.old.refresh_from_db()
        self.new.refresh_from_db()
        self.assertFalse(self.old.isactive)
        self.assertTrue(self.old.notes.startswith("Old note\nMerged into ElModa Sportswear (#"))
        self.assertIn("by stock-staff", self.old.notes)
        self.assertIn("Merged from El Moda (#", self.new.notes)
        self.assertTrue(Client.objects.filter(pk=self.old.pk).exists())
        self.assertTrue(RecordChange.objects.filter(record_type="client", record_id=self.old.pk, field_label="Active").exists())

    def test_refuses_same_client_and_inactive_target(self):
        with self.assertRaises(ValidationError):
            merge_clients(self.old, self.old)
        self.new.isactive = False
        self.new.save()
        with self.assertRaises(ValidationError):
            merge_clients(self.old, self.new)

    def test_dismissals_of_the_source_are_removed(self):
        other = Client.objects.create(name="Other")
        ClientDuplicateDismissal.objects.create(client_a=self.old, client_b=other)

        merge_clients(self.old, self.new)

        self.assertFalse(ClientDuplicateDismissal.objects.exists())


class FindDuplicatesTests(TestCase):
    def _pairs(self):
        return {frozenset((p["a"]["name"], p["b"]["name"])): p for p in find_duplicate_client_pairs()}

    def test_the_backlog_examples_are_paired(self):
        names = [
            "El Moda", "ElModa Sportswear", "LU", "Lebanese University Cafeteria", "LU Cafeteria (3)",
            "Molly Churros", "Churross", "The White", "Whitee", "The Jungle", "Jungle",
        ]
        for name in names:
            Client.objects.create(name=name)

        pairs = self._pairs()

        for left, right in (
            ("El Moda", "ElModa Sportswear"),
            ("LU", "Lebanese University Cafeteria"),
            ("LU", "LU Cafeteria (3)"),
            ("Molly Churros", "Churross"),
            ("The White", "Whitee"),
            ("The Jungle", "Jungle"),
        ):
            self.assertIn(frozenset((left, right)), pairs, (left, right))
        keys = [(p["a"]["id"], p["b"]["id"]) for p in find_duplicate_client_pairs()]
        self.assertEqual(len(keys), len(set(keys)))

    def test_unrelated_and_numbered_branches_are_not_paired(self):
        for name in ("Acme Trading", "Beta Bakery", "Pizza Palace 1", "Pizza Palace 2", "Burger House (2)", "Burger House (3)"):
            Client.objects.create(name=name)

        self.assertEqual(self._pairs(), {})

    def test_same_email_or_phone_pairs_different_names(self):
        Client.objects.create(name="Alpha", email="Boss@Shop.com")
        Client.objects.create(name="Zeta", email="boss@shop.com")
        Client.objects.create(name="Mu", phone="+961 3 123 456")
        Client.objects.create(name="Nu", phone="03-123456")

        pairs = self._pairs()

        self.assertIn("Same email", pairs[frozenset(("Alpha", "Zeta"))]["reasons"])
        self.assertIn("Same phone number", pairs[frozenset(("Mu", "Nu"))]["reasons"])

    def test_suggested_target_prefers_the_imported_client(self):
        Client.objects.create(name="El Moda")
        imported = Client.objects.create(name="ElModa Sportswear", client_code="TL-5")

        pair = find_duplicate_client_pairs()[0]

        self.assertEqual(pair["suggested_target_id"], imported.pk)

    def test_inactive_and_dismissed_pairs_are_hidden(self):
        left = Client.objects.create(name="El Moda")
        right = Client.objects.create(name="ElModa Sportswear")
        gone = Client.objects.create(name="ElModa", isactive=False)
        self.assertEqual(len(find_duplicate_client_pairs()), 1)
        self.assertNotIn(gone.pk, {p["a"]["id"] for p in find_duplicate_client_pairs()})

        ClientDuplicateDismissal.objects.create(client_a=left, client_b=right)

        self.assertEqual(find_duplicate_client_pairs(), [])

    def test_two_thousand_clients_are_fast(self):
        import random

        rng = random.Random(7)
        syllables = ["ka", "lo", "mi", "ra", "su", "te", "vo", "ni", "ba", "do", "fe", "gu"]
        Client.objects.bulk_create(
            Client(name=" ".join("".join(rng.choices(syllables, k=3)).title() for _ in range(2)) + f" {n}x")
            for n in range(2000)
        )

        started = time.perf_counter()
        find_duplicate_client_pairs()

        self.assertLess(time.perf_counter() - started, 3.0)


class OldClientMatchTests(TestCase):
    def setUp(self):
        self.old = Client.objects.create(name="Casper & Gambini's")
        self.branches = [
            Client.objects.create(name=f"Casper & Gambini's - {tag}", client_code=f"TL-{n}")
            for n, tag in enumerate(("HO", "DT", "CPU"), start=1)
        ]

    def _by_name(self):
        return {row["client"]["name"]: row for row in old_client_matches()}

    def test_old_client_gets_its_branches_as_candidates(self):
        row = self._by_name()["Casper & Gambini's"]

        self.assertEqual({c["id"] for c in row["candidates"]}, {b.pk for b in self.branches})
        self.assertTrue(all(c["client_code"] and c["score"] > 0 and c["reasons"] for c in row["candidates"]))

    def test_client_without_match_appears_last_with_no_candidates(self):
        lonely = Client.objects.create(name="Zzyzx Quarry")

        rows = old_client_matches()

        self.assertEqual(rows[-1]["client"]["id"], lonely.pk)
        self.assertEqual(rows[-1]["candidates"], [])
        self.assertEqual(rows[0]["client"]["id"], self.old.pk)

    def test_imported_and_inactive_clients_are_never_old(self):
        Client.objects.create(name="Gone Co", isactive=False)

        names = {row["client"]["name"] for row in old_client_matches()}

        self.assertEqual(names, {"Casper & Gambini's"})

    def test_exact_name_ranks_first_and_candidates_are_capped(self):
        exact = Client.objects.create(name="CASPER & GAMBINIS", client_code="TL-9")
        for n in range(10, 18):
            Client.objects.create(name=f"Casper & Gambini's - B{n}", client_code=f"TL-{n}")

        row = self._by_name()["Casper & Gambini's"]

        self.assertEqual(len(row["candidates"]), 5)
        self.assertEqual(row["candidates"][0]["id"], exact.pk)

    def test_dismissed_pairs_are_hidden(self):
        ClientDuplicateDismissal.objects.create(client_a=self.old, client_b=self.branches[0])

        row = self._by_name()["Casper & Gambini's"]

        self.assertEqual({c["id"] for c in row["candidates"]}, {b.pk for b in self.branches[1:]})

    def test_viewer_is_refused_and_support_reads(self):
        viewer = User.objects.create_user(username="old-viewer", password="x")
        viewer.groups.set([Group.objects.get(name="Viewer")])
        support = User.objects.create_user(username="old-support", password="x")
        support.groups.set([Group.objects.get(name="IT Support")])

        self.client.force_login(viewer)
        self.assertEqual(self.client.get("/api/stock/clients/duplicates/old/").status_code, 403)
        self.client.force_login(support)
        response = self.client.get("/api/stock/clients/duplicates/old/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.json()[0]["candidates"]), 3)


class ClientMergeApiTests(StaffStockTestMixin, TestCase):
    def setUp(self):
        super().setUp()
        self.support = User.objects.create_user(username="merge-support", password="x")
        self.support.groups.set([Group.objects.get(name="IT Support")])
        self.viewer = User.objects.create_user(username="merge-viewer", password="x")
        self.viewer.groups.set([Group.objects.get(name="Viewer")])
        self.old = Client.objects.create(name="El Moda")
        self.new = Client.objects.create(name="ElModa Sportswear", client_code="TL-1")
        DeliveryRecord.objects.create(client=self.old, customer_name="El Moda")

    def _post(self, url, data):
        return self.client.post(url, data, content_type="application/json")

    def test_viewer_is_refused_everywhere(self):
        self.client.force_login(self.viewer)

        self.assertEqual(self.client.get("/api/stock/clients/duplicates/").status_code, 403)
        self.assertEqual(self._post("/api/stock/clients/duplicates/dismiss/", {"a": 1, "b": 2}).status_code, 403)
        self.assertEqual(self._post(f"/api/stock/clients/{self.old.pk}/merge/", {"into": self.new.pk}).status_code, 403)
        self.assertEqual(self.client.get("/clients/merge/").status_code, 403)

    def test_permission_is_granted_to_admin_and_support_only(self):
        self.assertTrue(self.support.has_perm(constants.MERGE_CLIENT))
        self.assertFalse(self.viewer.has_perm(constants.MERGE_CLIENT))
        self.assertTrue(Group.objects.get(name="Administrator").permissions.filter(codename="merge_client").exists())
        self.assertFalse(Group.objects.get(name="Viewer").permissions.filter(codename="merge_client").exists())

    def test_list_dismiss_and_merge(self):
        self.client.force_login(self.support)

        pairs = self.client.get("/api/stock/clients/duplicates/").json()
        self.assertEqual(len(pairs), 1)
        self.assertEqual(pairs[0]["suggested_target_id"], self.new.pk)
        self.assertEqual(pairs[0]["a"]["records"] + pairs[0]["b"]["records"], 1)

        merged = self._post(f"/api/stock/clients/{self.old.pk}/merge/", {"into": self.new.pk})
        self.assertEqual(merged.status_code, 200)
        self.assertEqual(merged.json()["moved"], [{"label": "Delivery records", "count": 1}])
        self.assertEqual(self.client.get("/api/stock/clients/duplicates/").json(), [])

    def test_dismiss_hides_the_pair(self):
        self.client.force_login(self.support)

        self.assertEqual(
            self._post("/api/stock/clients/duplicates/dismiss/", {"a": self.new.pk, "b": self.old.pk}).status_code, 200
        )
        self._post("/api/stock/clients/duplicates/dismiss/", {"a": self.old.pk, "b": self.new.pk})

        self.assertEqual(self.client.get("/api/stock/clients/duplicates/").json(), [])
        self.assertEqual(ClientDuplicateDismissal.objects.count(), 1)

    def test_merge_errors_are_400(self):
        self.client.force_login(self.support)

        same = self._post(f"/api/stock/clients/{self.old.pk}/merge/", {"into": self.old.pk})
        missing = self._post(f"/api/stock/clients/{self.old.pk}/merge/", {})

        self.assertEqual(same.status_code, 400)
        self.assertEqual(missing.status_code, 400)


class ClientMergePageSourceTests(TestCase):
    def test_page_and_route_exist(self):
        from .helpers import react_app_source

        source = react_app_source()
        self.assertIn("/clients/merge/", source)
        self.assertIn("canMergeClient", source)
        page = react_declarations("MergeClientsPage")
        self.assertIn("clientDuplicates", page)
        self.assertIn("clientMerge", page)
        self.assertIn("Not the same", react_declarations("DuplicatePairCard"))

    def test_without_client_id_tab_exists(self):
        page = react_declarations("MergeClientsPage")
        self.assertIn("clientDuplicatesOld", page)
        self.assertIn("Without Client ID", page)
        card = react_declarations("OldClientCard")
        self.assertIn("Merge into selected", card)
        self.assertIn("Keep as it is", card)
        self.assertIn("No match found", card)
