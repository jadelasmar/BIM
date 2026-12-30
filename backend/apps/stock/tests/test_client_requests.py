from io import StringIO
from datetime import date, timedelta

from django.contrib import admin
from django.contrib.auth.models import Group, Permission, User
from django.core.management import call_command
from django.core.exceptions import ValidationError
from django.db import connection
from django.test import RequestFactory
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from apps.core.dashboard import build_dashboard

from ..management.commands.seed_demo_data import SEED_CATEGORY_NAMES
from ..selectors import client_request_attention, client_request_attention_count
from ..services import (
    cancel_client_request,
    cancel_delivery_record,
    cancel_receiving_record,
    client_request_progress_label,
    create_client_request,
    create_client_return_record,
    create_receiving_record,
    create_reservation_record,
    client_request_client_reservations,
    use_client_reservation,
    release_reservation_record,
    step_back_client_request,
    update_client_request,
    update_delivery_record_header,
    update_reservation_record_header,
)
from ..models import (
    Brand,
    Category,
    ClientRequest,
    Product,
    ProductModel,
    ProductUnit,
    ReceivingItem,
    ReceivingRecord,
    ReservationItem,
    RecordChange,
    ReservationRecord,
    StockMovement,
)
from .helpers import ClientRequestTestCase


class ClientRequestStageTests(ClientRequestTestCase):
    def test_create_numbers_and_logs_who_created_it(self):
        first = self._request(reference="Email: one scanner")
        second = self._request()

        year = self.today.year
        self.assertEqual(
            [first.request_number, second.request_number],
            [f"REQ-{year}-0001", f"REQ-{year}-0002"],
        )
        self.assertEqual((first.status, first.client, first.reference), ("requested", self.acme, "Email: one scanner"))
        self.assertIn(("Stage", "", "Requested"), self._history(first))
        self.assertIn(("Line (Zebra scanner)", "", "1"), self._history(first))
        self.assertEqual(
            {row.changed_by for row in RecordChange.objects.filter(record_id=first.pk, record_type="client_request")},
            {self.user},
        )
        self.assertFalse(StockMovement.objects.exists())

    def test_number_uses_the_year_of_the_request_date(self):
        request = self._request(request_date=date(2025, 12, 30))

        self.assertEqual(request.request_number, "REQ-2025-0001")

    def test_a_typed_client_is_created_with_the_request(self):
        request = create_client_request(
            client_name_input=" Gamma ", lines=[{"product": self.product, "quantity": 2}]
        )

        self.assertEqual(request.client.name, "Gamma")

    def test_create_refusals_save_nothing(self):
        one = [{"product": self.product, "quantity": 1}]
        for kwargs, message in (
            ({"client": self.acme, "lines": []}, "Add at least one product."),
            ({"client": self.acme, "lines": [{"product": self.product, "quantity": 0}]}, "at least 1"),
            ({"client": self.acme, "lines": one * 2}, "Add each product once"),
            ({"lines": one}, "Choose the client"),
        ):
            with self.subTest(message=message):
                with self.assertRaisesMessage(ValidationError, message):
                    create_client_request(**kwargs)
        self.assertFalse(ClientRequest.objects.exists())

    def test_handled_by_offers_only_finished_active_accounts(self):
        pending = User.objects.create_user(username="pending-new.hire", password="test-pass")
        gone = User.objects.create_user(username="gone", password="test-pass", is_active=False)
        for user in (pending, gone):
            with self.assertRaisesMessage(ValidationError, "finished account setup"):
                self._request(handled_by=user)

        # A request keeps the person it already has.
        request = self._request(handled_by=self.user)
        User.objects.filter(pk=self.user.pk).update(is_active=False)
        update_client_request(request, handled_by=User.objects.get(pk=self.user.pk), notes="still mine")

    def test_stages_move_one_at_a_time(self):
        request = self._request()
        with self.assertRaisesMessage(ValidationError, "not the next stage"):
            self._advance(request, "po_approved", po_approved_date=self.today, po_number="PO-1")

        request = self._advance(request, "waiting_po", po_sent_date=self.today)
        self.assertEqual((request.status, request.po_sent_date), ("waiting_po", self.today))
        # A repeated submit of the same button does not move it twice.
        with self.assertRaisesMessage(ValidationError, "not the next stage"):
            self._advance(request, "waiting_po", po_sent_date=self.today)

        request = self._advance(request, "po_approved", po_approved_date=self.today, po_number=" PO-7 ")
        self.assertEqual((request.status, request.po_number), ("po_approved", "PO-7"))
        request = self._advance(
            request, "ordered", order_date=self.today, supplier=self.supplier, expected_date=self.today
        )
        self.assertEqual((request.status, request.supplier), ("ordered", self.supplier))
        for stage in ("received", "delivered", "cancelled", "requested", "nonsense"):
            with self.subTest(stage=stage):
                with self.assertRaisesMessage(ValidationError, "not the next stage"):
                    self._advance(request, stage)
        self.assertIn(("Stage", "PO approved", "Ordered"), self._history(request))
        self.assertIn(("PO number", "", "PO-7"), self._history(request))
        self.assertFalse(StockMovement.objects.exists())

    def test_each_stage_requires_its_fields_in_date_order(self):
        yesterday = self.today - timedelta(days=1)
        request = self._request()
        for fields, message in (
            ({}, "PO sent date is required."),
            ({"po_sent_date": yesterday}, "PO sent date cannot be before the request date."),
        ):
            with self.assertRaisesMessage(ValidationError, message):
                self._advance(request, "waiting_po", **fields)
        self._advance(request, "waiting_po", po_sent_date=self.today)

        for fields, message in (
            ({"po_number": "PO-1"}, "PO approved date is required."),
            ({"po_approved_date": self.today, "po_number": "  "}, "PO number is required."),
            ({"po_approved_date": yesterday, "po_number": "PO-1"}, "PO approved date cannot be before the PO sent date."),
        ):
            with self.assertRaisesMessage(ValidationError, message):
                self._advance(request, "po_approved", **fields)
        self._advance(request, "po_approved", po_approved_date=self.today, po_number="PO-1")

        full = {"order_date": self.today, "supplier": self.supplier, "expected_date": self.today}
        for fields, message in (
            ({**full, "order_date": None}, "Order date is required."),
            ({**full, "supplier": None}, "Supplier is required."),
            ({**full, "order_date": yesterday}, "Order date cannot be before the PO approved date."),
            ({**full, "expected_date": yesterday}, "Expected date cannot be before the order date."),
        ):
            with self.assertRaisesMessage(ValidationError, message):
                self._advance(request, "ordered", **fields)
        self.assertEqual(self._status(request), "po_approved")

    def test_expected_date_is_optional_and_never_overdue_when_empty(self):
        request = self._request()
        request = self._advance(request, "waiting_po", po_sent_date=self.today)
        request = self._advance(request, "po_approved", po_approved_date=self.today, po_number="PO-1")
        request = self._advance(request, "ordered", order_date=self.today, supplier=self.supplier)

        self.assertEqual((request.status, request.expected_date), ("ordered", None))
        ClientRequest.objects.filter(pk=request.pk).update(order_date=self.today - timedelta(days=30))
        self.assertEqual(client_request_attention(ClientRequest.objects.get(pk=request.pk)), [])
        self.assertEqual(client_request_attention_count("overdue_order"), 0)

    def test_step_back_clears_the_stage_it_leaves(self):
        request = self._order(self._request())

        with self.assertRaisesMessage(ValidationError, "reason"):
            step_back_client_request(request, reason="  ")
        request = step_back_client_request(request, reason="Wrong supplier", changed_by=self.user)

        self.assertEqual(request.status, "po_approved")
        self.assertEqual((request.supplier, request.order_date, request.expected_date), (None, None, None))
        self.assertEqual(request.po_number, "PO-1")
        self.assertIn(("Step back reason", "", "Wrong supplier"), self._history(request))
        self.assertIn(("Stage", "Ordered", "PO approved"), self._history(request))
        request = step_back_client_request(request, reason="Again")
        self.assertEqual((request.status, request.po_number, request.po_approved_date), ("waiting_po", "", None))
        request = step_back_client_request(request, reason="Again")
        self.assertEqual((request.status, request.po_sent_date), ("requested", None))
        with self.assertRaisesMessage(ValidationError, "cannot be stepped back"):
            step_back_client_request(request, reason="Further")

    def test_received_and_cancelled_cannot_be_stepped_back(self):
        received = self._request()
        self._reserve(received, [self._unit("SB-1")])
        cancelled = self._request()
        cancel_client_request(cancelled, cancel_reason="Client changed their mind")

        for request in (received, cancelled):
            with self.assertRaisesMessage(ValidationError, "cannot be stepped back"):
                step_back_client_request(request, reason="No")


class ClientRequestStockTests(ClientRequestTestCase):
    def test_reserving_from_stock_links_the_units_and_fills_the_request(self):
        units = [self._unit("RS-1"), self._unit("RS-2")]
        request = self._request(lines=[(self.product, 2)])

        first = self._reserve(request, units[:1])

        self.assertEqual(self._status(request), "requested")
        self.assertEqual(self._progress(self._line(request))["filled"], 1)
        self.assertEqual(first.reserved_for_client, self.acme)
        self.assertEqual(first.reason, f"Client request {request.request_number}")

        second = self._reserve(request, units[1:])

        self.assertEqual(self._status(request), "received")
        self.assertEqual((request.received_date, request.filled_from_stock), (self.today, True))
        for unit in units:
            unit.refresh_from_db()
            self.assertEqual(unit.status, ProductUnit.STATUS_RESERVED)
            self.assertEqual(self._movements(unit), ["reserved"])
        self.assertEqual(
            set(ReservationItem.objects.values_list("reservation", "request_line")),
            {(first.pk, self._line(request).pk), (second.pk, self._line(request).pk)},
        )
        self.assertIn(("Stage", "Requested", "Received"), self._history(request))
        self.assertIn(("Filled from stock", "No", "Yes"), self._history(request))
        self.assertIn(
            ("Reserved from stock", "", f"{first.reservation_number}: 1 x Zebra scanner"),
            self._history(request),
        )

    def test_reserving_is_refused_for_the_wrong_product_or_too_many(self):
        scanner = self._unit("RS-1")
        extra = self._unit("RS-2")
        pos = ProductUnit.objects.create(product=self.pos, serial_number="POS-1")
        request = self._request()

        for units, message in (
            ([pos], "is not Zebra scanner"),
            ([scanner, extra], "needs only 1 more"),
            ([], "Choose at least one stock unit."),
        ):
            with self.subTest(message=message):
                with self.assertRaisesMessage(ValidationError, message):
                    self._reserve(request, units)
        other = self._request(client=self.beta)
        with self.assertRaisesMessage(ValidationError, "does not belong"):
            self._reserve(request, [scanner], line=self._line(other))
        self.assertFalse(ReservationRecord.objects.exists())
        self.assertFalse(StockMovement.objects.exists())

    def test_a_unit_taken_by_someone_else_is_refused(self):
        unit = self._unit("RS-1")
        create_reservation_record(
            unit_ids=[unit.pk], reserved_for_type="client", reserved_for_client=self.beta
        )
        request = self._request()

        with self.assertRaisesMessage(ValidationError, "Only active available stock units"):
            self._reserve(request, [unit])
        self.assertEqual(self._status(request), "requested")

    def test_a_request_takes_over_a_whole_reservation_made_for_the_client(self):
        unit, other = self._unit("HAND-1"), self._unit("HAND-2")
        hand = create_reservation_record(
            unit_ids=[unit.pk], reserved_for_type="client", reserved_for_client=self.acme
        )
        big = create_reservation_record(
            unit_ids=[other.pk, ProductUnit.objects.create(product=self.pos, serial_number="POS-9").pk],
            reserved_for_type="client",
            reserved_for_client=self.acme,
        )
        create_reservation_record(
            unit_ids=[self._unit("HAND-3").pk], reserved_for_type="client", reserved_for_client=self.beta
        )
        request = self._request()
        self.assertEqual(
            [(r.pk, usable) for r, usable in client_request_client_reservations(request)],
            [(hand.pk, True), (big.pk, False)],
        )

        with self.assertRaisesMessage(ValidationError, "holds other units"):
            use_client_reservation(request, reservation=big, used_by=self.user)

        use_client_reservation(request, reservation=hand, used_by=self.user)
        request.refresh_from_db()
        self.assertEqual((request.status, self._progress(self._line(request))["filled"]), ("received", 1))
        self.assertEqual(client_request_client_reservations(request), [])
        with self.assertRaises(ValidationError):
            use_client_reservation(self._request(), reservation=hand, used_by=self.user)

    def test_the_supplier_can_be_named_when_the_po_is_asked_for(self):
        request = self._request()
        self._advance(
            request,
            "waiting_po",
            po_sent_date=self.today,
            line_suppliers=[{"line": self._line(request), "supplier": self.supplier}],
        )
        self.assertEqual(self._line(request).supplier, self.supplier)

    def test_releasing_the_reservation_returns_the_request_to_its_manual_stage(self):
        request = self._request()
        self._advance(request, "waiting_po", po_sent_date=self.today)
        reservation = self._reserve(request, [self._unit("RS-1")])
        self.assertEqual(self._status(request), "received")

        release_reservation_record(reservation, release_reason="Not needed", released_by=self.user)

        self.assertEqual(self._status(request), "waiting_po")
        self.assertEqual((request.received_date, request.filled_from_stock), (None, False))
        self.assertIn(("Stage", "Received", "Waiting for PO"), self._history(request))

    def test_one_receiving_fills_two_requests(self):
        first = self._order(self._request())
        second = self._order(self._request(client=self.beta, lines=[(self.pos, 2)]))
        received = timezone.localdate()

        receiving = self._receive(
            (self._line(first), ["ONE-1"]),
            (self._line(second, self.pos), ["TWO-1", "TWO-2"]),
            received_date=received,
        )

        reservations = {r.reserved_for_client: r for r in ReservationRecord.objects.all()}
        self.assertEqual(set(reservations), {self.acme, self.beta})
        self.assertEqual(reservations[self.acme].total_units, 1)
        self.assertEqual(reservations[self.beta].total_units, 2)
        self.assertEqual(
            [(request.pk, reservation.pk) for request, reservation in receiving.request_reservations],
            [(first.pk, reservations[self.acme].pk), (second.pk, reservations[self.beta].pk)],
        )
        for serial in ("ONE-1", "TWO-1", "TWO-2"):
            unit = self._unit_by_serial(serial)
            self.assertEqual(unit.status, ProductUnit.STATUS_RESERVED)
            self.assertEqual(self._movements(unit), ["received", "reserved"])
        self.assertEqual(StockMovement.objects.count(), 6)
        for request in (first, second):
            self.assertEqual(self._status(request), "received")
            self.assertEqual((request.received_date, request.filled_from_stock), (received, False))
        self.assertEqual(ReceivingItem.objects.filter(request_line__isnull=False).count(), 3)

    def test_partial_receipt_shows_per_line_progress(self):
        request = self._order(self._request(lines=[(self.product, 2)]))

        self._receive((self._line(request), ["PART-1"]))

        progress = self._progress(self._line(request))
        self.assertEqual(self._status(request), "ordered")
        self.assertEqual((progress["filled"], progress["received"]), (1, 1))
        self.assertEqual(client_request_progress_label(2, progress), "1 of 2 received")

        self._receive((self._line(request), ["PART-2"]))

        self.assertEqual(self._status(request), "received")

    def test_progress_labels(self):
        def label(quantity, received=0, from_stock=0, delivered=0):
            return client_request_progress_label(
                quantity,
                {
                    "filled": received + from_stock,
                    "received": received,
                    "from_stock": from_stock,
                    "delivered": delivered,
                },
            )

        self.assertEqual(label(2), "0 of 2 received")
        self.assertEqual(label(2, from_stock=2), "2 of 2 reserved from stock")
        self.assertEqual(label(3, received=1, from_stock=1), "2 of 3 received or reserved")
        self.assertEqual(label(2, received=2, delivered=1), "2 of 2 received, 1 delivered")
        self.assertEqual(label(2, received=2, delivered=2), "2 of 2 delivered")

    def test_stock_and_receiving_together_fill_a_request(self):
        request = self._order(self._request(lines=[(self.product, 2)]))
        self._reserve(request, [self._unit("MIX-S")])

        self._receive((self._line(request), ["MIX-R"]))

        self.assertEqual(self._status(request), "received")
        self.assertFalse(request.filled_from_stock)

    def test_a_receiving_can_mix_request_lines_and_ordinary_destinations(self):
        request = self._order(self._request())

        receiving = create_receiving_record(
            items=[
                {"product": self.product, "quantity": 1, "serial_numbers": ["REQ-U"], "request_line": self._line(request)},
                {"product": self.product, "quantity": 1, "serial_numbers": ["EMP-U"]},
                {"product": self.product, "quantity": 1, "serial_numbers": ["FREE-U"], "reserve": False},
            ],
            assign_to=self.employee,
        )

        self.assertEqual(self._movements(self._unit_by_serial("REQ-U")), ["received", "reserved"])
        self.assertEqual(self._movements(self._unit_by_serial("EMP-U")), ["received", "issued"])
        self.assertEqual(self._movements(self._unit_by_serial("FREE-U")), ["received"])
        self.assertEqual(receiving.created_assignment.total_units, 1)

    def test_receiving_refusals_save_nothing(self):
        ordered = self._order(self._request())
        line = self._line(ordered)
        early = self._request()
        item = {"product": self.product, "quantity": 1, "serial_numbers": ["NO-1"], "request_line": line}

        for items, message in (
            ([{**item, "request_line": self._line(early)}], "is not waiting for stock"),
            ([{**item, "product": self.pos}], "is for Zebra scanner"),
            ([{**item, "quantity": 2, "serial_numbers": ["NO-1", "NO-2"]}], "needs only 1 more"),
            ([item, {**item, "serial_numbers": ["NO-2"]}], "needs only 1 more"),
            ([{"product": self.product, "quantity": 1, "request_line": line}], "needs serial numbers"),
        ):
            with self.subTest(message=message):
                with self.assertRaisesMessage(ValidationError, message):
                    create_receiving_record(items=items)
        self.assertFalse(ReceivingRecord.objects.exists())
        self.assertFalse(ProductUnit.objects.exists())
        self.assertFalse(StockMovement.objects.exists())
        self.assertEqual(self._status(ordered), "ordered")

    def test_cancelling_a_released_receiving_leaves_the_request_ordered(self):
        request = self._order(self._request())
        receiving = self._receive((self._line(request), ["CAN-1"]))
        release_reservation_record(ReservationRecord.objects.get(), release_reason="Wrong item")

        cancel_receiving_record(receiving, cancel_reason="Wrong item")

        self.assertEqual(self._status(request), "ordered")
        self.assertEqual(self._progress(self._line(request))["filled"], 0)
        self.assertEqual(
            self._movements(self._unit_by_serial("CAN-1")),
            ["received", "reserved", "reservation_released", "receiving_cancelled"],
        )

    def test_delivered_only_when_every_unit_is_delivered(self):
        stocked = self._unit("DEL-S")
        request = self._order(self._request(lines=[(self.product, 1), (self.pos, 1)]))
        from_stock = self._reserve(request, [stocked])
        self._receive((self._line(request, self.pos), ["DEL-R"]))
        from_receiving = ReservationRecord.objects.exclude(pk=from_stock.pk).get()

        self._deliver(from_stock)

        self.assertEqual(self._status(request), "received")
        self.assertIsNone(request.delivered_date)

        delivery = self._deliver(from_receiving)

        self.assertEqual(self._status(request), "delivered")
        self.assertEqual(request.delivered_date, delivery.delivery_date)
        self.assertEqual(self._movements(stocked), ["reserved", "delivered"])
        self.assertEqual(self._movements(self._unit_by_serial("DEL-R")), ["received", "reserved", "delivered"])
        self.assertIn(("Stage", "Received", "Delivered"), self._history(request))

        cancel_delivery_record(delivery, cancel_reason="Wrong day")

        self.assertEqual(self._status(request), "ordered")
        self.assertEqual((request.delivered_date, request.received_date), (None, None))
        self.assertEqual(
            self._movements(self._unit_by_serial("DEL-R")),
            ["received", "reserved", "delivered", "delivery_cancelled"],
        )

    def test_a_later_client_return_does_not_undo_delivered(self):
        unit = self._unit("RET-1")
        request = self._request()
        self._deliver(self._reserve(request, [unit]))

        create_client_return_record(
            unit_ids=[unit.pk], resolution="available", received_from="Rami", reason="Wrong model"
        )

        self.assertEqual(self._status(request), "delivered")
        self.assertEqual(self._progress(self._line(request))["delivered"], 1)

    def test_a_repeated_receipt_submit_fills_the_request_once(self):
        request = self._order(self._request())
        line = self._line(request)

        first = self._receive((line, ["TWICE-1"]), idempotency_key="twice")
        second = self._receive((line, ["TWICE-1"]), idempotency_key="twice")

        self.assertEqual(first.pk, second.pk)
        self.assertEqual(ReservationRecord.objects.count(), 1)
        self.assertEqual(self._movements(self._unit_by_serial("TWICE-1")), ["received", "reserved"])

    def test_clearing_demo_data_removes_requests_made_against_it(self):
        category = Category.objects.create(name=SEED_CATEGORY_NAMES[0])
        model = ProductModel.objects.create(
            brand=Brand.objects.create(brandname="Own brand"), modelname="Demo"
        )
        demo = Product.objects.create(descript="Demo product", category=category, model=model)
        unit = ProductUnit.objects.create(product=demo, serial_number="DEMO-1")
        against_demo = self._request(lines=[(demo, 1)])
        self._reserve(against_demo, [unit], line=self._line(against_demo, demo))
        unrelated = self._request(client=self.beta)

        call_command("seed_demo_data", "--clear", stdout=StringIO())

        self.assertEqual(list(ClientRequest.objects.all()), [unrelated])

    def test_editing_the_delivery_date_moves_the_delivered_date(self):
        request = self._request()
        delivery = self._deliver(self._reserve(request, [self._unit("DATE-1")]))

        update_delivery_record_header(delivery, delivery_date=self.today - timedelta(days=2))

        request.refresh_from_db()
        self.assertEqual(request.delivered_date, self.today - timedelta(days=2))

    def test_correcting_the_delivery_client_resyncs_the_request(self):
        request = self._request()
        delivery = self._deliver(self._reserve(request, [self._unit("CLI-1")]))
        self.assertEqual(self._status(request), "delivered")

        update_delivery_record_header(delivery, client=self.beta)
        self.assertEqual(self._status(request), "requested")

        update_delivery_record_header(delivery, client=self.acme)
        self.assertEqual(self._status(request), "delivered")

    def test_a_delivery_to_another_client_does_not_count(self):
        request = self._request()
        reservation = self._reserve(request, [self._unit("OTH-1")])

        self._deliver(reservation, client=self.beta)

        self.assertEqual(self._status(request), "requested")

    def test_a_linked_reservation_cannot_change_its_client_or_party(self):
        request = self._request()
        reservation = self._reserve(request, [self._unit("MOV-1")])

        for fields in (
            {"reserved_for_type": "client", "reserved_for_client": self.beta},
            {"reserved_for_type": "supplier", "reserved_for_supplier": self.supplier},
        ):
            with self.assertRaisesMessage(ValidationError, request.request_number):
                update_reservation_record_header(reservation, **fields)
        reservation.refresh_from_db()
        self.assertEqual(reservation.reserved_for_client_id, request.client_id)

        # Resending the same client, or editing other fields, is fine.
        update_reservation_record_header(
            reservation, reserved_for_type="client", reserved_for_client=request.client, notes="ok"
        )
        self.assertEqual(self._status(request), "received")

    def test_cancel_releases_the_requests_reservations(self):
        unit = self._unit("CXL-1")
        request = self._order(self._request(lines=[(self.product, 2)]))
        self._reserve(request, [unit])
        self._receive((self._line(request), ["CXL-2"]))

        with self.assertRaisesMessage(ValidationError, "reason"):
            cancel_client_request(request, cancel_reason=" ")
        request = cancel_client_request(request, cancel_reason="Client cancelled", cancelled_by=self.user)

        self.assertEqual((request.status, request.cancel_reason, request.cancelled_by), ("cancelled", "Client cancelled", self.user))
        self.assertEqual(self._movements(unit), ["reserved", "reservation_released"])
        self.assertEqual(
            self._movements(self._unit_by_serial("CXL-2")),
            ["received", "reserved", "reservation_released"],
        )
        self.assertEqual(
            set(ReservationRecord.objects.values_list("status", flat=True)), {"released"}
        )
        self.assertEqual(
            set(ProductUnit.objects.values_list("status", flat=True)), {"available"}
        )
        self.assertIn(("Cancel reason", "", "Client cancelled"), self._history(request))
        with self.assertRaisesMessage(ValidationError, "already cancelled"):
            cancel_client_request(request, cancel_reason="Twice")

    def test_a_refused_release_cancels_nothing(self):
        units = [self._unit("REF-1"), self._unit("REF-2")]
        request = self._request(lines=[(self.product, 2)])
        self._reserve(request, units[:1])
        self._reserve(request, units[1:])
        ProductUnit.objects.filter(pk=units[0].pk).update(isactive=False)
        movements = StockMovement.objects.count()

        with self.assertRaisesMessage(ValidationError, "no longer untouched reserved units"):
            cancel_client_request(request, cancel_reason="No")

        self.assertEqual(self._status(request), "received")
        self.assertEqual(StockMovement.objects.count(), movements)
        self.assertEqual(set(ReservationRecord.objects.values_list("status", flat=True)), {"active"})

    def test_a_delivered_request_cannot_be_cancelled(self):
        request = self._request()
        self._deliver(self._reserve(request, [self._unit("DONE-1")]))

        with self.assertRaisesMessage(ValidationError, "delivered request cannot be cancelled"):
            cancel_client_request(request, cancel_reason="No")

    def test_edits_are_logged_and_follow_the_stock_records(self):
        request = self._request()
        self._reserve(request, [self._unit("ED-1")])
        self.assertEqual(self._status(request), "received")

        update_client_request(
            request,
            reference="Re: quote",
            handled_by=self.user,
            lines=[{"product": self.product, "quantity": 1}, {"product": self.pos, "quantity": 2}],
            changed_by=self.user,
        )

        self.assertEqual(self._status(request), "requested")
        self.assertIn(("Reference", "", "Re: quote"), self._history(request))
        self.assertIn(("Handled by", "", "stock-staff"), self._history(request))
        self.assertIn(("Line (Sunmi POS)", "", "2"), self._history(request))

        update_client_request(request, lines=[{"product": self.product, "quantity": 1}])

        self.assertEqual(self._status(request), "received")
        self.assertIn(("Line (Sunmi POS)", "2", ""), self._history(request))
        self.assertEqual(request.lines.filter(isactive=False).count(), 1)

    def test_edit_refusals(self):
        request = self._request(lines=[(self.product, 2)])
        self._reserve(request, [self._unit("EDR-1"), self._unit("EDR-2")])

        for kwargs, message in (
            ({"client": self.beta}, "Release this request's reservations"),
            ({"lines": [{"product": self.product, "quantity": 1}]}, "already has 2"),
            ({"lines": [{"product": self.pos, "quantity": 1}]}, "cannot be removed"),
            ({"po_number": "PO-9"}, "not reached"),
        ):
            with self.subTest(message=message):
                with self.assertRaisesMessage(ValidationError, message):
                    update_client_request(request, **kwargs)
        delivered = self._request()
        self._deliver(self._reserve(delivered, [self._unit("EDR-3")]))
        with self.assertRaisesMessage(ValidationError, "delivered request"):
            update_client_request(delivered, lines=[{"product": self.product, "quantity": 3}])
        update_client_request(delivered, notes="Signed copy filed")
        cancelled = self._request()
        cancel_client_request(cancelled, cancel_reason="x")
        with self.assertRaisesMessage(ValidationError, "Cancelled"):
            update_client_request(cancelled, notes="y")

    def test_reached_stage_fields_can_be_corrected_but_not_cleared(self):
        request = self._order(self._request())

        update_client_request(request, po_number="PO-2", expected_date=self.today + timedelta(days=5))

        request.refresh_from_db()
        self.assertEqual((request.po_number, request.status), ("PO-2", "ordered"))
        with self.assertRaisesMessage(ValidationError, "PO number is required."):
            update_client_request(request, po_number="")
        with self.assertRaisesMessage(ValidationError, "Expected date cannot be before the order date."):
            update_client_request(request, expected_date=self.today - timedelta(days=1))


class ClientRequestApiTests(ClientRequestTestCase):
    BASE = "/api/stock/client-requests/"

    def _member(self, username, group):
        user = User.objects.create_user(username=username, password="test-pass")
        user.groups.set([Group.objects.get(name=group)])
        self.client.force_login(user)
        return user

    def _post(self, url, data):
        return self.client.post(url, data, content_type="application/json")

    def _patch(self, url, data):
        return self.client.patch(url, data, content_type="application/json")

    def _url(self, request, action=""):
        return f"{self.BASE}{request.pk}/{action + '/' if action else ''}"

    def _payload(self, **extra):
        return {"client": self.acme.pk, "line_inputs": [{"product": self.product.pk, "quantity": 1}], **extra}

    def test_viewer_reads_but_cannot_write(self):
        request = self._request()
        self._member("rq-viewer", "Viewer")

        self.assertEqual(self.client.get(self.BASE).status_code, 200)
        self.assertEqual(self.client.get(self._url(request)).status_code, 200)
        history = self.client.get("/api/stock/record-history/", {"type": "client_request", "id": request.pk})
        self.assertEqual(history.status_code, 200)
        for response in (
            self._post(self.BASE, self._payload()),
            self._patch(self._url(request), {"notes": "x"}),
            self._post(self._url(request, "advance"), {"to_stage": "waiting_po", "po_sent_date": str(self.today)}),
            self._post(self._url(request, "step-back"), {"reason": "x"}),
            self._post(self._url(request, "cancel"), {"cancel_reason": "x"}),
            self._post(self._url(request, "reserve"), {"lines": []}),
        ):
            self.assertEqual(response.status_code, 403)
        self.assertEqual(ClientRequest.objects.count(), 1)

    def test_it_support_works_a_request_and_only_an_administrator_steps_back(self):
        support = self._member("rq-support", "IT Support")

        created = self._post(self.BASE, self._payload(reference="Email: POS", handled_by=support.pk))
        self.assertEqual(created.status_code, 201, created.content)
        request = ClientRequest.objects.get()
        self.assertEqual((request.created_by, request.handled_by), (support, support))
        edited = self._patch(self._url(request), {"notes": "Urgent", "handled_by": None})
        self.assertEqual(edited.status_code, 200, edited.content)
        self.assertEqual((edited.json()["notes"], edited.json()["handled_by"]), ("Urgent", None))
        self.assertEqual(edited.json()["reference"], "Email: POS")
        moved = self._post(self._url(request, "advance"), {"to_stage": "waiting_po", "po_sent_date": str(self.today)})
        self.assertEqual(moved.status_code, 200, moved.content)
        self.assertEqual(moved.json()["status"], "waiting_po")
        repeated = self._post(self._url(request, "advance"), {"to_stage": "waiting_po", "po_sent_date": str(self.today)})
        self.assertEqual(repeated.status_code, 400)
        self.assertEqual(self._post(self._url(request, "step-back"), {"reason": "x"}).status_code, 403)

        self._member("rq-admin", "Administrator")
        self.assertEqual(self._post(self._url(request, "step-back"), {"reason": ""}).status_code, 400)
        stepped = self._post(self._url(request, "step-back"), {"reason": "Not sent yet"})
        self.assertEqual(stepped.status_code, 200, stepped.content)
        self.assertEqual(stepped.json()["status"], "requested")

        self.client.force_login(support)
        cancelled = self._post(self._url(request, "cancel"), {"cancel_reason": "Dropped"})
        self.assertEqual(cancelled.status_code, 200, cancelled.content)
        self.assertEqual(cancelled.json()["status"], "cancelled")

    def test_nobody_deletes_and_only_administrators_may_step_back(self):
        for group in ("Administrator", "IT Support", "Viewer"):
            codenames = set(Group.objects.get(name=group).permissions.values_list("codename", flat=True))
            with self.subTest(group=group):
                self.assertIn("view_clientrequest", codenames)
                self.assertFalse(codenames & {"delete_clientrequest", "delete_clientrequestline"})
                self.assertEqual("add_clientrequest" in codenames, group != "Viewer")
                self.assertEqual("change_clientrequest" in codenames, group != "Viewer")
                self.assertEqual("step_back_clientrequest" in codenames, group == "Administrator")
        request = self._request()
        superuser = User.objects.create_superuser("rq-root", "root@example.com", "test-pass")
        self.client.force_login(superuser)
        self.assertEqual(self.client.delete(self._url(request)).status_code, 405)
        admin_request = RequestFactory().get("/")
        admin_request.user = superuser
        model_admin = admin.site._registry[ClientRequest]
        self.assertFalse(model_admin.has_delete_permission(admin_request))
        self.assertFalse(model_admin.has_change_permission(admin_request))

    def test_reserving_needs_request_reservation_and_unit_permissions(self):
        unit = self._unit("API-1")
        request = self._request()
        payload = {"lines": [{"line": self._line(request).pk, "unit_ids": [unit.pk]}]}
        needed = ("change_clientrequest", "add_reservationrecord", "change_productunit")
        for missing in needed:
            with self.subTest(missing=missing):
                self._login(*[code for code in needed if code != missing])
                self.assertEqual(self._post(self._url(request, "reserve"), payload).status_code, 403)
        self.assertFalse(ReservationRecord.objects.exists())

        self._login(*needed, "view_reservationrecord")
        response = self._post(self._url(request, "reserve"), payload)

        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["status"], "received")
        self.assertEqual(len(response.json()["reservations"]), 1)
        self.assertEqual(self._movements(unit), ["reserved"])

    def test_cancelling_needs_release_permissions_only_when_it_releases(self):
        empty = self._request()
        held = self._request()
        self._reserve(held, [self._unit("API-2")])
        self._login("change_clientrequest")
        self.assertEqual(self._post(self._url(empty, "cancel"), {"cancel_reason": "x"}).status_code, 200)
        needed = ("change_clientrequest", "change_reservationrecord", "change_productunit")
        for missing in needed:
            with self.subTest(missing=missing):
                self._login(*[code for code in needed if code != missing])
                response = self._post(self._url(held, "cancel"), {"cancel_reason": "x"})
                self.assertEqual(response.status_code, 403)
        self.assertEqual(self._status(held), "received")

        self._login(*needed)
        self.assertEqual(self._post(self._url(held, "cancel"), {"cancel_reason": "x"}).status_code, 200)
        self.assertEqual(self._status(held), "cancelled")

    def test_receiving_from_requests_needs_its_permissions_and_fills_them(self):
        first = self._order(self._request())
        second = self._order(self._request(client=self.beta, lines=[(self.pos, 1)]))
        payload = {
            "supplier": self.supplier.pk,
            "po_number": "PO-1",
            "item_inputs": [
                {"product": self.product.pk, "quantity": 1, "auto_serial_count": 1, "request_line": self._line(first).pk},
                {"product": self.pos.pk, "quantity": 1, "serial_numbers": ["API-POS"], "request_line": self._line(second, self.pos).pk},
            ],
        }
        base = ("add_receivingrecord", "add_productunit")
        needed = ("change_clientrequest", "add_reservationrecord", "change_productunit")
        for missing in needed:
            with self.subTest(missing=missing):
                self._login(*base, *[code for code in needed if code != missing])
                self.assertEqual(self._post("/api/stock/receiving-records/", payload).status_code, 403)
        self.assertFalse(ReceivingRecord.objects.exists())

        self._login(*base, *needed)
        response = self._post("/api/stock/receiving-records/", payload)

        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(
            [row["request_number"] for row in response.json()["request_reservations"]],
            [first.request_number, second.request_number],
        )
        self.assertEqual((self._status(first), self._status(second)), ("received", "received"))
        generic = ProductUnit.objects.get(product=self.product)
        self.assertTrue(generic.serial_is_generated)
        self.assertEqual(self._movements(generic), ["received", "reserved"])

    def test_payload_has_progress_availability_and_linked_records(self):
        stocked = self._unit("PAY-1")
        self._unit("PAY-2")
        request = self._order(self._request(lines=[(self.product, 1), (self.pos, 2)], handled_by=self.user))
        reservation = self._reserve(request, [stocked])
        receiving = self._receive((self._line(request, self.pos), ["PAY-R"]))
        delivery = self._deliver(reservation)
        self._member("rq-reader", "Viewer")

        body = self.client.get(self._url(request)).json()

        self.assertEqual((body["status"], body["status_label"], body["client_name"]), ("ordered", "Ordered", "Acme"))
        self.assertEqual((body["supplier_name"], body["po_number"]), ("Parts Co", "PO-1"))
        self.assertNotIn("handled_by_name", body)
        self.assertNotIn("handled_by_me", body)
        lines = {line["product_name"]: line for line in body["lines"]}
        self.assertEqual(
            [lines["Zebra scanner"][key] for key in ("quantity", "available_units", "delivered_count", "outstanding", "progress")],
            [1, 1, 1, 0, "1 of 1 delivered"],
        )
        self.assertEqual(
            [lines["Sunmi POS"][key] for key in ("quantity", "available_units", "received_count", "outstanding", "progress")],
            [2, 0, 1, 1, "1 of 2 received"],
        )
        self.assertEqual(body["total_quantity"], 3)
        self.assertEqual(len(body["reservations"]), 2)
        self.assertEqual(
            [(row["receiving_number"], row["units"]) for row in body["receivings"]],
            [(receiving.receiving_number, 1)],
        )
        self.assertEqual(
            [(row["delivery_number"], row["units"], row["status"]) for row in body["deliveries"]],
            [(delivery.delivery_number, 1, "completed")],
        )

        self._login("view_clientrequest")
        limited = self.client.get(self._url(request)).json()
        self.assertEqual((limited["reservations"], limited["receivings"], limited["deliveries"]), (None, None, None))

    def test_linked_records_point_back_to_their_request(self):
        request = self._order(self._request(lines=[(self.product, 2)]))
        reservation = self._reserve(request, [self._unit("BACK-1")])
        receiving = self._receive((self._line(request), ["BACK-2"]))
        delivery = self._deliver(reservation)
        plain = self._deliver(self._reserve(self._request(), [self._unit("BACK-3")]), client=self.beta)
        ClientRequest.objects.filter(pk=request.pk).update(quotation_number="26-7629")
        expected = [{"id": request.pk, "request_number": request.request_number, "number": "26-7629"}]
        self._member("rq-back", "Viewer")

        for url, record in (
            ("reservations", reservation),
            ("receiving-records", receiving),
            ("deliveries", delivery),
        ):
            self.assertEqual(self.client.get(f"/api/stock/{url}/{record.pk}/").json()["client_requests"], expected, url)
        # A delivery to another client than the request's does not count, and lists carry none.
        self.assertEqual(self.client.get(f"/api/stock/deliveries/{plain.pk}/").json()["client_requests"], [])
        self.assertIsNone(self.client.get("/api/stock/deliveries/").json()[0]["client_requests"])

        self._login("view_reservationrecord", "view_deliveryrecord")
        self.assertIsNone(self.client.get(f"/api/stock/reservations/{reservation.pk}/").json()["client_requests"])

    def test_list_filters_and_query_count(self):
        first = self._request(reference="Email about scanners")
        self._order(self._request(client=self.beta))
        delivered = self._request()
        self._deliver(self._reserve(delivered, [self._unit("LST-1")]))
        self._member("rq-list", "IT Support")

        def numbers(**params):
            return {row["request_number"] for row in self.client.get(self.BASE, params).json()}

        self.assertEqual(len(numbers()), 3)
        self.assertEqual(numbers(client=self.acme.pk), {first.request_number, delivered.request_number})
        self.assertEqual(numbers(client=self.acme.pk, open=1), {first.request_number})
        self.assertEqual(numbers(q="about scanners"), {first.request_number})
        self.assertEqual(numbers(client="abc"), set())
        self.assertEqual(len(numbers(receivable=1)), 1)
        with CaptureQueriesContext(connection) as three:
            self.client.get(self.BASE)
        self._request()
        self._request()
        with CaptureQueriesContext(connection) as five:
            self.client.get(self.BASE)
        self.assertEqual(len(five), len(three))

    def test_global_search_finds_requests(self):
        request = self._order(self._request(reference="Re: kitchen terminal"))
        self._member("rq-search", "Viewer")

        for query in (request.request_number, "Acme", "kitchen term", "PO-1", "Parts Co"):
            with self.subTest(query=query):
                groups = self.client.get("/api/stock/search/", {"q": query}).json()["groups"]
                group = next(group for group in groups if group["key"] == "client_requests")
                self.assertEqual(group["label"], "Client Requests")
                result = group["results"][0]
                self.assertEqual(result["title"], request.request_number)
                self.assertEqual(result["subtitle"], "Acme - Ordered")
                self.assertEqual(result["href"], f"/operations/client-requests/{request.pk}/")
        self._login("view_client")
        keys = [g["key"] for g in self.client.get("/api/stock/search/", {"q": "Acme"}).json()["groups"]]
        self.assertNotIn("client_requests", keys)

    def test_pages_and_initial_data(self):
        request = self._request()
        self._member("rq-pages", "IT Support")
        for url in ("/operations/client-requests/", "/operations/client-requests/new/", f"/operations/client-requests/{request.pk}/"):
            with self.subTest(url=url):
                self.assertEqual(self.client.get(url).status_code, 200)
        permissions = self.client.get("/").context["initial_data"]["permissions"]
        self.assertTrue(permissions["canCreateClientRequest"])
        self.assertTrue(permissions["canReceiveFromRequest"])
        self.assertFalse(permissions["canStepBackClientRequest"])

        self._member("rq-pages-viewer", "Viewer")
        self.assertEqual(self.client.get("/operations/client-requests/new/").status_code, 403)
        self.assertEqual(self.client.get("/operations/client-requests/").status_code, 200)


class ClientRequestDashboardTests(ClientRequestTestCase):
    def _aged(self, request, **fields):
        ClientRequest.objects.filter(pk=request.pk).update(**fields)
        return request

    def _viewer(self):
        user = User.objects.create_user(username="rq-dash", password="test-pass")
        user.groups.clear()
        user.user_permissions.add(Permission.objects.get(codename="view_clientrequest"))
        return User.objects.get(pk=user.pk)

    def test_counts_by_stage_and_attention_at_the_thresholds(self):
        ago = lambda days: self.today - timedelta(days=days)
        self._request()
        # Waiting for PO: exactly 3 days is not yet late, 4 days is.
        for days in (3, 4):
            self._aged(self._request(), status="waiting_po", po_sent_date=ago(days))
        # Ordered: due today is not late, yesterday is.
        for days in (0, 1, 2):
            self._aged(self._request(), status="ordered", expected_date=ago(days))
        # Received: exactly 7 days is not yet late, 8 days is.
        for days in (7, 8):
            self._aged(self._request(), status="received", received_date=ago(days))
        self._aged(self._request(), status="delivered", received_date=ago(30), expected_date=ago(30))
        self._aged(self._request(), status="cancelled", po_sent_date=ago(30))

        dashboard = build_dashboard(self._viewer())

        section = next(s for s in dashboard["sections"] if s["key"] == "client_requests")
        self.assertEqual(
            [(stat["key"], stat["value"]) for stat in section["stats"]],
            [
                ("requests_requested", 1),
                ("requests_waiting_po", 2),
                ("requests_po_approved", 0),
                ("requests_ordered", 3),
                ("requests_received", 2),
                ("requests_sent_to_accounting", 0),
                ("requests_invoiced", 0),
            ],
        )
        self.assertEqual(section["headline"]["value"], 8)
        self.assertEqual(section["stats"][1]["href"], "/operations/client-requests/?stage=waiting_po")
        rows = {row["key"]: row for row in dashboard["attention"]}
        self.assertEqual(
            {key: (row["count"], row["href"]) for key, row in rows.items()},
            {
                "client_requests_waiting_po": (1, "/operations/client-requests/?attention=waiting_po"),
                "client_requests_overdue_order": (2, "/operations/client-requests/?attention=overdue_order"),
                "client_requests_undelivered": (1, "/operations/client-requests/?attention=undelivered"),
            },
        )
        self.assertEqual(
            rows["client_requests_waiting_po"]["label"], "request waiting for a PO more than 3 days"
        )
        self.assertEqual({row["module"] for row in rows.values()}, {"operations"})

        # The list rows the links filter to are exactly the counted ones.
        self.client.force_login(self._viewer_login())
        listed = self.client.get("/api/stock/client-requests/").json()
        for name in ("waiting_po", "overdue_order", "undelivered"):
            self.assertEqual(
                len([row for row in listed if name in row["attention"]]),
                rows[f"client_requests_{name}"]["count"],
            )

    def _viewer_login(self):
        return User.objects.get(username="rq-dash")

    def test_nothing_without_the_view_permission(self):
        self._request()
        user = User.objects.create_user(username="rq-none", password="test-pass")
        user.groups.clear()

        self.assertEqual(
            build_dashboard(User.objects.get(pk=user.pk)),
            {"attention": [], "sections": [], "actions": [], "actionsTotal": 0, "actionsCover": []},
        )
