"""One client request bought from several suppliers: the supplier of each line,
ordering, partial receiving, history, the old single-supplier rows and the
payload the Orders board reads."""

import importlib

from django.core.exceptions import ValidationError
from django.apps import apps as django_apps
from django.db import connection

from ..models import Supplier
from ..services import create_receiving_record, step_back_client_request, update_client_request
from .helpers import react_declarations
from .test_orders_board import OrdersApiTestCase


class RequestSupplierTestCase(OrdersApiTestCase):
    def setUp(self):
        super().setUp()
        self.ctnet = Supplier.objects.create(name="CTNet", phone="+961 1 111", email="ct@example.com")
        self.ayoub = Supplier.objects.create(name="ayoubcomputers")

    def _two_line_request(self):
        request = self._request(lines=[(self.pos, 1), (self.product, 2)])
        day = request.request_date
        self._advance(request, "waiting_po", po_sent_date=day)
        self._advance(request, "po_approved", po_approved_date=day, po_number="PO-7")
        return request

    def _order_split(self, request):
        return self._advance(
            request,
            "ordered",
            order_date=request.request_date,
            expected_date=request.request_date,
            line_suppliers=[
                {"line": self._line(request, self.pos), "supplier": self.ctnet},
                {"line": self._line(request, self.product), "supplier": self.ayoub},
            ],
        )


class OrderFromSeveralSuppliersTests(RequestSupplierTestCase):
    def test_each_line_gets_its_supplier_and_the_summary_is_empty(self):
        request = self._order_split(self._two_line_request())
        self.assertEqual(request.status, "ordered")
        self.assertIsNone(request.supplier)
        self.assertEqual(self._line(request, self.pos).supplier, self.ctnet)
        self.assertEqual(self._line(request, self.product).supplier, self.ayoub)

    def test_one_supplier_for_all_lines_sets_the_summary(self):
        request = self._two_line_request()
        request = self._advance(
            request,
            "ordered",
            order_date=request.request_date,
            line_suppliers=[
                {"line": line, "supplier": self.ctnet} for line in request.lines.all()
            ],
        )
        self.assertEqual(request.supplier, self.ctnet)

    def test_legacy_single_supplier_covers_every_line(self):
        request = self._two_line_request()
        request = self._advance(
            request, "ordered", order_date=request.request_date, supplier=self.ctnet
        )
        self.assertEqual(request.supplier, self.ctnet)
        self.assertEqual({line.supplier_id for line in request.lines.all()}, {self.ctnet.pk})

    def test_a_line_without_supplier_blocks_ordering(self):
        request = self._two_line_request()
        with self.assertRaisesMessage(ValidationError, f"Choose the supplier for {self.product}."):
            self._advance(
                request,
                "ordered",
                order_date=request.request_date,
                line_suppliers=[{"line": self._line(request, self.pos), "supplier": self.ctnet}],
            )
        request.refresh_from_db()
        self.assertEqual(request.status, "po_approved")
        with self.assertRaisesMessage(ValidationError, "Supplier is required."):
            self._advance(request, "ordered", order_date=request.request_date)

    def test_a_line_filled_from_stock_needs_no_supplier(self):
        request = self._two_line_request()
        self._reserve(request, [self._unit("ST-1"), self._unit("ST-2")], line=self._line(request, self.product))
        request = self._advance(
            request,
            "ordered",
            order_date=request.request_date,
            line_suppliers=[{"line": self._line(request, self.pos), "supplier": self.ctnet}],
        )
        self.assertEqual(request.status, "ordered")
        self.assertEqual(request.supplier, self.ctnet)
        self.assertIsNone(self._line(request, self.product).supplier)

    def test_a_typed_supplier_name_is_created(self):
        request = self._two_line_request()
        request = self._advance(
            request,
            "ordered",
            order_date=request.request_date,
            line_suppliers=[
                {"line": self._line(request, self.pos), "supplier_name_input": "New Vendor"},
                {"line": self._line(request, self.product), "supplier": self.ayoub},
            ],
        )
        self.assertEqual(self._line(request, self.pos).supplier.name, "New Vendor")

    def test_line_of_another_request_is_refused(self):
        request = self._two_line_request()
        other = self._request(lines=[(self.pos, 1)])
        with self.assertRaisesMessage(ValidationError, "does not belong"):
            self._advance(
                request,
                "ordered",
                order_date=request.request_date,
                line_suppliers=[{"line": self._line(other, self.pos), "supplier": self.ctnet}],
            )

    def test_line_suppliers_are_logged_in_history(self):
        request = self._order_split(self._two_line_request())
        history = self._history(request)
        self.assertIn(
            ("Suppliers", "", f"ayoubcomputers: {self.product}; CTNet: {self.pos}"), history
        )

    def test_correcting_a_line_supplier_is_logged_and_updates_the_summary(self):
        request = self._order_split(self._two_line_request())
        update_client_request(
            request,
            changed_by=self.user,
            line_suppliers=[{"line": self._line(request, self.product), "supplier": self.ctnet}],
        )
        request.refresh_from_db()
        self.assertEqual(request.supplier, self.ctnet)
        self.assertIn(
            (
                "Suppliers",
                f"ayoubcomputers: {self.product}; CTNet: {self.pos}",
                f"CTNet: {self.pos}, {self.product}",
            ),
            self._history(request),
        )

    def test_supplier_cannot_be_set_before_ordering(self):
        request = self._two_line_request()
        with self.assertRaisesMessage(ValidationError, "has not reached"):
            update_client_request(
                request,
                changed_by=self.user,
                line_suppliers=[{"line": self._line(request, self.pos), "supplier": self.ctnet}],
            )

    def test_step_back_clears_line_suppliers(self):
        request = self._order_split(self._two_line_request())
        request = step_back_client_request(request, reason="wrong", changed_by=self.user)
        self.assertEqual(request.status, "po_approved")
        self.assertIsNone(request.supplier)
        self.assertEqual({line.supplier_id for line in request.lines.all()}, {None})

    def test_a_line_added_after_ordering_takes_the_single_supplier(self):
        request = self._request(lines=[(self.pos, 1)])
        day = request.request_date
        self._advance(request, "waiting_po", po_sent_date=day)
        self._advance(request, "po_approved", po_approved_date=day, po_number="PO-1")
        request = self._advance(request, "ordered", order_date=day, supplier=self.ctnet)
        update_client_request(
            request,
            changed_by=self.user,
            lines=[{"product": self.pos, "quantity": 1}, {"product": self.product, "quantity": 1}],
        )
        self.assertEqual(self._line(request, self.product).supplier, self.ctnet)


class ReceivingPerSupplierTests(RequestSupplierTestCase):
    def test_partial_then_full_receive_moves_the_request_on(self):
        request = self._order_split(self._two_line_request())
        pos_line = self._line(request, self.pos)
        printer_line = self._line(request, self.product)

        create_receiving_record(
            items=[
                {
                    "product": self.pos,
                    "quantity": 1,
                    "serial_numbers": ["POS-1"],
                    "request_line": pos_line,
                }
            ],
            supplier=self.ctnet,
            po_number="PO-7",
            created_by=self.user,
        )
        self.assertEqual(self._status(request), "ordered")
        self.assertEqual(self._progress(pos_line)["filled"], 1)
        self.assertEqual(self._progress(printer_line)["filled"], 0)

        create_receiving_record(
            items=[
                {
                    "product": self.product,
                    "quantity": 2,
                    "serial_numbers": ["PR-1", "PR-2"],
                    "request_line": printer_line,
                }
            ],
            supplier=self.ayoub,
            po_number="PO-7",
            created_by=self.user,
        )
        self.assertEqual(self._status(request), "received")


class OldSingleSupplierRowsTests(RequestSupplierTestCase):
    def test_lines_without_supplier_read_as_the_request_supplier(self):
        request = self._two_line_request()
        # An old row: the request has a supplier and its lines have none.
        type(request).objects.filter(pk=request.pk).update(status="ordered", supplier=self.ctnet)
        self._login("reader", "Administrator")
        data = self.client.get(self._url(request)).json()
        self.assertEqual({line["supplier"] for line in data["lines"]}, {self.ctnet.pk})
        self.assertEqual([entry["name"] for entry in data["suppliers"]], ["CTNet"])
        self.assertEqual(data["waiting_suppliers"], ["CTNet"])

    def test_migration_backfills_old_lines(self):
        request = self._two_line_request()
        type(request).objects.filter(pk=request.pk).update(supplier=self.ayoub)
        migration = importlib.import_module(
            "apps.stock.migrations.0055_client_request_line_supplier"
        )
        migration.backfill_line_suppliers(django_apps, connection.schema_editor)
        self.assertEqual({line.supplier_id for line in request.lines.all()}, {self.ayoub.pk})


class RequestSupplierPayloadTests(RequestSupplierTestCase):
    def test_payload_groups_suppliers_and_lists_who_is_still_awaited(self):
        request = self._order_split(self._two_line_request())
        self._login("reader", "Administrator")
        data = self.client.get(self._url(request)).json()
        self.assertIsNone(data["supplier"])
        self.assertEqual(
            [(entry["id"], entry["name"]) for entry in data["suppliers"]],
            [(self.ctnet.pk, "CTNet"), (self.ayoub.pk, "ayoubcomputers")],
        )
        self.assertEqual(data["waiting_suppliers"], ["CTNet", "ayoubcomputers"])
        by_product = {line["product"]: line for line in data["lines"]}
        self.assertEqual(by_product[self.pos.pk]["supplier_name"], "CTNet")

        create_receiving_record(
            items=[
                {
                    "product": self.pos,
                    "quantity": 1,
                    "serial_numbers": ["POS-1"],
                    "request_line": self._line(request, self.pos),
                }
            ],
            supplier=self.ctnet,
            created_by=self.user,
        )
        data = self.client.get(self._url(request)).json()
        self.assertEqual(data["waiting_suppliers"], ["ayoubcomputers"])
        self.assertEqual(data["status"], "ordered")

    def test_suggested_supplier_is_the_last_one_used_for_the_product(self):
        first = self._two_line_request()
        self._order_split(first)
        second = self._request(lines=[(self.pos, 1)])
        self._login("reader", "Administrator")
        data = self.client.get(self._url(second)).json()
        self.assertEqual(data["lines"][0]["suggested_supplier"], self.ctnet.pk)
        self.assertEqual(data["lines"][0]["suggested_supplier_name"], "CTNet")

    def test_suggested_supplier_falls_back_to_the_last_receiving(self):
        create_receiving_record(
            items=[{"product": self.pos, "quantity": 1, "serial_numbers": ["S-1"]}],
            supplier=self.ayoub,
            created_by=self.user,
        )
        request = self._request(lines=[(self.pos, 1)])
        self._login("reader", "Administrator")
        data = self.client.get(self._url(request)).json()
        self.assertEqual(data["lines"][0]["suggested_supplier"], self.ayoub.pk)

    def test_list_search_matches_a_line_supplier(self):
        request = self._order_split(self._two_line_request())
        self._login("reader", "Administrator")
        found = self.client.get(f"{self.BASE}?q=ayoub").json()
        self.assertEqual([row["id"] for row in found], [request.pk])

    def test_advance_api_takes_line_suppliers(self):
        request = self._two_line_request()
        self._login("orderer", "Administrator")
        response = self._post(
            self._url(request, "advance"),
            {
                "to_stage": "ordered",
                "order_date": request.request_date.isoformat(),
                "line_suppliers": [
                    {"line": self._line(request, self.pos).pk, "supplier": self.ctnet.pk},
                    {"line": self._line(request, self.product).pk, "supplier": self.ayoub.pk},
                ],
            },
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["status"], "ordered")
        self.assertEqual(len(response.json()["suppliers"]), 2)

    def test_advance_api_permission_is_unchanged(self):
        request = self._two_line_request()
        self._login("viewer", "Viewer")
        response = self._post(
            self._url(request, "advance"),
            {
                "to_stage": "ordered",
                "order_date": request.request_date.isoformat(),
                "line_suppliers": [
                    {"line": line.pk, "supplier": self.ctnet.pk} for line in request.lines.all()
                ],
            },
        )
        self.assertEqual(response.status_code, 403)


class RequestSupplierPanelSourceTests(RequestSupplierTestCase):
    def test_order_panel_picks_a_supplier_per_line_and_drafts_per_supplier(self):
        panel = react_declarations("OrderFromSupplierPanel")
        self.assertIn("<LineSupplierFields", panel)
        self.assertIn("defaultLineSuppliers(record)", panel)
        self.assertIn("line_suppliers: lineSuppliersPayload(", panel)
        self.assertIn("<SupplierOrderBlocks", panel)
        self.assertNotIn("supplierPayload", panel)

    def test_receive_panel_limits_the_supplier_and_its_lines(self):
        panel = react_declarations("ReceiveOrderPanel")
        self.assertIn("firstWaitingSupplierId(record)", panel)
        self.assertIn("outstandingLinesFor(record, form.supplier)", panel)
        self.assertIn("record.suppliers", panel)
        # Still the one receiving endpoint, with each line linked to its request line.
        self.assertIn("data.api.receivingRecords", panel)
        self.assertIn("request_line: line.id", panel)

    def test_supplier_blocks_use_the_shared_share_helper(self):
        blocks = react_declarations("SupplierOrderBlocks")
        self.assertIn("supplierGroupMessage(group, record)", blocks)
        self.assertIn("<ShareActions", blocks)
        helper = react_declarations("supplierGroupMessage")
        self.assertIn("supplierPoMessage(", helper)

    def test_request_pages_use_line_suppliers(self):
        self.assertIn("line_suppliers", react_declarations("ClientRequestNextStep"))
        self.assertIn("line_suppliers", react_declarations("ClientRequestEditPanel"))
        self.assertIn("<RequestSupplierBlocks", react_declarations("ClientRequestDetailPage"))
        search = react_declarations("orderMatchesSearch")
        self.assertIn("line.supplier_name", search)
        self.assertIn("waitingSuppliersText", react_declarations("clientRequestStanding"))
