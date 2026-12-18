"""Orders board: the Sent to accounting and Invoiced stages, Quotation #, the
board's payload (column, days in stage, held units) and the /orders/ page."""

from datetime import timedelta

from django.core.exceptions import ValidationError

from ..models import ClientRequest, ReservationRecord, StockMovement
from ..selectors import client_request_attention, client_request_attention_count
from ..services import (
    cancel_client_request,
    release_reservation_record,
    step_back_client_request,
    update_client_request,
)
from .helpers import ClientRequestTestCase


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
        self.assertIn(("Quotation #", "Q-12", "Q-13"), self._history(request))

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
