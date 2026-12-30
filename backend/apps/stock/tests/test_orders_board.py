"""Orders board: the Sent to accounting and Invoiced stages, Number, the
board's payload (column, days in stage, held units) and the /orders/ page."""

from datetime import timedelta
from pathlib import Path

from django.contrib.auth.models import Group, Permission, User
from django.core.exceptions import ValidationError

from ..models import ClientRequest, DeliveryRecord, ReceivingRecord, ReservationRecord, StockMovement
from ..selectors import (
    client_request_attention,
    client_request_attention_count,
    client_request_board_column,
    client_request_days_in_stage,
)
from ..services import (
    cancel_client_request,
    release_reservation_record,
    step_back_client_request,
    update_client_request,
)
from .helpers import ClientRequestTestCase, react_declarations


class OrdersStageTestCase(ClientRequestTestCase):
    def _received(self, serial="OB-1"):
        """A one-line request filled from stock: Received."""
        request = self._request()
        reservation = self._reserve(request, [self._unit(serial)])
        request.refresh_from_db()
        return request, reservation

    def _invoiced(self, serial="OB-1"):
        request, reservation = self._received(serial)
        self._advance(request, "sent_to_accounting", accounting_sent_date=self.today)
        request = self._advance(
            request, "invoiced", invoice_number="INV-1", invoice_date=self.today
        )
        return request, reservation


class ClientRequestAccountingStageTests(OrdersStageTestCase):
    def test_new_stages_move_one_at_a_time(self):
        request, _reservation = self._received()
        movements = StockMovement.objects.count()

        request = self._advance(request, "sent_to_accounting", accounting_sent_date=self.today)
        self.assertEqual((request.status, request.accounting_sent_date), ("sent_to_accounting", self.today))
        with self.assertRaisesMessage(ValidationError, "not the next stage"):
            self._advance(request, "sent_to_accounting", accounting_sent_date=self.today)

        request = self._advance(request, "invoiced", invoice_number=" INV-9 ", invoice_date=self.today)
        self.assertEqual((request.status, request.invoice_number), ("invoiced", "INV-9"))
        with self.assertRaisesMessage(ValidationError, "not the next stage"):
            self._advance(request, "delivered")
        history = self._history(request)
        self.assertIn(("Stage", "Received", "Sent to accounting"), history)
        self.assertIn(("Stage", "Sent to accounting", "Invoiced"), history)
        self.assertIn(("Invoice number", "", "INV-9"), history)
        self.assertEqual(StockMovement.objects.count(), movements)

    def test_new_stage_fields_required_in_date_order(self):
        yesterday = self.today - timedelta(days=1)
        request, _reservation = self._received()
        for fields, message in (
            ({}, "Sent to accounting date is required."),
            ({"accounting_sent_date": yesterday}, "Sent to accounting date cannot be before the received date."),
        ):
            with self.subTest(message=message):
                with self.assertRaisesMessage(ValidationError, message):
                    self._advance(request, "sent_to_accounting", **fields)
        self._advance(request, "sent_to_accounting", accounting_sent_date=self.today)

        for fields, message in (
            ({"invoice_date": self.today}, "Invoice number is required."),
            ({"invoice_number": "INV-1"}, "Invoice date is required."),
            (
                {"invoice_number": "INV-1", "invoice_date": yesterday},
                "Invoice date cannot be before the sent to accounting date.",
            ),
        ):
            with self.subTest(message=message):
                with self.assertRaisesMessage(ValidationError, message):
                    self._advance(request, "invoiced", **fields)
        self.assertEqual(self._status(request), "sent_to_accounting")

    def test_step_back_new_stages(self):
        request, _reservation = self._invoiced()

        request = step_back_client_request(request, reason="Wrong invoice", changed_by=self.user)
        self.assertEqual((request.status, request.invoice_number, request.invoice_date), ("sent_to_accounting", "", None))
        self.assertEqual(request.accounting_sent_date, self.today)
        request = step_back_client_request(request, reason="Not sent yet")
        self.assertEqual((request.status, request.accounting_sent_date), ("received", None))
        with self.assertRaisesMessage(ValidationError, "cannot be stepped back"):
            step_back_client_request(request, reason="Further")

    def test_stock_fill_goes_to_ready_stage_and_keeps_it(self):
        request, reservation = self._invoiced()

        release_reservation_record(reservation, released_by=self.user, release_reason="Wrong unit")
        request.refresh_from_db()
        self.assertEqual((request.status, request.invoice_number), ("requested", "INV-1"))

        self._reserve(request, [self._unit("OB-2")])
        self.assertEqual(self._status(request), "invoiced")

    def test_request_refilled_on_a_later_day_stays_editable(self):
        request, reservation = self._invoiced()
        earlier = self.today - timedelta(days=9)
        ClientRequest.objects.filter(pk=request.pk).update(
            request_date=earlier, received_date=earlier, accounting_sent_date=earlier, invoice_date=earlier
        )
        release_reservation_record(reservation, released_by=self.user, release_reason="Wrong unit")
        self._reserve(ClientRequest.objects.get(pk=request.pk), [self._unit("OB-2")])
        request = ClientRequest.objects.get(pk=request.pk)
        self.assertEqual((request.status, request.received_date), ("invoiced", self.today))

        update_client_request(request, notes="Refilled", quotation_number="Q-3", changed_by=self.user)

        request.refresh_from_db()
        self.assertEqual((request.notes, request.quotation_number), ("Refilled", "Q-3"))

    def test_returned_order_counts_days_from_its_refill(self):
        # Invoiced nine days ago, released, refilled today: it re-entered To
        # deliver today, so its card is not red on arrival.
        request, reservation = self._invoiced()
        earlier = self.today - timedelta(days=9)
        ClientRequest.objects.filter(pk=request.pk).update(
            request_date=earlier, received_date=earlier, accounting_sent_date=earlier, invoice_date=earlier
        )
        self.assertEqual(client_request_days_in_stage(ClientRequest.objects.get(pk=request.pk), today=self.today), 9)
        release_reservation_record(reservation, released_by=self.user, release_reason="Wrong unit")
        self._reserve(ClientRequest.objects.get(pk=request.pk), [self._unit("OB-2")])

        request = ClientRequest.objects.get(pk=request.pk)
        self.assertEqual(request.status, "invoiced")
        self.assertEqual(client_request_days_in_stage(request, today=self.today), 0)

    def test_delivery_from_invoiced_is_delivered(self):
        request, reservation = self._invoiced()

        self._deliver(reservation)

        request.refresh_from_db()
        self.assertEqual((request.status, request.delivered_date), ("delivered", self.today))
        self.assertEqual(request.invoice_number, "INV-1")

    def test_cancel_from_invoiced_releases(self):
        request, reservation = self._invoiced()

        cancel_client_request(request, cancel_reason="Client cancelled", cancelled_by=self.user)

        reservation.refresh_from_db()
        self.assertEqual(self._status(request), "cancelled")
        self.assertEqual(reservation.status, ReservationRecord.STATUS_RELEASED)

    def test_quotation_number_saved_edited_and_logged(self):
        request = self._request(quotation_number=" Q-12 ")
        self.assertEqual(request.quotation_number, "Q-12")

        request = update_client_request(request, quotation_number="Q-13", changed_by=self.user)

        self.assertEqual(request.quotation_number, "Q-13")
        self.assertIn(("Number", "Q-12", "Q-13"), self._history(request))

    def test_new_stage_fields_editable_once_reached(self):
        request, _reservation = self._received()
        with self.assertRaisesMessage(ValidationError, "has not reached the stage"):
            update_client_request(request, invoice_number="INV-2")

        request, _reservation = self._invoiced("OB-3")
        request = update_client_request(request, invoice_number="INV-2", changed_by=self.user)
        self.assertEqual((request.status, request.invoice_number), ("invoiced", "INV-2"))
        with self.assertRaisesMessage(ValidationError, "cannot be before"):
            update_client_request(request, invoice_date=self.today - timedelta(days=5))

    def test_undelivered_attention_covers_ready_stages(self):
        request, _reservation = self._invoiced()
        late = self.today - timedelta(days=8)
        ClientRequest.objects.filter(pk=request.pk).update(received_date=late)

        self.assertIn("undelivered", client_request_attention(ClientRequest.objects.get(pk=request.pk)))
        self.assertEqual(client_request_attention_count("undelivered"), 1)


class OrdersApiTestCase(OrdersStageTestCase):
    BASE = "/api/stock/client-requests/"

    def _login(self, username, group=None, codenames=()):
        user = User.objects.create_user(username=username, password="test-pass")
        # New users join Viewer automatically; set the groups explicitly.
        user.groups.set([Group.objects.get(name=group)] if group else [])
        for codename in codenames:
            user.user_permissions.add(Permission.objects.get(codename=codename))
        self.client.force_login(user)
        return user

    def _post(self, url, data):
        return self.client.post(url, data, content_type="application/json")

    def _url(self, request, action=""):
        return f"{self.BASE}{request.pk}/{action + '/' if action else ''}"


class ClientRequestBoardPayloadTests(OrdersApiTestCase):
    def test_board_column_and_days_for_each_stage(self):
        request = self._request()
        expected = {
            "requested": ("waiting_po", "request_date"),
            "waiting_po": ("waiting_po", "po_sent_date"),
            "po_approved": ("to_order", "po_approved_date"),
            "ordered": ("waiting_supplier", "order_date"),
            "received": ("to_accounting", "received_date"),
            "sent_to_accounting": ("waiting_invoice", "accounting_sent_date"),
            "invoiced": ("to_deliver", "invoice_date"),
        }
        for status, (column, field) in expected.items():
            with self.subTest(status=status):
                request.status = status
                setattr(request, field, self.today - timedelta(days=4))
                self.assertEqual(client_request_board_column(status), column)
                self.assertEqual(client_request_days_in_stage(request, today=self.today), 4)
        for status in ("delivered", "cancelled"):
            self.assertIsNone(client_request_board_column(status))

    def test_payload_lists_held_units_for_the_board(self):
        request, reservation = self._received("HU-1")
        self._login("board-support", "IT Support")

        row = self.client.get(self.BASE, {"open": "1"}).json()[0]

        self.assertEqual((row["board_column"], row["days_in_stage"]), ("to_accounting", 0))
        self.assertEqual(
            [(unit["serial_number"], unit["reservation"], unit["reservation_number"]) for unit in row["units"]],
            [("HU-1", reservation.pk, reservation.reservation_number)],
        )
        self.assertEqual(row["units"][0]["product_name"], str(self.product))

        self._login("board-narrow", codenames=("view_clientrequest",))
        self.assertIsNone(self.client.get(self._url(request)).json()["units"])

    def test_quotation_number_is_searchable(self):
        request = self._request(quotation_number="Q-77")
        self._request()
        self._login("board-search", "IT Support")

        listed = self.client.get(self.BASE, {"q": "q-77"}).json()
        self.assertEqual([row["id"] for row in listed], [request.pk])
        self.assertEqual(listed[0]["quotation_number"], "Q-77")
        search = self.client.get("/api/stock/search/", {"q": "Q-77"}).json()
        group = next(group for group in search["groups"] if group["key"] == "client_requests")
        self.assertEqual([item["id"] for item in group["results"]], [request.pk])

    def test_create_and_advance_api_take_the_new_fields(self):
        self._login("board-api", "IT Support")
        created = self._post(
            self.BASE,
            {"client": self.acme.pk, "quotation_number": "Q-5", "line_inputs": [{"product": self.product.pk, "quantity": 1}]},
        )
        self.assertEqual(created.status_code, 201, created.content)
        request = ClientRequest.objects.get(pk=created.json()["id"])
        self.assertEqual(request.quotation_number, "Q-5")
        self._reserve(request, [self._unit("API-1")])

        sent = self._post(self._url(request, "advance"), {"to_stage": "sent_to_accounting", "accounting_sent_date": str(self.today)})
        self.assertEqual(sent.status_code, 200, sent.content)
        invoiced = self._post(
            self._url(request, "advance"),
            {"to_stage": "invoiced", "invoice_number": "INV-5", "invoice_date": str(self.today)},
        )
        self.assertEqual(invoiced.status_code, 200, invoiced.content)
        self.assertEqual(
            (invoiced.json()["status"], invoiced.json()["invoice_number"], invoiced.json()["board_column"]),
            ("invoiced", "INV-5", "to_deliver"),
        )
        edited = self.client.patch(self._url(request), {"invoice_number": "INV-6", "quotation_number": "Q-6"}, content_type="application/json")
        self.assertEqual(edited.status_code, 200, edited.content)
        self.assertEqual((edited.json()["invoice_number"], edited.json()["quotation_number"]), ("INV-6", "Q-6"))


class OrdersPageTests(OrdersApiTestCase):
    def test_orders_page_renders_shell_with_navigation(self):
        self._login("page-support", "IT Support")

        response = self.client.get("/orders/")

        self.assertEqual(response.status_code, 200)
        data = response.context["initial_data"]
        orders = next(item for item in data["navigation"]["primary"] if item["name"] == "Orders")
        self.assertEqual((orders["href"], orders["active"], orders["enabled"]), ("/orders/", True, True))
        self.assertEqual(data["routes"]["orders"], "/orders/")
        operations = next(item for item in data["navigation"]["primary"] if item["name"] == "Operations")
        self.assertFalse(operations["active"])

    def test_viewer_sees_board_without_write_flags(self):
        request, _reservation = self._received("VW-1")
        self._login("page-viewer", "Viewer")

        response = self.client.get("/orders/")
        permissions = response.context["initial_data"]["permissions"]
        self.assertTrue(permissions["canViewClientRequest"])
        for flag in ("canEditClientRequest", "canReserveForClientRequest", "canReceiveFromRequest", "canCreateDelivery", "canCreateClientRequest"):
            self.assertFalse(permissions[flag], flag)
        refused = self._post(self._url(request, "advance"), {"to_stage": "sent_to_accounting", "accounting_sent_date": str(self.today)})
        self.assertEqual(refused.status_code, 403)

    def test_orders_nav_is_disabled_without_the_request_view_permission(self):
        self._login("page-nobody", codenames=())

        data = self.client.get("/").context["initial_data"]
        orders = next(item for item in data["navigation"]["primary"] if item["name"] == "Orders")
        self.assertEqual((orders["href"], orders["enabled"]), (None, False))

    def test_command_center_card_opens_the_board(self):
        self._login("page-cc", "IT Support")

        data = self.client.get("/").context["initial_data"]
        section = next(s for s in data["dashboard"]["sections"] if s["key"] == "client_requests")
        self.assertEqual((section["href"], section["linkLabel"]), ("/orders/", "Open Orders board"))


class OrdersPanelTests(OrdersApiTestCase):
    """The board's panels post to the same endpoints as the normal pages, so
    their payloads must write the same records and movements."""

    ORDER_FILES = ("ordersBoard.js", "OrdersBoardPage.jsx", "orderPanels.jsx", "orderDeliveryPanels.jsx")

    def test_board_panels_use_the_existing_endpoints(self):
        receive = react_declarations("ReceiveOrderPanel")
        self.assertIn("receivingRecords", receive)
        self.assertIn("request_line", receive)
        deliver = react_declarations("DeliverOrderPanel")
        self.assertIn("api.deliveries", deliver)
        self.assertIn("from_reservation", deliver)
        self.assertNotIn("unit_sale_prices", deliver)
        orders = Path(__file__).resolve().parents[4] / "frontend" / "src" / "pages" / "orders"
        for name in self.ORDER_FILES:
            source = (orders / name).read_text(encoding="utf-8").lower()
            # Ask for PO takes a price for its email (orderPanels.jsx only).
            words = ("cost",) if name == "orderPanels.jsx" else ("price", "cost")
            for word in words:
                self.assertNotIn(word, source, f"{name} mentions {word}")
        # That price is never sent to the server.
        ask = react_declarations("AskForPoPanel")
        saved = ask[ask.index("advanceOrder(") : ask.index("Marked as waiting")]
        self.assertNotIn("price", saved.lower())

    def test_board_columns_are_fixed_and_empty_ones_collapse(self):
        # 240px columns that do not stretch; an empty column is only its
        # header, a narrow strip, so six fit on a laptop screen when some are
        # empty. Wider boards scroll sideways.
        page = react_declarations("OrdersBoardPage")
        self.assertIn("w-60 shrink-0", page)
        self.assertIn("<CollapsedRail", page)
        self.assertNotIn("auto-cols-[minmax", page)
        self.assertIn("[writing-mode:vertical-rl]", react_declarations("CollapsedRail"))

    def test_step_panels_list_the_lines_they_apply_to(self):
        for name in ("AskForPoPanel", "RecordPoPanel", "OrderFromSupplierPanel", "SendToAccountingPanel", "RecordInvoicePanel"):
            with self.subTest(panel=name):
                self.assertIn("<OrderLines", react_declarations(name))
        self.assertIn("orderLineParts(record", react_declarations("OrderLines"))

    def test_fields_of_stages_not_reached_stay_hidden(self):
        # After a fall back below Received the accounting and invoice fields
        # are kept for a refill, but neither the edit panel nor the stage
        # track shows them.
        for name in ("ClientRequestEditPanel", "ClientRequestStageTrack"):
            with self.subTest(component=name):
                source = react_declarations(name)
                self.assertIn('readyStageValue(record, "accounting_sent_date")', source)
                self.assertIn('readyStageValue(record, "invoice_number")', source)
                self.assertNotIn("record.accounting_sent_date ?", source)
        self.assertIn("record.received_date", react_declarations("readyStageValue"))

    def test_deliver_reloads_the_board_after_a_partial_save(self):
        # A failed second delivery (or signature) must not leave the panel on
        # stale units: the board reloads, so a retry posts only what is left.
        deliver = react_declarations("DeliverOrderPanel")
        self.assertIn("onChanged()", deliver)
        self.assertIn("signatureFailures", deliver)
        self.assertIn("onChanged={reloadBoard}", react_declarations("OrdersBoardPage"))

    def _ordered(self):
        request = self._order(self._request(lines=[(self.product, 2)]))
        return request, self._line(request)

    def test_panel_receiving_payload_writes_the_same_records(self):
        request, line = self._ordered()
        self._login("panel-receive", "IT Support")

        # The exact shape ReceiveOrderPanel sends: one serial typed, one generated.
        response = self._post(
            "/api/stock/receiving-records/",
            {
                "supplier": self.supplier.pk,
                "received_date": str(self.today),
                "po_number": request.po_number,
                "notes": "",
                "idempotency_key": "rcv-test-1",
                "item_inputs": [
                    {"product": self.product.pk, "quantity": 2, "serial_numbers": ["PNL-1"], "auto_serial_count": 1, "request_line": line.pk}
                ],
            },
        )

        self.assertEqual(response.status_code, 201, response.content)
        receiving = ReceivingRecord.objects.get(pk=response.json()["id"])
        self.assertEqual((receiving.supplier, receiving.po_number), (self.supplier, "PO-1"))
        units = [item.product_unit for item in receiving.items.all()]
        self.assertEqual(len(units), 2)
        self.assertTrue(all(unit.status == "reserved" for unit in units))
        reservation = ReservationRecord.objects.get(items__product_unit=units[0])
        self.assertEqual((reservation.reserved_for_client, reservation.status), (self.acme, ReservationRecord.STATUS_ACTIVE))
        for unit in units:
            self.assertEqual(
                list(StockMovement.objects.filter(product_unit=unit).order_by("pk").values_list("movement_type", flat=True)),
                [StockMovement.TYPE_RECEIVED, StockMovement.TYPE_RESERVED],
            )
        request.refresh_from_db()
        self.assertEqual(request.status, "received")
        row = self.client.get(self._url(request)).json()
        self.assertEqual((row["board_column"], len(row["units"])), ("to_accounting", 2))

    def test_panel_delivery_payload_writes_the_same_records(self):
        request, _line = self._ordered()
        first = self._reserve(request, [self._unit("DLV-1")])
        second = self._reserve(request, [self._unit("DLV-2")])
        request.refresh_from_db()
        self._advance(request, "sent_to_accounting", accounting_sent_date=self.today)
        self._advance(request, "invoiced", invoice_number="INV-8", invoice_date=self.today)
        self._login("panel-deliver", "IT Support")
        row = self.client.get(self._url(request)).json()

        # DeliverOrderPanel: one delivery per reservation held for the order.
        reservations = {}
        for unit in row["units"]:
            reservations.setdefault(unit["reservation"], []).append(unit["id"])
        self.assertEqual(set(reservations), {first.pk, second.pk})
        for reservation_id, unit_ids in reservations.items():
            response = self._post(
                "/api/stock/deliveries/",
                {
                    "client": self.acme.pk,
                    "from_reservation": reservation_id,
                    "unit_ids": unit_ids,
                    "delivery_date": str(self.today),
                    "receiver_name": "Front desk",
                    "invoice_number": row["invoice_number"],
                    "notes": "",
                },
            )
            self.assertEqual(response.status_code, 201, response.content)

        deliveries = DeliveryRecord.objects.filter(from_reservation__in=[first, second])
        self.assertEqual(sorted(deliveries.values_list("invoice_number", flat=True)), ["INV-8", "INV-8"])
        for reservation in (first, second):
            unit = reservation.items.get().product_unit
            unit.refresh_from_db()
            self.assertEqual(unit.status, "sold")
            self.assertEqual(
                StockMovement.objects.filter(product_unit=unit).order_by("pk").last().movement_type,
                StockMovement.TYPE_DELIVERED,
            )
        request.refresh_from_db()
        self.assertEqual(request.status, "delivered")
