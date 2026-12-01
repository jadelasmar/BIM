from io import BytesIO
from tempfile import TemporaryDirectory

from django.contrib.auth.models import Permission, User
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import IntegrityError, models
from django.test import SimpleTestCase, TestCase, override_settings
from django.utils import timezone
from PIL import Image

from ..services import (
    cancel_delivery_record,
    create_delivery_record,
    create_issue_record,
    create_receiving_record,
    create_repair_record,
    create_reservation_record,
    return_issue_record,
)
from ..models import (
    Brand,
    Category,
    Client,
    IssueRecord,
    Product,
    ProductModel,
    ProductUnit,
    RepairItem,
    RepairRecord,
    ReservationItem,
    ReservationRecord,
    StockMovement,
    Supplier,
)
from .helpers import REACT_APP_SOURCE, StaffStockTestMixin, InventoryApiTestCase


class ProductApiTests(InventoryApiTestCase):
    def test_product_api_lists_active_products_with_counts_and_filters(self):
        user = self._user_with_permissions("view_product")
        self.client.force_login(user)

        response = self.client.get(
            "/api/stock/products/",
            {"q": "CANON-L100", "category": self.category.pk, "status": "available"},
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.json()), 1)
        product_data = response.json()[0]
        self.assertEqual(product_data["descript"], "Canon laser printer")
        self.assertEqual(product_data["sku"], "LAS-CAN-L100")
        self.assertEqual(product_data["barcode"], "BAR-CANON-L100")
        self.assertEqual(product_data["category_name"], "Laser")
        self.assertEqual(product_data["brand_name"], "Canon")
        self.assertNotIn("default_supplier", product_data)
        self.assertNotIn("default_supplier_name", product_data)
        self.assertEqual(product_data["model_name"], "L100")
        self.assertEqual(product_data["total_units"], 2)
        self.assertEqual(product_data["available_units"], 1)
        self.assertEqual(product_data["reserved_units"], 1)
        self.assertIn("issued_units", product_data)
        self.assertIn("repair_units", product_data)
        self.assertNotIn("returned_units", product_data)
        self.assertEqual(product_data["reorder_stock_level"], 2)
        self.assertTrue(product_data["is_low_stock"])
        self.assertNotIn("is_critical_stock", product_data)
        self.assertEqual(product_data["stock_alert_tone"], "warning")

    def test_product_api_requires_product_permission(self):
        user = User.objects.create_user(username="no-perm", password="test-pass")
        user.groups.clear()
        self.client.force_login(user)

        response = self.client.get("/api/stock/products/")

        self.assertEqual(response.status_code, 403)

    def test_product_api_total_units_excludes_sold_units(self):
        # self.product already has one available and one reserved active unit
        # (plus one isactive=False unit that never counts). Selling the
        # available unit must drop it out of Total Stock entirely rather than
        # still being counted -- Total Stock = available + reserved + issued + repair.
        user = self._user_with_permissions("view_product")
        sold_unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        sold_unit.status = ProductUnit.STATUS_SOLD
        sold_unit.sold_date = timezone.localdate()
        sold_unit.save(update_fields=("status", "sold_date"))
        self.client.force_login(user)

        list_response = self.client.get("/api/stock/products/")
        detail_response = self.client.get(f"/api/stock/products/{self.product.pk}/")

        self.assertEqual(list_response.status_code, 200, list_response.content)
        self.assertEqual(detail_response.status_code, 200, detail_response.content)
        list_data = list_response.json()[0]
        detail_data = detail_response.json()

        for payload in (list_data, detail_data):
            self.assertEqual(payload["sold_units"], 1)
            self.assertEqual(payload["reserved_units"], 1)
            self.assertEqual(payload["available_units"], 0)
            self.assertEqual(payload["total_units"], 1)

    def test_product_api_creates_product_with_auto_sku(self):
        user = self._user_with_permissions("view_product", "add_product")
        self.client.force_login(user)
        new_model = ProductModel.objects.create(brand=self.brand, modelname="L200")

        response = self.client.post(
            "/api/stock/products/",
            {
                "descript": "Canon laser printer L200",
                "category": self.category.pk,
                "model": new_model.pk,
                "barcode": "BAR-CANON-L200",
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(response.json()["sku"], "LAS-CAN-L200")
        self.assertNotIn("default_supplier", response.json())

    def test_product_api_creates_product_with_new_model_name(self):
        user = self._user_with_permissions("view_product", "add_product")
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/products/",
            {
                "descript": "Canon laser printer L300",
                "category": self.category.pk,
                "brand": self.brand.pk,
                "model_name_input": "L300",
                "barcode": "BAR-CANON-L300",
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()["model_name"], "L300")
        self.assertEqual(response.json()["sku"], "LAS-CAN-L300")
        self.assertTrue(
            ProductModel.objects.filter(brand=self.brand, modelname="L300").exists()
        )

    def test_product_api_creates_product_with_new_category_and_brand_names(self):
        user = self._user_with_permissions("view_product", "add_product")
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/products/",
            {
                "descript": "Epson inkjet printer L500",
                "category_name_input": "Inkjet",
                "brand_name_input": "Epson",
                "model_name_input": "L500",
                "barcode": "BAR-EPSON-L500",
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(response.json()["category_name"], "Inkjet")
        self.assertEqual(response.json()["brand_name"], "Epson")
        self.assertEqual(response.json()["model_name"], "L500")
        self.assertTrue(Category.objects.filter(name="Inkjet").exists())
        self.assertTrue(Brand.objects.filter(brandname="Epson").exists())
        self.assertTrue(
            ProductModel.objects.filter(brand__brandname="Epson", modelname="L500").exists()
        )

    def test_product_api_does_not_persist_new_category_and_brand_on_save_failure(self):
        user = self._user_with_permissions("view_product", "add_product")
        self.client.force_login(user)

        # "Laser2"/"Canonical"/"L100" generate the same SKU (LAS-CAN-L100) as the
        # existing self.product, so Product.save()'s unique SKU constraint fails
        # after the new Category/Brand/ProductModel rows would otherwise have been
        # created -- proving the whole thing rolls back together, not just the
        # Product row.
        with self.assertRaises(IntegrityError):
            self.client.post(
                "/api/stock/products/",
                {
                    "descript": "Duplicate SKU collision",
                    "category_name_input": "Laser2",
                    "brand_name_input": "Canonical",
                    "model_name_input": "L100",
                    "barcode": "BAR-COLLISION",
                },
                content_type="application/json",
            )

        self.assertFalse(Category.objects.filter(name="Laser2").exists())
        self.assertFalse(Brand.objects.filter(brandname="Canonical").exists())
        self.assertFalse(
            ProductModel.objects.filter(brand__brandname="Canonical", modelname="L100").exists()
        )

    def test_product_api_creates_product_with_image_upload(self):
        user = self._user_with_permissions("view_product", "add_product")
        self.client.force_login(user)
        image_file = BytesIO()
        Image.new("RGB", (1, 1), color="white").save(image_file, format="PNG")
        image = SimpleUploadedFile(
            "printer.png",
            image_file.getvalue(),
            content_type="image/png",
        )

        with TemporaryDirectory() as media_root, override_settings(MEDIA_ROOT=media_root):
            response = self.client.post(
                "/api/stock/products/",
                {
                    "descript": "Canon laser printer L400",
                    "category": self.category.pk,
                    "brand": self.brand.pk,
                    "model_name_input": "L400",
                    "barcode": "BAR-CANON-L400",
                    "image": image,
                },
            )

        self.assertEqual(response.status_code, 201, response.content)
        product = Product.objects.get(pk=response.json()["id"])
        self.assertTrue(product.image.name.startswith("products_images/printer"))

    def test_product_units_api_searches_serial_and_creates_unit(self):
        user = self._user_with_permissions("view_productunit", "add_productunit")
        self.client.force_login(user)

        search_response = self.client.get(
            "/api/stock/product-units/",
            {"q": "API-AVAILABLE", "status": ProductUnit.STATUS_AVAILABLE},
        )
        create_response = self.client.post(
            "/api/stock/product-units/",
            {
                "product": self.product.pk,
                "serial_number": "API-NEW",
                "status": ProductUnit.STATUS_AVAILABLE,
                "supplier": self.supplier.pk,
                "cost": "75.50",
            },
            content_type="application/json",
        )

        self.assertEqual(search_response.status_code, 200)
        self.assertEqual(len(search_response.json()), 1)
        self.assertEqual(search_response.json()[0]["serial_number"], "API-AVAILABLE")
        self.assertEqual(create_response.status_code, 201)
        self.assertEqual(create_response.json()["product_sku"], "LAS-CAN-L100")
        movement = StockMovement.objects.get(
            product_unit__serial_number="API-NEW",
            movement_type=StockMovement.TYPE_MANUAL_ADD,
        )
        self.assertEqual(movement.to_status, ProductUnit.STATUS_AVAILABLE)
        self.assertEqual(movement.product, self.product)
        self.assertEqual(movement.performed_by, user)

    def test_product_units_api_creates_manual_unit_without_supplier(self):
        user = self._user_with_permissions("view_productunit", "add_productunit")
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/product-units/",
            {
                "product": self.product.pk,
                "serial_number": "MANUAL-COUNT-1",
                "status": ProductUnit.STATUS_AVAILABLE,
                "supplier": None,
                "cost": "0.00",
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 201, response.content)
        self.assertIsNone(response.json()["supplier"])
        self.assertEqual(response.json()["supplier_name"], None)

    def test_product_units_api_records_manual_update_movement_when_status_changes(self):
        user = self._user_with_permissions("view_productunit", "change_productunit")
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        self.client.force_login(user)

        response = self.client.patch(
            f"/api/stock/product-units/{unit.pk}/",
            {"status": ProductUnit.STATUS_RESERVED},
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 200, response.content)
        movement = StockMovement.objects.get(
            product_unit=unit,
            movement_type=StockMovement.TYPE_MANUAL_UPDATE,
        )
        self.assertEqual(movement.from_status, ProductUnit.STATUS_AVAILABLE)
        self.assertEqual(movement.to_status, ProductUnit.STATUS_RESERVED)
        self.assertEqual(movement.performed_by, user)

    def test_product_units_api_does_not_record_manual_update_for_non_status_edit(self):
        user = self._user_with_permissions("view_productunit", "change_productunit")
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        self.client.force_login(user)

        response = self.client.patch(
            f"/api/stock/product-units/{unit.pk}/",
            {"notes": "Updated maintenance note"},
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 200, response.content)
        self.assertFalse(
            StockMovement.objects.filter(
                product_unit=unit,
                movement_type=StockMovement.TYPE_MANUAL_UPDATE,
            ).exists()
        )

    def test_product_movements_api_pages_through_the_full_history(self):
        user = self._user_with_permissions("view_stockmovement")
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        for number in range(55):
            StockMovement.objects.create(
                product=unit.product,
                product_unit=unit,
                movement_type=StockMovement.TYPE_MANUAL_UPDATE,
                reason=f"Row {number}",
                performed_by=user,
            )
        self.client.force_login(user)
        url = f"/api/stock/products/{self.product.pk}/movements/"

        # No limit: the newest 50 as a plain list, as before.
        legacy = self.client.get(url).json()
        self.assertEqual(len(legacy), 50)

        first = self.client.get(url, {"limit": 50}).json()
        rest = self.client.get(url, {"limit": 50, "offset": 50}).json()
        self.assertEqual((first["count"], len(first["results"]), len(rest["results"])), (55, 50, 5))
        ids = [row["id"] for row in first["results"] + rest["results"]]
        self.assertEqual(len(set(ids)), 55)
        self.assertEqual([row["id"] for row in legacy], ids[:50])

    def test_product_movements_api_returns_product_history(self):
        user = self._user_with_permissions("view_stockmovement")
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        StockMovement.objects.create(
            product=unit.product,
            product_unit=unit,
            movement_type=StockMovement.TYPE_MANUAL_ADD,
            from_status="",
            to_status=ProductUnit.STATUS_AVAILABLE,
            reason="Opening unit",
            notes="Initial count",
            performed_by=user,
            reference="Manual Add Unit",
        )
        self.client.force_login(user)

        response = self.client.get(f"/api/stock/products/{self.product.pk}/movements/")

        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(len(response.json()), 1)
        movement_data = response.json()[0]
        self.assertEqual(movement_data["movement_type"], StockMovement.TYPE_MANUAL_ADD)
        self.assertEqual(movement_data["movement_type_label"], "Manual Add")
        self.assertEqual(movement_data["product_unit"], unit.pk)
        self.assertEqual(movement_data["serial_number"], "API-AVAILABLE")
        self.assertEqual(movement_data["from_status"], "")
        self.assertEqual(movement_data["to_status"], ProductUnit.STATUS_AVAILABLE)
        self.assertEqual(movement_data["performed_by_name"], user.username)
        self.assertEqual(movement_data["reference"], "Manual Add Unit")

    def test_product_movements_api_requires_view_movement_permission(self):
        user = self._user_with_permissions("view_product")
        user.groups.clear()
        self.client.force_login(user)

        response = self.client.get(f"/api/stock/products/{self.product.pk}/movements/")

        self.assertEqual(response.status_code, 403)

    def test_reference_apis_return_lookup_data(self):
        user = self._user_with_permissions(
            "view_product",
            "view_productunit",
            "view_supplier",
        )
        self.client.force_login(user)

        responses = [
            self.client.get("/api/stock/categories/"),
            self.client.get("/api/stock/brands/"),
            self.client.get("/api/stock/models/"),
            self.client.get("/api/stock/suppliers/"),
        ]

        self.assertTrue(all(response.status_code == 200 for response in responses))
        self.assertIn("Laser", {item["name"] for item in responses[0].json()})
        self.assertIn("Gulf Networks LLC", {item["name"] for item in responses[3].json()})

    def test_reference_apis_create_catalogue_lookups(self):
        user = self._user_with_permissions(
            "view_product",
            "view_supplier",
            "add_category",
            "add_brand",
            "add_supplier",
        )
        self.client.force_login(user)

        category_response = self.client.post(
            "/api/stock/categories/",
            {"name": "Barcode"},
            content_type="application/json",
        )
        brand_response = self.client.post(
            "/api/stock/brands/",
            {"brandname": "Zebra"},
            content_type="application/json",
        )
        supplier_response = self.client.post(
            "/api/stock/suppliers/",
            {"name": "North Star Distribution"},
            content_type="application/json",
        )

        self.assertEqual(category_response.status_code, 201)
        self.assertEqual(category_response.json()["name"], "Barcode")
        self.assertEqual(brand_response.status_code, 201)
        self.assertEqual(brand_response.json()["brandname"], "Zebra")
        self.assertEqual(supplier_response.status_code, 201)
        self.assertEqual(supplier_response.json()["name"], "North Star Distribution")

    def test_reference_apis_search_and_prevent_duplicate_lookup_names(self):
        user = self._user_with_permissions(
            "view_product",
            "view_supplier",
            "add_category",
            "add_brand",
            "add_supplier",
        )
        self.client.force_login(user)

        search_response = self.client.get("/api/stock/suppliers/", {"q": "gulf"})
        duplicate_category = self.client.post(
            "/api/stock/categories/",
            {"name": " laser "},
            content_type="application/json",
        )
        duplicate_brand = self.client.post(
            "/api/stock/brands/",
            {"brandname": "canon"},
            content_type="application/json",
        )
        duplicate_supplier = self.client.post(
            "/api/stock/suppliers/",
            {"name": "gulf networks llc"},
            content_type="application/json",
        )

        self.assertEqual(search_response.status_code, 200)
        self.assertEqual(
            [supplier["name"] for supplier in search_response.json()],
            ["Gulf Networks LLC"],
        )
        self.assertEqual(duplicate_category.status_code, 400)
        self.assertEqual(duplicate_brand.status_code, 400)
        self.assertEqual(duplicate_supplier.status_code, 400)

    def test_reference_api_create_requires_lookup_permission(self):
        user = self._user_with_permissions("view_product")
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/brands/",
            {"brandname": "Zebra"},
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 403)
        self.assertFalse(Brand.objects.filter(brandname="Zebra").exists())

    def test_summary_api_returns_inventory_counts(self):
        user = self._user_with_permissions("view_product")
        ProductUnit.objects.create(
            product=self.product,
            serial_number="API-ISSUED",
            status=ProductUnit.STATUS_ISSUED,
            isactive=True,
        )
        ProductUnit.objects.create(
            product=self.product,
            serial_number="API-REPAIR",
            status=ProductUnit.STATUS_REPAIR,
            isactive=True,
        )
        self.client.force_login(user)

        response = self.client.get("/api/stock/summary/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["total_products"], 1)
        self.assertEqual(response.json()["available_units"], 1)
        self.assertEqual(response.json()["reserved_units"], 1)
        self.assertEqual(response.json()["issued_units"], 1)
        self.assertEqual(response.json()["repair_units"], 1)
        self.assertNotIn("returned_units", response.json())
        self.assertEqual(response.json()["out_of_stock_products"], 0)
        self.assertEqual(response.json()["low_stock_products"], 1)
        self.assertNotIn("critical_stock_products", response.json())

    def test_summary_api_counts_out_of_stock_separately_from_low_stock(self):
        user = self._user_with_permissions("view_product")
        self.client.force_login(user)
        model = ProductModel.objects.create(brand=self.brand, modelname="L200")
        Product.objects.create(
            descript="Canon empty printer",
            category=self.category,
            model=model,
            reorder_stock_level=3,
        )

        response = self.client.get("/api/stock/summary/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["out_of_stock_products"], 1)
        self.assertEqual(response.json()["low_stock_products"], 1)

    def test_product_units_api_exclude_status_filters_out_multiple_statuses(self):
        user = self._user_with_permissions("view_productunit")
        removed_unit = ProductUnit.objects.create(
            product=self.product,
            serial_number="RMV-EXCLUDE-REMOVED",
            status=ProductUnit.STATUS_REMOVED,
            isactive=True,
        )
        sold_unit = ProductUnit.objects.create(
            product=self.product,
            serial_number="RMV-EXCLUDE-SOLD",
            status=ProductUnit.STATUS_SOLD,
            isactive=True,
        )
        self.client.force_login(user)

        response = self.client.get(
            "/api/stock/product-units/",
            {"exclude_status": "sold,removed"},
        )

        self.assertEqual(response.status_code, 200)
        returned_ids = {unit["id"] for unit in response.json()}
        self.assertNotIn(removed_unit.pk, returned_ids)
        self.assertNotIn(sold_unit.pk, returned_ids)
        self.assertIn(
            ProductUnit.objects.get(serial_number="API-AVAILABLE").pk,
            returned_ids,
        )


# Tests ProductUnit model fields that support pricing.
class ProductUnitModelTests(SimpleTestCase):
    def test_product_unit_tracks_client_selling_price(self):
        field = ProductUnit._meta.get_field("selling_price")

        self.assertIsInstance(field, models.DecimalField)
        self.assertEqual(field.max_digits, 10)
        self.assertEqual(field.decimal_places, 2)
        self.assertEqual(field.default, 0)


# Tests status/date consistency on direct ProductUnit saves.
class ProductUnitStatusBehaviorTests(TestCase):
    def setUp(self):
        category = Category.objects.create(name="Laser")
        brand = Brand.objects.create(brandname="Canon")
        model = ProductModel.objects.create(brand=brand, modelname="L100")
        self.product = Product.objects.create(
            descript="Canon laser printer",
            category=category,
            model=model,
        )

    def test_product_unit_status_choices_match_office_ready_set(self):
        self.assertEqual(
            [choice[0] for choice in ProductUnit.STATUS_CHOICES],
            [
                ProductUnit.STATUS_AVAILABLE,
                ProductUnit.STATUS_RESERVED,
                ProductUnit.STATUS_ISSUED,
                ProductUnit.STATUS_SOLD,
                ProductUnit.STATUS_REPAIR,
                ProductUnit.STATUS_INACTIVE,
                ProductUnit.STATUS_REMOVED,
            ],
        )

    def test_sold_status_sets_sold_date_on_save(self):
        unit = ProductUnit.objects.create(
            product=self.product,
            serial_number="MODEL-SOLD",
            status=ProductUnit.STATUS_SOLD,
        )

        self.assertEqual(unit.sold_date, timezone.localdate())

    def test_available_status_clears_sold_date_on_save(self):
        unit = ProductUnit.objects.create(
            product=self.product,
            serial_number="MODEL-AVAILABLE",
            status=ProductUnit.STATUS_SOLD,
            sold_date=timezone.localdate(),
        )

        unit.status = ProductUnit.STATUS_AVAILABLE
        unit.save()
        unit.refresh_from_db()

        self.assertIsNone(unit.sold_date)

    def test_inactive_status_is_available_for_api_ready_stock_state(self):
        unit = ProductUnit.objects.create(
            product=self.product,
            serial_number="MODEL-INACTIVE",
            status=ProductUnit.STATUS_INACTIVE,
            sold_date=timezone.localdate(),
        )

        self.assertEqual(unit.status, ProductUnit.STATUS_INACTIVE)
        self.assertIsNone(unit.sold_date)

    def test_issued_and_repair_statuses_clear_sold_date_on_save(self):
        for status in (ProductUnit.STATUS_ISSUED, ProductUnit.STATUS_REPAIR):
            with self.subTest(status=status):
                unit = ProductUnit.objects.create(
                    product=self.product,
                    serial_number=f"MODEL-{status.upper()}",
                    status=status,
                    sold_date=timezone.localdate(),
                )

                self.assertEqual(unit.status, status)
                self.assertIsNone(unit.sold_date)


class InventoryUnitLocationTests(TestCase):
    """Inventory > Stock Units: GET product-units/?with_location=1 says where each unit is."""

    def setUp(self):
        category = Category.objects.create(name="Laptops")
        brand = Brand.objects.create(brandname="Dell")
        model = ProductModel.objects.create(brand=brand, modelname="5440")
        self.product = Product.objects.create(descript="Dell Latitude", category=category, model=model)
        user = User.objects.create_user(username="units-viewer", password="test-pass")
        user.groups.clear()
        user.user_permissions.add(Permission.objects.get(codename="view_productunit"))
        self.client.force_login(user)

    def _unit(self, serial, status):
        return ProductUnit.objects.create(product=self.product, serial_number=serial, status=status)

    def test_each_status_says_where_the_unit_is_and_links_to_its_record(self):
        self._unit("IN-STOCK", ProductUnit.STATUS_AVAILABLE)
        reserved = self._unit("HELD", ProductUnit.STATUS_RESERVED)
        reservation = ReservationRecord.objects.create(reserved_for="Acme Bank")
        ReservationItem.objects.create(reservation=reservation, product=self.product, product_unit=reserved)
        at_repair = self._unit("AT-REPAIR", ProductUnit.STATUS_REPAIR)
        repair = RepairRecord.objects.create(repair_reason="Screen", vendor=Supplier.objects.create(name="Fix Co"))
        RepairItem.objects.create(repair=repair, product=self.product, product_unit=at_repair)

        response = self.client.get("/api/stock/product-units/?with_location=1")
        rows = {row["serial_number"]: row for row in response.json()}

        self.assertEqual(rows["IN-STOCK"]["location"], {"text": "In stock", "href": ""})
        self.assertEqual(rows["HELD"]["location"]["text"], "Reserved for Acme Bank")
        self.assertEqual(rows["HELD"]["location"]["href"], f"/operations/reservations/{reservation.pk}/")
        self.assertEqual(rows["AT-REPAIR"]["location"]["text"], "At Fix Co")
        self.assertEqual(rows["AT-REPAIR"]["location"]["href"], f"/operations/repairs/{repair.pk}/")

    def test_plain_unit_list_is_unchanged(self):
        self._unit("IN-STOCK", ProductUnit.STATUS_AVAILABLE)

        row = self.client.get("/api/stock/product-units/").json()[0]

        self.assertNotIn("location", row)


class UnitPartyTests(StaffStockTestMixin, TestCase):
    """Unit lists, movements, the journey and search name the client, employee or
    supplier involved."""

    def setUp(self):
        super().setUp()
        self.supplier = Supplier.objects.create(name="Parts Co")
        self.receiving = create_receiving_record(
            supplier=self.supplier,
            items=[{"product": self.product, "quantity": 4, "serial_numbers": ["UPT-1", "UPT-2", "UPT-3", "UPT-4"]}],
        )
        self.sold, self.assigned, self.reserved, self.repair = (
            ProductUnit.objects.get(serial_number=f"UPT-{number}") for number in range(1, 5)
        )
        create_delivery_record(unit_ids=[self.sold.pk], client_name_input="Acme Bank")
        create_issue_record(unit_ids=[self.assigned.pk], assigned_to=self.employee)
        create_reservation_record(
            unit_ids=[self.reserved.pk],
            reserved_for_type=ReservationRecord.TYPE_CLIENT,
            client_name_input="Cedar Cafe",
        )
        create_repair_record(
            unit_ids=[self.repair.pk],
            repair_reason="Broken",
            vendor_name_input="Fix Co",
            source=RepairRecord.SOURCE_INTERNAL_PARTY,
            source_internal_name_input="Maya",
        )
        admin_user = User.objects.create_superuser(
            username="party-admin", email="party@example.com", password="test-pass"
        )
        self.client.force_login(admin_user)

    def _units(self, **params):
        response = self.client.get("/api/stock/product-units/", {"with_location": "1", **params})
        self.assertEqual(response.status_code, 200, response.content)
        return {row["serial_number"]: row for row in response.json()}

    def test_each_unit_says_who_has_it(self):
        rows = self._units(product=self.product.pk)

        self.assertEqual(
            {serial: (row["location"]["text"], row["location"].get("holder")) for serial, row in rows.items()},
            {
                "UPT-1": ("Delivered to Acme Bank", "Acme Bank"),
                "UPT-2": ("With Rami", "Rami"),
                "UPT-3": ("Reserved for Cedar Cafe", "Cedar Cafe"),
                "UPT-4": ("At Fix Co, for Maya", "Fix Co"),
            },
        )

    def test_search_finds_units_by_the_party_holding_them(self):
        for query, serial in (("acme", "UPT-1"), ("rami", "UPT-2"), ("cedar", "UPT-3"), ("maya", "UPT-4"), ("fix co", "UPT-4")):
            with self.subTest(query=query):
                self.assertEqual(set(self._units(q=query)), {serial})
        # "With" and "Delivered" are wording, not names.
        self.assertEqual(self._units(q="delivered"), {})

    def test_search_without_locations_is_unchanged(self):
        response = self.client.get("/api/stock/product-units/", {"q": "rami"})
        self.assertEqual(response.json(), [])

    def test_a_former_holder_is_not_matched(self):
        issue = IssueRecord.objects.get()
        return_issue_record(issue, return_reason="Back")

        self.assertEqual(self._units(q="rami"), {})

    def test_movements_name_the_party(self):
        movements = self.client.get(f"/api/stock/products/{self.product.pk}/movements/").json()
        parties = {
            (row["serial_number"], row["movement_type"]): row["party"] and (row["party"]["type"], row["party"]["name"])
            for row in movements
        }

        self.assertEqual(parties[("UPT-1", "received")], ("supplier", "Parts Co"))
        self.assertEqual(parties[("UPT-1", "delivered")], ("client", "Acme Bank"))
        self.assertEqual(parties[("UPT-2", "issued")], ("internal", "Rami"))
        self.assertEqual(parties[("UPT-3", "reserved")], ("client", "Cedar Cafe"))
        self.assertEqual(parties[("UPT-4", "sent_to_repair")], ("supplier", "Fix Co"))
        delivered = next(row for row in movements if row["movement_type"] == "delivered")
        self.assertEqual(delivered["party"]["id"], Client.objects.get(name="Acme Bank").pk)

    def test_journey_steps_name_the_party(self):
        def labels(unit):
            steps = self.client.get(f"/api/stock/product-units/{unit.pk}/journey/").json()
            return [step["label"] for step in steps]

        number = self.receiving.receiving_number
        issue = IssueRecord.objects.get()
        self.assertEqual(
            labels(self.assigned),
            [f"Received from Parts Co ({number})", f"Assigned to Rami ({issue.issue_number})"],
        )
        return_issue_record(issue, return_reason="Back")
        self.assertEqual(labels(self.assigned)[-1], f"Issue Returned by Rami ({issue.issue_number})")
        reservation = ReservationRecord.objects.get()
        self.assertEqual(labels(self.reserved)[-1], f"Reserved for Cedar Cafe ({reservation.reservation_number})")

    def test_global_search_says_who_has_the_unit(self):
        groups = self.client.get("/api/stock/search/", {"q": "UPT-1"}).json()["groups"]
        units = next(group for group in groups if group["key"] == "stock_units")
        self.assertEqual(units["results"][0]["subtitle"], "Zebra scanner - Sold - Acme Bank")


class ProductPageRecordTabsTests(StaffStockTestMixin, TestCase):
    """The product page's Receiving and Deliveries tabs list that product's records."""

    def setUp(self):
        super().setUp()
        brand = Brand.objects.create(brandname="Other brand")
        model = ProductModel.objects.create(brand=brand, modelname="O-1")
        self.other = Product.objects.create(
            descript="Other product", category=self.product.category, model=model
        )
        self.mixed = create_receiving_record(
            items=[
                {"product": self.product, "quantity": 2, "serial_numbers": ["PRT-1", "PRT-2"]},
                {"product": self.other, "quantity": 1, "serial_numbers": ["PRT-O1"]},
            ]
        )
        self.other_only = create_receiving_record(
            items=[{"product": self.other, "quantity": 1, "serial_numbers": ["PRT-O2"]}]
        )
        self.delivery = create_delivery_record(
            unit_ids=list(
                ProductUnit.objects.filter(serial_number__in=["PRT-1", "PRT-2"]).values_list("pk", flat=True)
            ),
            client_name_input="Tab Client",
        )
        self.other_delivery = create_delivery_record(
            unit_ids=[ProductUnit.objects.get(serial_number="PRT-O1").pk], client_name_input="Tab Client"
        )
        self.client.force_login(
            User.objects.create_superuser(username="prt-admin", email="prt@example.com", password="test-pass")
        )

    def _ids(self, url, **params):
        response = self.client.get(f"/api/stock/{url}/", params)
        self.assertEqual(response.status_code, 200, response.content)
        return [row["id"] for row in response.json()]

    def test_lists_filter_by_product_without_repeating_records(self):
        self.assertEqual(self._ids("receiving-records", product=self.product.pk), [self.mixed.pk])
        self.assertEqual(self._ids("deliveries", product=self.product.pk), [self.delivery.pk])
        self.assertCountEqual(
            self._ids("receiving-records", product=self.other.pk), [self.mixed.pk, self.other_only.pk]
        )
        self.assertEqual(len(self._ids("receiving-records")), 2)

    def test_product_filter_combines_with_search_and_refuses_bad_ids(self):
        self.assertEqual(self._ids("deliveries", product=self.product.pk, q="tab client"), [self.delivery.pk])
        for url in ("receiving-records", "deliveries"):
            with self.subTest(url=url):
                self.assertEqual(self._ids(url, product="abc"), [])
                self.assertEqual(self._ids(url, product="9" * 30), [])

    def test_a_cancelled_record_is_still_listed_with_its_lines(self):
        cancel_delivery_record(self.delivery, cancel_reason="Wrong client")

        row = self.client.get("/api/stock/deliveries/", {"product": self.product.pk}).json()[0]

        self.assertEqual(row["status"], "cancelled")
        self.assertEqual(len([i for i in row["items"] if i["product"] == self.product.pk]), 2)

    def test_the_record_view_permission_is_still_required(self):
        user = User.objects.create_user(username="prt-none", password="test-pass")
        user.groups.clear()
        self.client.force_login(user)

        for url in ("receiving-records", "deliveries"):
            with self.subTest(url=url):
                response = self.client.get(f"/api/stock/{url}/", {"product": self.product.pk})
                self.assertEqual(response.status_code, 403)

    def test_product_page_tabs_are_real(self):
        source = REACT_APP_SOURCE.read_text(encoding="utf-8")
        page = source[source.index("function ProductDetailsPage"):source.index("function ProductDetailMetric")]

        self.assertIn('["Receiving", receivingRecords.count]', page)
        self.assertIn('["Deliveries", deliveryRecords.count]', page)
        self.assertNotIn('["Receiving", 0]', page)
        self.assertNotIn('["Deliveries", 0]', page)
        self.assertIn("<ProductRecordsPanel", page)
