from django.contrib.auth.models import Permission, User
from django.db import connection
from django.test import TestCase
from django.test.utils import CaptureQueriesContext

from ..services import (
    create_delivery_record,
    create_issue_record,
    create_receiving_record,
    create_repair_record,
    create_reservation_record,
)
from ..models import (
    Brand,
    Category,
    Client,
    ClientReturnRecord,
    DeliveryRecord,
    IssueRecord,
    Product,
    ProductGroup,
    ProductModel,
    ProductUnit,
    ReceivingRecord,
    RemovalRecord,
    RepairRecord,
    ClientUpgradeRecord,
    Updater,
    ReservationRecord,
    Supplier,
)
from .helpers import StaffStockTestMixin, InventoryApiTestCase


class GlobalSearchApiTests(InventoryApiTestCase):
    def test_global_search_finds_client_upgrades(self):
        client_obj = Client.objects.create(name="Searchable Upgrade Client")
        ClientUpgradeRecord.objects.create(
            client=client_obj,
            client_name=client_obj.name,
            updater=Updater.objects.create(number="ZetaUpdater"),
        )
        viewer = self._user_with_permissions("view_clientupgraderecord")
        self.client.force_login(viewer)

        found = self.client.get("/api/stock/search/", {"q": "ZetaUpdater"}).json()
        groups = {group["key"]: group for group in found["groups"]}

        self.assertIn("client_upgrades", groups)
        self.assertEqual(groups["client_upgrades"]["results"][0]["title"][:4], "UPG-")

    def test_global_search_requires_minimum_query_length(self):
        user = self._user_with_permissions("view_product")
        self.client.force_login(user)

        response = self.client.get("/api/stock/search/", {"q": "c"})

        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["groups"], [])

    def test_global_search_matches_product_by_name_sku_and_barcode(self):
        user = self._user_with_permissions("view_product")
        self.client.force_login(user)

        for query in ("Canon", self.product.sku, "BAR-CANON-L100"):
            response = self.client.get("/api/stock/search/", {"q": query})
            self.assertEqual(response.status_code, 200, response.content)
            groups = {group["key"]: group for group in response.json()["groups"]}
            self.assertIn("products", groups, query)
            self.assertEqual(groups["products"]["count"], 1)
            self.assertEqual(groups["products"]["results"][0]["id"], self.product.pk)
            self.assertEqual(
                groups["products"]["results"][0]["href"],
                f"/inventory/products/{self.product.pk}/",
            )

    def test_global_search_omits_groups_the_user_cannot_view(self):
        # _user_with_permissions() only adds explicit permissions, but new
        # users auto-join the "Viewer" group (see accounts.signals) which
        # grants every view_* permission -- clear it here so this user
        # genuinely has only view_product, or the omission being tested
        # would never actually happen.
        user = self._user_with_permissions("view_product")
        user.groups.clear()
        self.client.force_login(user)

        response = self.client.get("/api/stock/search/", {"q": "Gulf Networks"})

        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["groups"], [])

    def test_global_search_covers_every_record_type_for_a_fully_permissioned_user(self):
        user = self._user_with_permissions(
            "view_supplier",
            "view_client",
            "view_receivingrecord",
            "view_deliveryrecord",
            "view_reservationrecord",
            "view_issuerecord",
            "view_repairrecord",
            "view_removalrecord",
            "view_clientreturnrecord",
        )
        marker = "Zephyr9000"
        client_obj = Client.objects.create(name=f"{marker} Client")
        supplier_obj = Supplier.objects.create(name=f"{marker} Supplier")
        receiving = ReceivingRecord.objects.create(po_number=f"PO-{marker}")
        delivery = DeliveryRecord.objects.create(
            customer_name=f"{marker} Customer",
            invoice_number=f"INV-{marker}",
        )
        reservation = ReservationRecord.objects.create(reserved_for=f"{marker} Team")
        issue = IssueRecord.objects.create(issued_to=f"{marker} Tech")
        repair = RepairRecord.objects.create(repair_reason=f"{marker} diagnosis")
        removal = RemovalRecord.objects.create(
            reason=RemovalRecord.REASON_OTHER,
            notes=f"{marker} notes",
        )
        client_return = ClientReturnRecord.objects.create(
            customer_name=f"{marker} Customer",
            received_from=f"{marker} Person",
        )
        self.client.force_login(user)

        response = self.client.get("/api/stock/search/", {"q": marker})

        self.assertEqual(response.status_code, 200, response.content)
        groups = {group["key"]: group for group in response.json()["groups"]}
        self.assertNotIn("products", groups)
        self.assertEqual(groups["clients"]["results"][0]["id"], client_obj.pk)
        self.assertEqual(groups["suppliers"]["results"][0]["id"], supplier_obj.pk)
        self.assertEqual(groups["receiving_records"]["results"][0]["id"], receiving.pk)
        self.assertEqual(groups["delivery_records"]["results"][0]["id"], delivery.pk)
        self.assertEqual(groups["reservations"]["results"][0]["id"], reservation.pk)
        self.assertEqual(groups["temporary_assignments"]["results"][0]["id"], issue.pk)
        self.assertEqual(groups["repairs"]["results"][0]["id"], repair.pk)
        self.assertEqual(groups["removals"]["results"][0]["id"], removal.pk)
        self.assertEqual(groups["client_returns"]["results"][0]["id"], client_return.pk)


class SearchStockCountTests(TestCase):
    """Product and group search results carry the available / in-stock counts and
    a link to the available units; the unit list can be limited to a group."""

    def setUp(self):
        category = Category.objects.create(name="Drawers")
        brand = Brand.objects.create(brandname="Posiflex")
        self.group = ProductGroup.objects.create(name="Cash drawers")
        self.product = self._product(category, brand, "CR1", self.group)
        self.empty = self._product(category, brand, "CR2", None)
        retired = self._product(category, brand, "CR3", self.group)
        retired.isactive = False
        retired.save()
        statuses = ("available", "available", "reserved", "issued", "repair", "sold", "removed", "inactive")
        for number, status in enumerate(statuses):
            ProductUnit.objects.create(product=self.product, serial_number=f"SSC-{number}", status=status)
        ProductUnit.objects.create(product=self.product, serial_number="SSC-OFF", isactive=False)
        ProductUnit.objects.create(product=retired, serial_number="SSC-RETIRED")

    def _product(self, category, brand, name, group):
        model = ProductModel.objects.create(brand=brand, modelname=name)
        return Product.objects.create(descript=f"Cash drawer {name}", category=category, model=model, group=group)

    def _login(self, *codenames):
        user = User.objects.create_user(username="counter", password="test-pass")
        user.groups.clear()
        user.user_permissions.set(Permission.objects.filter(codename__in=codenames))
        self.client.force_login(user)

    def _search(self):
        response = self.client.get("/api/stock/search/", {"q": "cash"})
        self.assertEqual(response.status_code, 200, response.content)
        return {group["key"]: group["results"] for group in response.json()["groups"]}

    def test_product_and_group_results_carry_counts_and_unit_links(self):
        self._login("view_product", "view_productgroup", "view_productunit")
        groups = self._search()
        products = {result["id"]: result for result in groups["products"]}

        result = products[self.product.pk]
        self.assertEqual((result["available_units"], result["total_units"]), (2, 5))
        self.assertEqual(
            (result["available_units"], result["total_units"]),
            (self.product.available_units, self.product.total_units),
        )
        self.assertEqual(
            result["units_href"], f"/inventory/?view=units&product={self.product.pk}&status=available"
        )
        self.assertEqual(
            (products[self.empty.pk]["available_units"], products[self.empty.pk]["total_units"]), (0, 0)
        )

        group = groups["product_groups"][0]
        # The retired member's unit does not count toward its group.
        self.assertEqual((group["available_units"], group["total_units"]), (2, 5))
        self.assertEqual(group["units_href"], f"/inventory/?view=units&group={self.group.pk}&status=available")

    def test_no_unit_link_without_stock_unit_access(self):
        self._login("view_product", "view_productgroup")
        groups = self._search()
        for result in groups["products"] + groups["product_groups"]:
            self.assertEqual(result["units_href"], "")

    def test_counts_do_not_add_a_query_per_product(self):
        self._login("view_product", "view_productgroup", "view_productunit")
        with CaptureQueriesContext(connection) as before:
            self._search()
        category = self.product.category
        brand = self.product.model.brand
        for number in range(3):
            extra = self._product(category, brand, f"X{number}", None)
            ProductUnit.objects.create(product=extra, serial_number=f"SSC-X{number}")
        with CaptureQueriesContext(connection) as after:
            self._search()
        self.assertEqual(len(after), len(before))

    def test_unit_list_can_be_limited_to_a_groups_active_members(self):
        self._login("view_productunit")
        response = self.client.get("/api/stock/product-units/", {"group": self.group.pk, "status": "available"})
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual({row["serial_number"] for row in response.json()}, {"SSC-0", "SSC-1"})


class PartyNameSearchTests(StaffStockTestMixin, TestCase):
    """Record list search and global search match the names of the people and
    companies on a record, including a party renamed after the record was made."""

    def setUp(self):
        super().setUp()
        self.supplier = Supplier.objects.create(name="Northwind Supply")
        receiving = create_receiving_record(
            supplier=self.supplier,
            items=[{"product": self.product, "quantity": 4, "serial_numbers": ["PNS-1", "PNS-2", "PNS-3", "PNS-4"]}],
        )
        units = [ProductUnit.objects.get(serial_number=f"PNS-{number}") for number in range(1, 5)]
        self.delivery = create_delivery_record(
            unit_ids=[units[0].pk], client_name_input="Cedar Cafe", receiver_name="Walid Receiver"
        )
        self.reservation = create_reservation_record(
            unit_ids=[units[1].pk],
            reserved_for_type=ReservationRecord.TYPE_CLIENT,
            client_name_input="Harbor Hotel",
        )
        self.issue = create_issue_record(unit_ids=[units[2].pk], assigned_to=self.employee)
        self.repair = create_repair_record(
            unit_ids=[units[3].pk],
            repair_reason="Broken",
            vendor_name_input="Fix Co",
            source=RepairRecord.SOURCE_INTERNAL_PARTY,
            source_internal_name_input="Maya",
        )
        self.client_repair = create_repair_record(
            client_items=[{"product": self.product, "serial_number": "PNS-OWNED"}],
            source=RepairRecord.SOURCE_CLIENT_ITEM,
            source_client_name_input="Olive Bakery",
            repair_reason="Screen",
            vendor_name_input="Fix Co",
        )
        self.receiving = receiving
        self.client.force_login(
            User.objects.create_superuser(username="pns-admin", email="pns@example.com", password="test-pass")
        )

    def _cases(self):
        """(query, list url, global search group, record) for every party name."""
        return (
            ("northwind", "receiving-records", "receiving_records", self.receiving),
            ("cedar", "deliveries", "delivery_records", self.delivery),
            ("walid", "deliveries", "delivery_records", self.delivery),
            ("harbor", "reservations", "reservations", self.reservation),
            ("rami", "issues", "temporary_assignments", self.issue),
            ("fix co", "repairs", "repairs", self.repair),
            ("maya", "repairs", "repairs", self.repair),
            ("olive", "repairs", "repairs", self.client_repair),
        )

    def _assert_found(self, query, url, group_key, record):
        listed = self.client.get(f"/api/stock/{url}/", {"q": query}).json()
        self.assertIn(record.pk, [row["id"] for row in listed], f"{url} list search: {query}")
        self.assertEqual(len(listed), len({row["id"] for row in listed}), "no duplicate rows")
        groups = {g["key"]: g for g in self.client.get("/api/stock/search/", {"q": query}).json()["groups"]}
        self.assertIn(group_key, groups, f"global search: {query}")
        self.assertIn(record.pk, [row["id"] for row in groups[group_key]["results"]], f"global search: {query}")

    def test_list_and_global_search_match_party_names(self):
        for case in self._cases():
            with self.subTest(query=case[0]):
                self._assert_found(*case)

    def test_a_renamed_party_is_found_by_its_new_name(self):
        Client.objects.filter(name="Harbor Hotel").update(name="Lagoon Resort")
        self.employee.name = "Ramona"
        self.employee.save(update_fields=("name",))

        self._assert_found("lagoon", "reservations", "reservations", self.reservation)
        self._assert_found("ramona", "issues", "temporary_assignments", self.issue)


class SerialSearchTests(StaffStockTestMixin, TestCase):
    """Global search finds units by any part of the serial, best match first,
    links them to the serial lookup page and stays a fixed number of queries."""

    def setUp(self):
        super().setUp()
        self._unit("QX-77-LONG")
        self._unit("AQX-77")
        self._unit("QX-77")
        self._login("view_product", "view_productunit")

    def _units(self, query):
        groups = {g["key"]: g for g in self.client.get("/api/stock/search/", {"q": query}).json()["groups"]}
        return groups["stock_units"]

    def test_exact_serial_comes_first_then_prefix_matches(self):
        group = self._units("qx-77")

        self.assertEqual([row["title"] for row in group["results"]], ["QX-77", "QX-77-LONG", "AQX-77"])

    def test_unit_results_open_the_serial_lookup_page(self):
        unit = ProductUnit.objects.get(serial_number="QX-77")
        result = self._units("QX-77")["results"][0]

        self.assertEqual(result["href"], f"/serial-lookup/?q=QX-77&unit={unit.pk}")

    def test_unit_results_add_no_query_per_unit(self):
        with CaptureQueriesContext(connection) as one:
            self._units("QX-77-LONG")
        for number in range(4):
            unit = self._unit(f"QX-77-LONG-{number}")
            create_issue_record(unit_ids=[unit.pk], assigned_to=self.employee)
        with CaptureQueriesContext(connection) as five:
            group = self._units("QX-77-LONG")

        self.assertEqual(group["count"], 5)
        # A few extra bulk queries (the total, the assignments), not one per unit.
        self.assertLessEqual(len(five), len(one) + 3)
