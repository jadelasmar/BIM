"""Share messages: the one helper that drafts email / WhatsApp / copy text
(utils/shareMessages.js), its use on the Orders board, and the contact details
the board needs (client phone and email on a request, supplier phone and email)."""

import shutil
import subprocess
from unittest import skipUnless

from ..models import Supplier
from .helpers import FRONTEND_SRC, PROJECT_ROOT, react_declarations
from .test_orders_board import OrdersApiTestCase

SHARE_HELPER = FRONTEND_SRC / "utils" / "shareMessages.js"
NODE_TESTS = [
    PROJECT_ROOT / "frontend" / "tests" / "shareMessages.test.js",
    PROJECT_ROOT / "frontend" / "tests" / "requestSuppliers.test.js",
    PROJECT_ROOT / "frontend" / "tests" / "csv.test.js",
    PROJECT_ROOT / "frontend" / "tests" / "globalSearch.test.js",
    PROJECT_ROOT / "frontend" / "tests" / "clientMerge.test.js",
    PROJECT_ROOT / "frontend" / "tests" / "taskloggerExport.test.js",
    PROJECT_ROOT / "frontend" / "tests" / "employeeImport.test.js",
    PROJECT_ROOT / "frontend" / "tests" / "breadcrumbs.test.js",
]
NODE = shutil.which("node")


class ShareMessagesHelperTests(OrdersApiTestCase):
    @skipUnless(NODE, "Node.js is not installed")
    def test_helper_unit_tests_pass_under_node(self):
        result = subprocess.run(
            [NODE, "--test", *(str(path) for path in NODE_TESTS)],
            capture_output=True,
            text=True,
            encoding="utf-8",
            timeout=120,
            cwd=PROJECT_ROOT / "frontend",
        )
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_helper_is_pure_and_never_mentions_money(self):
        source = SHARE_HELPER.read_text(encoding="utf-8")
        self.assertNotIn("react", source.lower())
        self.assertNotIn("document.", source)
        # Only the PO email to accounting carries a price, typed for that email.
        start = source.index("// The request to accounting to prepare the PO")
        rest = source[:start] + source[source.index("\n}\n", start) :]
        self.assertNotIn("price", rest.lower())
        self.assertNotIn("cost", source.lower())
        self.assertIn("https://wa.me/", source)
        self.assertIn("encodeURIComponent", source)

    def test_board_shares_through_the_one_helper(self):
        # Accounting list, PO draft and client serials all use ShareActions,
        # which builds its links with shareLinks; nothing sends on its own.
        actions = react_declarations("ShareActions")
        self.assertIn("shareLinks(", actions)
        self.assertIn("copyText(", actions)
        self.assertIn('target="_blank"', actions)
        self.assertNotIn("fetch(", actions)
        accounting = react_declarations("SendToAccountingPanel")
        self.assertIn("<ShareActions", accounting)
        self.assertIn("accountingListText(record)", accounting)
        self.assertNotIn("accountingMailto", accounting)
        # The PO drafts are one block per supplier (SupplierOrderBlocks).
        order = react_declarations("OrderFromSupplierPanel")
        self.assertIn("<SupplierOrderBlocks", order)
        blocks = react_declarations("SupplierOrderBlocks")
        self.assertIn("<ShareActions", blocks)
        self.assertIn("supplierPoMessage(", react_declarations("supplierGroupMessage"))
        deliver = react_declarations("DeliverOrderPanel")
        self.assertIn("<ShareActions", deliver)
        self.assertIn("clientSerialsMessage(", deliver)
        self.assertIn("record.client_phone", deliver)
        self.assertIn("record.client_email", deliver)

    def test_missing_contact_disables_the_button_with_a_reason(self):
        actions = react_declarations("ShareActions")
        self.assertIn("disabled", actions)
        self.assertIn("title=", actions)
        self.assertIn("missingEmail", actions)
        self.assertIn("missingPhone", actions)


class ShareContactPayloadTests(OrdersApiTestCase):
    def test_request_payload_carries_the_client_contact(self):
        self.acme.phone = "+961 3 123 456"
        self.acme.email = "it@acme.test"
        self.acme.save()
        request = self._request()
        self._login("share-support", "IT Support")

        row = self.client.get(self._url(request)).json()
        self.assertEqual((row["client_phone"], row["client_email"]), ("+961 3 123 456", "it@acme.test"))
        listed = self.client.get(self.BASE, {"open": "1"}).json()[0]
        self.assertEqual(listed["client_phone"], "+961 3 123 456")

    def test_client_contact_is_read_only(self):
        request = self._request()
        self._login("share-edit", "IT Support")
        response = self.client.patch(
            self._url(request), {"client_phone": "1", "client_email": "x@y.z"}, content_type="application/json"
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.acme.refresh_from_db()
        self.assertEqual((self.acme.phone, self.acme.email), ("", ""))

    def test_supplier_phone_and_email_are_optional_and_saved(self):
        self._login("share-supplier", "IT Support")
        bare = self.client.post("/api/stock/suppliers/", {"name": "Bare Supplier"}, content_type="application/json")
        self.assertEqual(bare.status_code, 201, bare.content)
        self.assertEqual((bare.json()["phone"], bare.json()["email"]), ("", ""))

        created = self.client.post(
            "/api/stock/suppliers/",
            {"name": "Contact Supplier", "phone": "+961 1 555 555", "email": "sales@supplier.test"},
            content_type="application/json",
        )
        self.assertEqual(created.status_code, 201, created.content)
        supplier = Supplier.objects.get(pk=created.json()["id"])
        self.assertEqual((supplier.phone, supplier.email), ("+961 1 555 555", "sales@supplier.test"))

        edited = self.client.patch(
            f"/api/stock/suppliers/{supplier.pk}/", {"email": "orders@supplier.test"}, content_type="application/json"
        )
        self.assertEqual(edited.status_code, 200, edited.content)
        self.assertEqual(edited.json()["email"], "orders@supplier.test")
        listed = self.client.get("/api/stock/suppliers/").json()
        row = next(item for item in listed if item["id"] == supplier.pk)
        self.assertEqual((row["phone"], row["email"]), ("+961 1 555 555", "orders@supplier.test"))

    def test_supplier_email_is_validated(self):
        self._login("share-supplier-bad", "IT Support")
        response = self.client.post(
            "/api/stock/suppliers/", {"name": "Bad Email", "email": "not-an-email"}, content_type="application/json"
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("email", response.json())
