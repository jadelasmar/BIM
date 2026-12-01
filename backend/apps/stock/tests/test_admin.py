from django.contrib import admin
from django.test import SimpleTestCase, TestCase
from django.utils import timezone

from ..admin import ProductAdmin, ProductUnitAdmin, ProductUnitPurchaseForm
from ..models import Brand, Category, Product, ProductModel, ProductUnit


# Tests for Product admin list/search/filter configuration.
class ProductAdminTests(SimpleTestCase):
    def setUp(self):
        self.product_admin = ProductAdmin(Product, admin.site)

    def test_product_admin_has_staff_friendly_listing_tools(self):
        self.assertEqual(
            self.product_admin.list_display,
            (
                "descript",
                "sku",
                "barcode",
                "total_quantity",
                "available_quantity",
                "reserved_quantity",
                "issued_quantity",
                "sold_quantity",
                "repair_quantity",
                "removed_quantity",
                "reorder_stock_level",
                "stock_alert",
                "category",
                "brand",
                "model",
                "isactive",
                "crdate",
            ),
        )
        self.assertEqual(
            self.product_admin.search_fields,
            ("descript", "sku", "barcode"),
        )
        self.assertEqual(
            self.product_admin.list_filter,
            ("category", "model__brand", "group", "isactive"),
        )
        self.assertEqual(self.product_admin.readonly_fields, ("sku", "crdate"))
        self.assertEqual(self.product_admin.ordering, ("descript", "sku"))
        self.assertEqual(
            self.product_admin.list_select_related,
            ("category", "model__brand", "group"),
        )


# Tests the available stock count shown in Product admin.
class ProductAdminStockCountTests(TestCase):
    def setUp(self):
        self.product_admin = ProductAdmin(Product, admin.site)
        category = Category.objects.create(name="Laser")
        brand = Brand.objects.create(brandname="Canon")
        model = ProductModel.objects.create(brand=brand, modelname="L100")
        self.product = Product.objects.create(
            descript="Canon laser printer",
            category=category,
            model=model,
        )

    def test_product_stock_counts_use_only_active_units(self):
        ProductUnit.objects.create(
            product=self.product,
            serial_number="AVAILABLE-1",
            status=ProductUnit.STATUS_AVAILABLE,
            isactive=True,
        )
        ProductUnit.objects.create(
            product=self.product,
            serial_number="AVAILABLE-2",
            status=ProductUnit.STATUS_AVAILABLE,
            isactive=True,
        )
        ProductUnit.objects.create(
            product=self.product,
            serial_number="INACTIVE",
            status=ProductUnit.STATUS_AVAILABLE,
            isactive=False,
        )
        ProductUnit.objects.create(
            product=self.product,
            serial_number="SOLD",
            status=ProductUnit.STATUS_SOLD,
            isactive=True,
        )
        ProductUnit.objects.create(
            product=self.product,
            serial_number="RESERVED",
            status=ProductUnit.STATUS_RESERVED,
            isactive=True,
        )
        ProductUnit.objects.create(
            product=self.product,
            serial_number="ISSUED",
            status=ProductUnit.STATUS_ISSUED,
            isactive=True,
        )
        ProductUnit.objects.create(
            product=self.product,
            serial_number="REPAIR",
            status=ProductUnit.STATUS_REPAIR,
            isactive=True,
        )
        ProductUnit.objects.create(
            product=self.product,
            serial_number="REMOVED",
            status=ProductUnit.STATUS_REMOVED,
            isactive=True,
        )

        # Total Stock = available + reserved + issued + repair. The sold unit,
        # the removed unit, and the isactive=False unit must not count toward it.
        self.assertEqual(self.product.total_units, 5)
        self.assertEqual(self.product.available_units, 2)
        self.assertEqual(self.product.reserved_units, 1)
        self.assertEqual(self.product.issued_units, 1)
        self.assertEqual(self.product.sold_units, 1)
        self.assertEqual(self.product.repair_units, 1)
        self.assertEqual(self.product.removed_units, 1)
        self.assertEqual(self.product_admin.total_quantity(self.product), 5)
        self.assertEqual(self.product_admin.available_quantity(self.product), 2)
        self.assertEqual(self.product_admin.removed_quantity(self.product), 1)

    def test_product_stock_alert_uses_product_thresholds(self):
        self.product.reorder_stock_level = 3
        self.product.save()
        ProductUnit.objects.create(
            product=self.product,
            serial_number="AVAILABLE-THRESHOLD",
            status=ProductUnit.STATUS_AVAILABLE,
            isactive=True,
        )

        self.assertTrue(self.product.is_low_stock)
        self.assertEqual(self.product.stock_alert_tone, "warning")
        self.assertEqual(self.product_admin.stock_alert(self.product), "Low")

    def test_sold_units_do_not_count_as_available_after_admin_action(self):
        product_unit_admin = ProductUnitAdmin(ProductUnit, admin.site)
        unit = ProductUnit.objects.create(
            product=self.product,
            serial_number="SELL-ME",
            status=ProductUnit.STATUS_AVAILABLE,
            isactive=True,
        )

        product_unit_admin.mark_as_sold(
            request=None,
            queryset=ProductUnit.objects.filter(pk=unit.pk),
        )
        unit.refresh_from_db()

        self.assertEqual(unit.status, ProductUnit.STATUS_SOLD)
        self.assertEqual(unit.sold_date, timezone.localdate())
        self.assertEqual(self.product_admin.available_quantity(self.product), 0)


# Tests for ProductUnit admin list/search/filter/form layout configuration.
class ProductUnitAdminTests(SimpleTestCase):
    def setUp(self):
        self.product_unit_admin = ProductUnitAdmin(ProductUnit, admin.site)

    def test_product_unit_admin_has_staff_friendly_listing_tools(self):
        self.assertEqual(
            self.product_unit_admin.list_display,
            (
                "product",
                "serial_number",
                "status",
                "supplier",
                "cost",
                "selling_price",
                "purchase_date",
                "sold_date",
                "isactive",
            ),
        )
        self.assertEqual(
            self.product_unit_admin.search_fields,
            (
                "serial_number",
                "product__descript",
                "product__sku",
                "product__barcode",
            ),
        )
        self.assertEqual(
            self.product_unit_admin.list_filter,
            (
                "status",
                "product__category",
                "product__model__brand",
                "supplier",
                "isactive",
                "purchase_date",
                "sold_date",
            ),
        )
        self.assertEqual(self.product_unit_admin.readonly_fields, ("crdate",))
        self.assertEqual(self.product_unit_admin.actions, ("mark_as_sold",))
        self.assertEqual(
            self.product_unit_admin.list_select_related,
            ("product", "product__category", "product__model__brand", "supplier"),
        )
        self.assertEqual(
            self.product_unit_admin.autocomplete_fields,
            ("product", "supplier"),
        )
        self.assertEqual(
            self.product_unit_admin.fieldsets,
            (
                (
                    "Stock item",
                    {
                        "fields": (
                            "product",
                            "serial_number",
                            "status",
                            "isactive",
                        )
                    },
                ),
                (
                    "Purchase",
                    {
                        "fields": (
                            "supplier",
                            "cost",
                            "purchase_date",
                        )
                    },
                ),
                (
                    "Sale",
                    {
                        "fields": (
                            "selling_price",
                            "sold_date",
                        )
                    },
                ),
                (
                    "Notes",
                    {
                        "fields": (
                            "notes",
                            "crdate",
                        )
                    },
                ),
            ),
        )


# Tests purchase defaults used when adding new ProductUnit records.
class ProductUnitPurchaseFormTests(SimpleTestCase):
    def test_new_product_unit_defaults_to_available_purchase_today(self):
        form = ProductUnitPurchaseForm()

        self.assertEqual(
            form.fields["status"].initial,
            ProductUnit.STATUS_AVAILABLE,
        )
        self.assertEqual(form.fields["purchase_date"].initial, timezone.localdate())


# Tests selling workflow behavior in ProductUnit admin.
class ProductUnitSellingWorkflowTests(TestCase):
    def setUp(self):
        self.product_unit_admin = ProductUnitAdmin(ProductUnit, admin.site)
        category = Category.objects.create(name="Laser")
        brand = Brand.objects.create(brandname="Canon")
        model = ProductModel.objects.create(brand=brand, modelname="L100")
        product = Product.objects.create(
            descript="Canon laser printer",
            category=category,
            model=model,
        )
        self.unit = ProductUnit.objects.create(
            product=product,
            serial_number="SOLD-BY-FORM",
            status=ProductUnit.STATUS_AVAILABLE,
        )

    def test_admin_save_sets_sold_date_when_unit_is_sold(self):
        self.unit.status = ProductUnit.STATUS_SOLD
        self.unit.selling_price = 250

        self.product_unit_admin.save_model(
            request=None,
            obj=self.unit,
            form=None,
            change=True,
        )
        self.unit.refresh_from_db()

        self.assertEqual(self.unit.status, ProductUnit.STATUS_SOLD)
        self.assertEqual(self.unit.selling_price, 250)
        self.assertEqual(self.unit.sold_date, timezone.localdate())
