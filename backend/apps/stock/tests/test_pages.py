from django.contrib.auth.models import Permission, User
from django.test import TestCase

from ..models import Brand, Category, Product, ProductModel


class ReactPageTests(TestCase):
    def test_operations_module_and_page_are_available_for_stock_workflows(self):
        user = User.objects.create_user(username="operator", password="test-pass")
        user.user_permissions.add(
            Permission.objects.get(codename="view_product"),
            Permission.objects.get(codename="add_productunit"),
            Permission.objects.get(codename="change_productunit"),
        )
        self.client.force_login(user)

        command_response = self.client.get("/")
        operations_module = next(
            module
            for module in command_response.context["initial_data"]["modules"]
            if module["name"] == "Operations"
        )
        operations_nav = next(
            item
            for item in command_response.context["initial_data"]["navigation"]["primary"]
            if item["name"] == "Operations"
        )
        operations_response = self.client.get("/operations/")

        self.assertTrue(operations_module["enabled"])
        self.assertEqual(operations_module["href"], "/operations/")
        self.assertEqual(operations_module["count"], 7)
        self.assertTrue(operations_nav["enabled"])
        self.assertEqual(operations_nav["href"], "/operations/")
        self.assertEqual(operations_response.status_code, 200)
        self.assertTemplateUsed(operations_response, "bim/react_app.html")
        self.assertEqual(
            operations_response.context["initial_data"]["currentPath"],
            "/operations/",
        )

    def test_inventory_react_page_uses_inventory_navigation(self):
        user = User.objects.create_user(username="viewer", password="test-pass")
        user.user_permissions.add(Permission.objects.get(codename="view_product"))
        self.client.force_login(user)

        response = self.client.get("/inventory/")

        self.assertEqual(response.status_code, 200)
        self.assertTemplateUsed(response, "bim/react_app.html")
        self.assertEqual(response.context["initial_data"]["currentPath"], "/inventory/")
        inventory_nav = next(
            item
            for item in response.context["initial_data"]["navigation"]["primary"]
            if item["name"] == "Inventory"
        )
        self.assertTrue(inventory_nav["active"])
        self.assertEqual(
            response.context["initial_data"]["api"]["products"],
            "/api/stock/products/",
        )

    def test_add_product_react_page_uses_add_product_route(self):
        user = User.objects.create_user(username="operator", password="test-pass")
        user.user_permissions.add(
            Permission.objects.get(codename="view_product"),
            Permission.objects.get(codename="add_product"),
        )
        self.client.force_login(user)

        response = self.client.get("/inventory/products/new/")

        self.assertEqual(response.status_code, 200)
        self.assertTemplateUsed(response, "bim/react_app.html")
        self.assertEqual(
            response.context["initial_data"]["currentPath"],
            "/inventory/products/new/",
        )
        add_action = next(
            action
            for action in response.context["initial_data"]["quickActions"]
            if action["label"] == "Add Product"
        )
        self.assertEqual(add_action["href"], "/inventory/products/new/")

    def test_product_detail_react_page_uses_product_detail_route(self):
        user = User.objects.create_user(username="viewer", password="test-pass")
        user.user_permissions.add(Permission.objects.get(codename="view_product"))
        category = Category.objects.create(name="Laser")
        brand = Brand.objects.create(brandname="Canon")
        model = ProductModel.objects.create(brand=brand, modelname="L100")
        product = Product.objects.create(
            descript="Canon laser printer",
            category=category,
            model=model,
        )
        self.client.force_login(user)

        response = self.client.get(f"/inventory/products/{product.pk}/")

        self.assertEqual(response.status_code, 200)
        self.assertTemplateUsed(response, "bim/react_app.html")
        self.assertEqual(
            response.context["initial_data"]["currentPath"],
            f"/inventory/products/{product.pk}/",
        )
        self.assertEqual(
            response.context["initial_data"]["api"]["productDetail"].format(
                id=product.pk,
            ),
            f"/api/stock/products/{product.pk}/",
        )

    def test_add_stock_unit_react_page_uses_stock_unit_route(self):
        user = User.objects.create_user(username="operator", password="test-pass")
        user.user_permissions.add(
            Permission.objects.get(codename="view_product"),
            Permission.objects.get(codename="view_supplier"),
            Permission.objects.get(codename="add_receivingrecord"),
            Permission.objects.get(codename="add_productunit"),
        )
        self.client.force_login(user)

        response = self.client.get("/inventory/stock-units/new/")

        self.assertEqual(response.status_code, 200)
        self.assertTemplateUsed(response, "bim/react_app.html")
        self.assertEqual(
            response.context["initial_data"]["currentPath"],
            "/inventory/stock-units/new/",
        )
        add_stock_unit_action = next(
            action
            for action in response.context["initial_data"]["quickActions"]
            if action["label"] == "Add Unit"
        )
        self.assertEqual(add_stock_unit_action["href"], "/inventory/stock-units/new/")

    def test_receive_stock_react_page_uses_receiving_route(self):
        user = User.objects.create_user(username="receiver", password="test-pass")
        user.user_permissions.add(
            Permission.objects.get(codename="view_product"),
            Permission.objects.get(codename="view_supplier"),
            Permission.objects.get(codename="add_receivingrecord"),
            Permission.objects.get(codename="add_productunit"),
        )
        self.client.force_login(user)

        response = self.client.get("/operations/receiving/new/")

        self.assertEqual(response.status_code, 200)
        self.assertTemplateUsed(response, "bim/react_app.html")
        self.assertEqual(
            response.context["initial_data"]["currentPath"],
            "/operations/receiving/new/",
        )
        receive_stock_action = next(
            action
            for action in response.context["initial_data"]["quickActions"]
            if action["label"] == "Receive Stock"
        )
        self.assertEqual(receive_stock_action["href"], "/operations/receiving/new/")

        old_response = self.client.get("/inventory/receiving/new/")
        self.assertEqual(old_response.status_code, 404)

    def test_receiving_records_react_page_exposes_receiving_api(self):
        user = User.objects.create_user(username="receiver", password="test-pass")
        user.user_permissions.add(Permission.objects.get(codename="view_receivingrecord"))
        self.client.force_login(user)

        response = self.client.get("/operations/receiving/")

        self.assertEqual(response.status_code, 200)
        self.assertTemplateUsed(response, "bim/react_app.html")
        self.assertEqual(
            response.context["initial_data"]["currentPath"],
            "/operations/receiving/",
        )
        self.assertEqual(
            response.context["initial_data"]["api"]["receivingRecords"],
            "/api/stock/receiving-records/",
        )
        self.assertEqual(
            response.context["initial_data"]["api"]["receivingRecordDetail"].format(id=42),
            "/api/stock/receiving-records/42/",
        )

    def test_create_delivery_react_page_uses_delivery_route(self):
        user = User.objects.create_user(username="support", password="test-pass")
        user.user_permissions.add(
            Permission.objects.get(codename="view_product"),
            Permission.objects.get(codename="view_productunit"),
            Permission.objects.get(codename="add_deliveryrecord"),
            Permission.objects.get(codename="change_productunit"),
        )
        self.client.force_login(user)

        response = self.client.get("/operations/deliveries/new/")

        self.assertEqual(response.status_code, 200)
        self.assertTemplateUsed(response, "bim/react_app.html")
        self.assertEqual(
            response.context["initial_data"]["currentPath"],
            "/operations/deliveries/new/",
        )
        delivery_action = next(
            action
            for action in response.context["initial_data"]["quickActions"]
            if action["label"] == "Create Delivery"
        )
        self.assertEqual(delivery_action["href"], "/operations/deliveries/new/")

        old_response = self.client.get("/inventory/deliveries/new/")
        self.assertEqual(old_response.status_code, 404)

    def test_delivery_records_shell_exposes_delivery_detail_api(self):
        user = User.objects.create_user(username="dispatcher", password="test-pass")
        user.user_permissions.add(Permission.objects.get(codename="view_deliveryrecord"))
        self.client.force_login(user)

        response = self.client.get("/operations/deliveries/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.context["initial_data"]["api"]["deliveries"],
            "/api/stock/deliveries/",
        )
        self.assertEqual(
            response.context["initial_data"]["api"]["deliveryDetail"].format(id=42),
            "/api/stock/deliveries/42/",
        )

    def test_settings_react_page_provides_theme_settings(self):
        user = User.objects.create_user(username="viewer", password="test-pass")
        self.client.force_login(user)

        response = self.client.get("/settings/")

        self.assertEqual(response.status_code, 200)
        self.assertTemplateUsed(response, "bim/react_app.html")
        self.assertEqual(response.context["initial_data"]["currentPath"], "/settings/")
        secondary = response.context["initial_data"]["navigation"]["secondary"]
        self.assertEqual([item["name"] for item in secondary], ["Activity log"])
        self.assertEqual(response.context["initial_data"]["theme"]["storageKey"], "bim-nexus-theme")
        self.assertEqual(response.context["initial_data"]["theme"]["default"], "dark")
