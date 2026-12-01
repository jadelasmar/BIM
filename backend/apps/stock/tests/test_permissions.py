from pathlib import Path
from tempfile import TemporaryDirectory

from django.contrib.auth.models import Group, Permission, User
from django.test import TestCase, override_settings

from ..models import (
    Brand,
    Category,
    Client,
    DeliveryRecord,
    IssueRecord,
    Product,
    ProductModel,
    ProductUnit,
    RepairRecord,
    ReservationRecord,
    Supplier,
)
from .helpers import InventoryApiTestCase


class RolePermissionTests(TestCase):
    def test_bimpos_groups_are_prepared(self):
        for group_name in ("Administrator", "IT Support", "Viewer"):
            self.assertTrue(Group.objects.filter(name=group_name).exists())
        self.assertFalse(Group.objects.filter(name="Operations Manager").exists())

    def test_bimpos_groups_have_expected_permission_levels(self):
        administrator_group = Group.objects.get(name="Administrator")
        it_support_group = Group.objects.get(name="IT Support")
        viewer_group = Group.objects.get(name="Viewer")

        administrator_permissions = set(
            administrator_group.permissions.filter(content_type__app_label="bim_stock")
            .values_list("codename", flat=True)
        )
        it_support_permissions = set(
            it_support_group.permissions.filter(content_type__app_label="bim_stock")
            .values_list("codename", flat=True)
        )
        viewer_permissions = set(
            viewer_group.permissions.filter(content_type__app_label="bim_stock")
            .values_list("codename", flat=True)
        )

        self.assertTrue(administrator_permissions)
        self.assertIn("add_product", it_support_permissions)
        self.assertIn("change_product", it_support_permissions)
        self.assertIn("add_productunit", it_support_permissions)
        self.assertIn("change_productunit", it_support_permissions)
        self.assertIn("add_receivingrecord", it_support_permissions)
        self.assertIn("add_deliveryrecord", it_support_permissions)
        self.assertIn("add_reservationrecord", it_support_permissions)
        self.assertIn("add_issuerecord", it_support_permissions)
        self.assertIn("add_repairrecord", it_support_permissions)
        self.assertIn("add_clientreturnrecord", it_support_permissions)
        self.assertIn("add_supplier", it_support_permissions)
        self.assertIn("add_client", it_support_permissions)
        self.assertTrue(all(not code.startswith("delete_") for code in it_support_permissions))
        self.assertTrue(any(code.startswith("add_") for code in it_support_permissions))
        self.assertTrue(any(code.startswith("change_") for code in it_support_permissions))
        self.assertTrue(any(code.startswith("view_") for code in it_support_permissions))
        self.assertTrue(viewer_permissions)
        self.assertTrue(all(code.startswith("view_") for code in viewer_permissions))

    def test_initial_data_exposes_stock_action_permissions(self):
        user = User.objects.create_user(username="support", password="test-pass")
        user.user_permissions.add(
            Permission.objects.get(codename="change_receivingrecord"),
            Permission.objects.get(codename="change_deliveryrecord"),
            Permission.objects.get(codename="change_productunit"),
        )
        self.client.force_login(user)

        response = self.client.get("/")

        permissions = response.context["initial_data"]["permissions"]
        self.assertTrue(permissions["canEditReceiving"])
        self.assertTrue(permissions["canCancelReceiving"])
        self.assertTrue(permissions["canEditDelivery"])
        self.assertTrue(permissions["canCancelDelivery"])
        self.assertFalse(permissions["canCreateProduct"])

    def test_viewer_cannot_open_write_pages(self):
        user = User.objects.create_user(username="strict-viewer", password="test-pass")
        user.groups.add(Group.objects.get(name="Viewer"))
        self.client.force_login(user)

        write_routes = (
            "/inventory/products/new/",
            "/inventory/stock-units/new/",
            "/operations/receiving/new/",
            "/operations/deliveries/new/",
            "/operations/reservations/new/",
            "/operations/issues/new/",
            "/operations/repairs/new/",
            "/operations/removals/new/",
            "/operations/client-returns/new/",
            "/suppliers/new/",
            "/clients/new/",
        )

        for route in write_routes:
            with self.subTest(route=route):
                self.assertEqual(self.client.get(route).status_code, 403)


class InventoryApiAccessTests(InventoryApiTestCase):
    def test_inventory_api_requires_login(self):
        response = self.client.get("/api/stock/products/")

        self.assertIn(response.status_code, (401, 403))

    def test_viewer_write_requests_are_denied_before_validation(self):
        user = User.objects.create_user(username="api-viewer", password="test-pass")
        user.groups.add(Group.objects.get(name="Viewer"))
        self.client.force_login(user)

        collection_endpoints = (
            "/api/stock/products/",
            "/api/stock/product-units/",
            "/api/stock/receiving-records/",
            "/api/stock/deliveries/",
            "/api/stock/reservations/",
            "/api/stock/issues/",
            "/api/stock/repairs/",
            "/api/stock/client-returns/",
            "/api/stock/categories/",
            "/api/stock/brands/",
            "/api/stock/suppliers/",
            "/api/stock/clients/",
        )

        for endpoint in collection_endpoints:
            with self.subTest(endpoint=endpoint):
                self.assertEqual(
                    self.client.post(endpoint, {}, content_type="application/json").status_code,
                    403,
                )

        patch_endpoints = (
            f"/api/stock/products/{self.product.pk}/",
            f"/api/stock/product-units/{ProductUnit.objects.get(serial_number='API-AVAILABLE').pk}/",
            f"/api/stock/suppliers/{self.supplier.pk}/",
        )

        for endpoint in patch_endpoints:
            with self.subTest(endpoint=endpoint):
                self.assertEqual(
                    self.client.patch(endpoint, {}, content_type="application/json").status_code,
                    403,
                )

        action_endpoints = (
            "/api/stock/receiving-records/999/cancel/",
            "/api/stock/deliveries/999/cancel/",
            "/api/stock/reservations/999/release/",
            "/api/stock/reservations/999/cancel/",
            "/api/stock/issues/999/return/",
            "/api/stock/repairs/999/resolve/",
        )

        for endpoint in action_endpoints:
            with self.subTest(endpoint=endpoint):
                self.assertEqual(
                    self.client.post(endpoint, {}, content_type="application/json").status_code,
                    403,
                )


class WriteEndpointPermissionMatrixTests(TestCase):
    """Every write route in api_urls.py refuses Viewer, and the record-permission +
    CHANGE_PRODUCT_UNIT pairing (CLAUDE.md convention 2) holds on unit-mutating routes."""

    WRITE_METHODS = ("post", "put", "patch", "delete")

    # (path, record permission) for routes that also mutate units and so need both.
    PAIRED = [
        ("deliveries/", "add_deliveryrecord"),
        ("deliveries/1/cancel/", "change_deliveryrecord"),
        ("reservations/", "add_reservationrecord"),
        ("reservations/1/release/", "change_reservationrecord"),
        ("reservations/1/cancel/", "change_reservationrecord"),
        ("issues/", "add_issuerecord"),
        ("issues/1/return/", "change_issuerecord"),
        ("repairs/", "add_repairrecord"),
        ("repairs/1/resolve/", "change_repairrecord"),
        ("removals/", "add_removalrecord"),
        ("client-returns/", "add_clientreturnrecord"),
        ("client-returns/1/cancel/", "change_clientreturnrecord"),
    ]

    def _write_routes(self):
        from django.urls import get_resolver
        from rest_framework.views import APIView

        routes = []
        for pattern in get_resolver().url_patterns:
            if "api/stock" not in str(pattern.pattern):
                continue
            for sub in pattern.url_patterns:
                view_class = getattr(sub.callback, "view_class", None) or sub.callback.cls
                assert issubclass(view_class, APIView)
                allowed = [m for m in self.WRITE_METHODS if m in view_class.http_method_names and hasattr(view_class, m)]
                path = str(sub.pattern).replace("<int:pk>", "1")
                for method in allowed:
                    routes.append((method, "/api/stock/" + path))
        return routes

    def _user(self, name, *codenames):
        user = User.objects.create_user(username=name, password="test-pass")
        user.groups.clear()
        user.user_permissions.set(Permission.objects.filter(codename__in=codenames))
        return user

    def test_viewer_is_refused_on_every_write_route(self):
        from apps.stock.roles import prepare_bimpos_groups

        prepare_bimpos_groups()
        viewer = User.objects.create_user(username="matrix-viewer", password="test-pass")
        viewer.groups.set(Group.objects.filter(name="Viewer"))
        self.client.force_login(viewer)

        routes = self._write_routes()
        self.assertGreater(len(routes), 25)
        for method, url in routes:
            response = getattr(self.client, method)(url, {}, content_type="application/json")
            self.assertEqual(response.status_code, 403, f"{method.upper()} {url} -> {response.status_code}")

    def test_unauthenticated_is_refused_on_every_write_route(self):
        for method, url in self._write_routes():
            response = getattr(self.client, method)(url, {}, content_type="application/json")
            self.assertIn(response.status_code, (401, 403), f"{method.upper()} {url}")

    def test_unit_mutating_routes_need_both_permissions(self):
        for index, (path, record_perm) in enumerate(self.PAIRED):
            url = "/api/stock/" + path
            method = "post"
            record_only = self._user(f"rec-only-{index}", record_perm)
            unit_only = self._user(f"unit-only-{index}", "change_productunit")
            for user in (record_only, unit_only):
                self.client.force_login(user)
                response = self.client.post(url, {}, content_type="application/json")
                self.assertEqual(response.status_code, 403, f"{method.upper()} {url} as {user.username}")

    def test_signatures_need_signature_permission_plus_record_view_not_unit_change(self):
        url = "/api/stock/signatures/"
        unit_only = self._user("sig-unit-only", "change_productunit")
        self.client.force_login(unit_only)
        self.assertEqual(self.client.post(url, {}, content_type="application/json").status_code, 403)
        signer = self._user("sig-signer", "add_recordsignature", "view_deliveryrecord")
        self.client.force_login(signer)
        self.assertEqual(self.client.post(url, {}, content_type="application/json").status_code, 400)


class LimitedPermissionVisibilityTests(TestCase):
    """Global search and Recent Activity only return the record types the user may view."""

    TERM = "zqxterm"
    RECENT_TYPES = {"Delivery", "Reservation", "Assignment", "Repair"}

    def setUp(self):
        category = Category.objects.create(name="Laptops")
        brand = Brand.objects.create(brandname="Dell")
        model = ProductModel.objects.create(brand=brand, modelname="5440")
        self.product = Product.objects.create(descript=f"Dell {self.TERM}", category=category, model=model)
        self.supplier = Supplier.objects.create(name=f"Supplier {self.TERM}")
        Client.objects.create(name=f"Client {self.TERM}")
        DeliveryRecord.objects.create(customer_name=f"Acme {self.TERM}", receiver_name="R", invoice_number=f"INV-{self.TERM}")
        ReservationRecord.objects.create(reserved_for=f"Acme {self.TERM}")
        IssueRecord.objects.create(issued_to=f"Acme {self.TERM}")
        RepairRecord.objects.create(repair_reason=f"Screen {self.TERM}", vendor=self.supplier)

    def _login(self, name, codenames=None, viewer=False, exclude=None):
        from apps.stock.roles import prepare_bimpos_groups

        user = User.objects.create_user(username=name, password="test-pass")
        user.groups.clear()
        if viewer:
            prepare_bimpos_groups()
            permissions = Permission.objects.filter(group__name="Viewer")
            if exclude:
                permissions = permissions.exclude(codename=exclude)
            user.user_permissions.set(permissions)
        if codenames:
            user.user_permissions.set(Permission.objects.filter(codename__in=codenames))
        self.client.force_login(user)

    def _search_keys(self):
        response = self.client.get(f"/api/stock/search/?q={self.TERM}")
        self.assertEqual(response.status_code, 200)
        return {group["key"] for group in response.json()["groups"]}

    def _recent_types(self):
        response = self.client.get("/api/stock/recent-activity/")
        self.assertEqual(response.status_code, 200)
        return {row["type"] for row in response.json()["results"]}

    def test_user_in_no_group_sees_nothing(self):
        self._login("nogroup")
        self.assertEqual(self._search_keys(), set())
        self.assertEqual(self._recent_types(), set())

    def test_user_only_sees_the_types_they_may_view(self):
        self._login("deliveries-only", ["view_deliveryrecord"])
        keys = self._search_keys()
        self.assertEqual(self._recent_types(), {"Delivery"})
        self.assertIn("delivery_records", keys)
        for leaked in ("products", "suppliers", "clients", "reservations", "temporary_assignments", "repairs"):
            self.assertNotIn(leaked, keys)

    def test_viewer_without_one_permission_does_not_see_that_type(self):
        self._login("viewer-minus-repair", viewer=True, exclude="view_repairrecord")
        self.assertNotIn("repairs", self._search_keys())
        recent = self._recent_types()
        self.assertNotIn("Repair", recent)
        self.assertIn("Assignment", recent)

    def test_full_viewer_sees_every_type(self):
        self._login("full-viewer", viewer=True)
        self.assertIn("repairs", self._search_keys())
        self.assertEqual(self._recent_types(), self.RECENT_TYPES)


class MediaAccessTests(TestCase):
    def test_media_requires_login_and_serves_file_to_a_session(self):
        import importlib
        import bim.urls
        from django.urls import clear_url_caches

        with TemporaryDirectory() as media_root:
            Path(media_root, "products_images").mkdir()
            Path(media_root, "products_images", "pic.txt").write_bytes(b"hello")
            with override_settings(MEDIA_ROOT=media_root):
                # bim.urls captures MEDIA_ROOT at import time, so rebuild it.
                clear_url_caches()
                importlib.reload(bim.urls)
                try:
                    anonymous = self.client.get("/media/products_images/pic.txt")
                    self.assertEqual(anonymous.status_code, 302)
                    self.assertTrue(anonymous.url.startswith("/accounts/login/"))

                    self.client.force_login(User.objects.create_user(username="media-user", password="test-pass"))
                    response = self.client.get("/media/products_images/pic.txt")
                    self.assertEqual(response.status_code, 200)
                    self.assertEqual(b"".join(response.streaming_content), b"hello")
                finally:
                    pass
        clear_url_caches()
        importlib.reload(bim.urls)
