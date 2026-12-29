from datetime import timedelta

from django.contrib.auth.models import User
from django.core.exceptions import ValidationError
from django.test import TestCase
from django.utils import timezone

from apps.stock.models import (
    Brand,
    Category,
    Client,
    ClientRequest,
    Product,
    ProductModel,
    ProductUnit,
    RecordChange,
    StockMovement,
)

from ..matching import match_client, match_product
from ..models import IncomingQuotation
from ..services import (
    OUTCOME_CREATED,
    OUTCOME_DUPLICATE_MESSAGE,
    OUTCOME_IGNORED,
    OUTCOME_NOTHING,
    OUTCOME_PENDING,
    create_request_from_quotation,
    dismiss_quotation,
    import_quotation,
    link_quotation_to_request,
)
from . import fixtures


class QuotationTestData(TestCase):
    def setUp(self):
        self.acme = Client.objects.create(name="Acme Restaurants", phone="03 123456", email="it@acme.example")
        self.beta = Client.objects.create(name="Beta Cafe", phone="+961 3 555777")
        terminals = Category.objects.create(name="Terminals")
        scanners = Category.objects.create(name="Scanners")
        sunmi = Brand.objects.create(brandname="Sunmi")
        zebra = Brand.objects.create(brandname="Zebra")
        self.t2 = Product.objects.create(
            descript="Sunmi POS", category=terminals, model=ProductModel.objects.create(brand=sunmi, modelname="T2")
        )
        self.ds22 = Product.objects.create(
            descript="Zebra scanner", category=scanners, model=ProductModel.objects.create(brand=zebra, modelname="DS22")
        )
        self.unit = ProductUnit.objects.create(product=self.t2, serial_number="T2-1")
        self.user = User.objects.create_user(username="reviewer", password="test-pass")

    def _import(self, text, message_id="<m1@example>", **fields):
        fields.setdefault("attachment_name", "Quotation Q-42.pdf")
        fields.setdefault("subject", "Quotation for Acme")
        fields.setdefault("sender", "accounting@bimpos.example")
        return import_quotation(message_id=message_id, text=text, **fields)


class MatchingTests(QuotationTestData):
    def test_client_by_name_then_email_then_phone(self):
        self.assertEqual(match_client("  acme   restaurants "), self.acme)
        self.assertEqual(match_client("Unknown", email="IT@acme.example"), self.acme)
        self.assertEqual(match_client("Unknown", phone="+961 3 555 777"), self.beta)
        self.assertIsNone(match_client("Unknown", phone="12"))
        self.assertIsNone(match_client(""))

    def test_an_ambiguous_phone_matches_nobody(self):
        Client.objects.create(name="Beta Cafe Jounieh", phone="03-555777")
        self.assertIsNone(match_client("Unknown", phone="03 555 777"))

    def test_inactive_clients_are_not_matched(self):
        self.acme.isactive = False
        self.acme.save()
        self.assertIsNone(match_client("Acme Restaurants"))

    def test_product_by_brand_and_model_description_or_code(self):
        self.assertEqual(match_product("Sunmi T2 POS Terminal"), self.t2)
        self.assertEqual(match_product("zebra scanner"), self.ds22)
        self.assertEqual(match_product("Scanner DS22 by Zebra"), self.ds22)
        self.assertEqual(match_product("Terminal", code=self.t2.sku), self.t2)
        self.assertIsNone(match_product("Epson receipt printer"))

    def test_an_ambiguous_product_matches_nothing(self):
        other = Category.objects.create(name="Handhelds")
        Product.objects.create(descript="Sunmi T2 handheld", category=other, model=self.t2.model)
        self.assertIsNone(match_product("Sunmi T2"))


class ImportQuotationTests(QuotationTestData):
    def test_matched_client_and_product_create_a_requested_request(self):
        outcome, quotation = self._import(fixtures.SECTIONED_TABLE, received_at=timezone.now() - timedelta(days=1))

        self.assertEqual(outcome, OUTCOME_CREATED)
        request = quotation.client_request
        self.assertEqual(request.status, ClientRequest.STATUS_REQUESTED)
        self.assertEqual(request.client, self.acme)
        self.assertEqual(request.quotation_number, "Q-2026-0042")
        self.assertEqual(request.reference, "Quotation for Acme")
        self.assertEqual(request.request_date, timezone.localdate() - timedelta(days=1))
        self.assertTrue(request.notes.startswith("Imported from email."))
        self.assertEqual(
            {line.product: line.quantity for line in request.lines.all()}, {self.t2: 2, self.ds22: 3}
        )
        labels = set(
            RecordChange.objects.filter(record_type="client_request", record_id=request.pk).values_list(
                "field_label", flat=True
            )
        )
        self.assertIn("Source", labels)
        self.assertIn("Stage", labels)
        self.assertEqual(
            (quotation.status, quotation.reviewed_by, quotation.client), ("approved", None, self.acme)
        )
        # A request never touches a unit.
        self.unit.refresh_from_db()
        self.assertEqual(self.unit.status, ProductUnit.STATUS_AVAILABLE)
        self.assertFalse(StockMovement.objects.exists())

    def test_no_price_is_stored(self):
        _outcome, quotation = self._import(fixtures.SECTIONED_TABLE)
        stored = repr(IncomingQuotation.objects.filter(pk=quotation.pk).values().get())
        stored += quotation.client_request.notes
        for price in ("450", "95.00", "1,935", "$"):
            self.assertNotIn(price, stored)
        for line in quotation.lines:
            self.assertLessEqual(set(line), {"description", "quantity", "code", "product"})

    def test_an_unmatched_hardware_line_waits_for_review(self):
        text = fixtures.SECTIONED_TABLE.replace("Zebra DS22 Scanner ", "Epson receipt printer")
        outcome, quotation = self._import(text)

        self.assertEqual(outcome, OUTCOME_PENDING)
        self.assertIn("Epson receipt printer", quotation.problem)
        self.assertFalse(ClientRequest.objects.exists())

    def test_lines_naming_the_same_product_are_added_up(self):
        text = "Quote No: 19\nCustomer: Acme Restaurants\nDescription   Qty   Price\nSunmi T2   2   1.00\nSunmi T2 POS   1   1.00\n"
        _outcome, quotation = self._import(text)
        self.assertEqual([(line.product, line.quantity) for line in quotation.client_request.lines.all()], [(self.t2, 3)])

    def test_unknown_client_waits_for_review_with_product_suggestions(self):
        text = fixtures.SECTIONED_TABLE.replace("Acme Restaurants", "New Place").replace("it@acme.example", "x@new.example").replace("+961 3 123 456", "01 999999")
        outcome, quotation = self._import(text)

        self.assertEqual(outcome, OUTCOME_PENDING)
        self.assertEqual(quotation.status, "pending")
        self.assertIsNone(quotation.client)
        self.assertEqual(quotation.client_name, "New Place")
        self.assertEqual([line["product"] for line in quotation.lines], [self.t2.pk, self.ds22.pk])
        self.assertIn("client", quotation.problem)
        self.assertFalse(ClientRequest.objects.exists())

    def test_known_client_without_a_matched_product_waits_for_review(self):
        outcome, quotation = self._import(fixtures.QTY_FIRST)

        self.assertEqual(outcome, OUTCOME_PENDING)
        self.assertEqual(quotation.client, self.beta)
        self.assertIn("product", quotation.problem)
        self.assertFalse(ClientRequest.objects.exists())

    def test_an_unreadable_pdf_waits_for_review(self):
        outcome, quotation = self._import(None, problem="The PDF could not be read (PdfReadError).")
        self.assertEqual(outcome, OUTCOME_PENDING)
        self.assertEqual(quotation.problem, "The PDF could not be read (PdfReadError).")

    def test_the_same_message_is_never_imported_twice(self):
        self._import(fixtures.SECTIONED_TABLE)
        outcome, quotation = self._import(fixtures.SECTIONED_TABLE)
        self.assertEqual((outcome, quotation), (OUTCOME_DUPLICATE_MESSAGE, None))
        self.assertEqual(ClientRequest.objects.count(), 1)
        self.assertEqual(IncomingQuotation.objects.count(), 1)

    def test_the_same_number_from_another_email_waits_for_review(self):
        self._import(fixtures.SECTIONED_TABLE)
        outcome, second = self._import(fixtures.SECTIONED_TABLE, message_id="<m2@example>")

        self.assertEqual((outcome, second.status), (OUTCOME_PENDING, "pending"))
        self.assertIn(ClientRequest.objects.get().request_number, second.problem)

    def test_a_full_number_typed_on_a_request_counts_as_the_same_number(self):
        ClientRequest.objects.create(client=self.acme, quotation_number="QT26-7629.1-H")
        outcome, quotation = self._import(fixtures.LAYOUT_ACCESSORIES.replace("1239", "7629"))
        self.assertEqual(outcome, OUTCOME_PENDING)
        self.assertIn("26-7629 was already imported", quotation.problem)

    def test_software_only_is_listed_as_nothing_to_order(self):
        outcome, quotation = self._import(fixtures.INVOICE_SERVICES)
        self.assertEqual(
            (outcome, quotation.status, quotation.kind, quotation.quote_number),
            (OUTCOME_NOTHING, "no_hardware", "invoice", "26-1234"),
        )
        self.assertFalse(ClientRequest.objects.exists())

    def test_an_unreadable_row_is_never_nothing_to_order(self):
        text = fixtures.INVOICE_SERVICES.replace("    Services            1     Integration", "    Hardware   Integration")
        outcome, quotation = self._import(text)
        self.assertEqual((outcome, quotation.status), (OUTCOME_PENDING, "pending"))
        self.assertIn("could not be read: \u201c", quotation.problem)

    def test_another_pdf_is_ignored(self):
        outcome, quotation = self._import("Delivery note\nParcel attached.", attachment_name="note.pdf")
        self.assertEqual((outcome, quotation), (OUTCOME_IGNORED, None))
        self.assertFalse(IncomingQuotation.objects.exists())


class InvoiceAgainstOpenOrderTests(QuotationTestData):
    def setUp(self):
        super().setUp()
        self.acme.name = "Sample Cafe"
        self.acme.save()
        self.printer = Product.objects.create(
            descript="Xprinter XP-T80A Receipt Printer", category=self.t2.category, model=ProductModel.objects.create(brand=self.t2.model.brand, modelname="P80")
        )
        self.rolls = Product.objects.create(
            descript="Thermal Receipt Rolls", category=self.t2.category, model=ProductModel.objects.create(brand=self.t2.model.brand, modelname="R80")
        )
        self.order = ClientRequest.objects.create(client=self.acme, quotation_number="26-7000")
        self.order.lines.create(product=self.printer, quantity=2)
        self.order.lines.create(product=self.rolls, quantity=10)

    def test_the_invoice_waits_and_can_be_linked(self):
        outcome, quotation = self._import(fixtures.INVOICE_HARDWARE)
        self.assertEqual(outcome, OUTCOME_PENDING)
        self.assertIn(self.order.request_number, quotation.problem)

        link_quotation_to_request(quotation, client_request=self.order, reviewed_by=self.user)

        quotation.refresh_from_db()
        self.assertEqual((quotation.status, quotation.client_request), ("approved", self.order))
        self.assertEqual(ClientRequest.objects.count(), 1)
        self.assertTrue(RecordChange.objects.filter(record_id=self.order.pk, field_label="Source").exists())

    def test_different_items_make_a_new_order(self):
        self.order.lines.all().delete()
        self.order.lines.create(product=self.ds22, quantity=1)
        outcome, _quotation = self._import(fixtures.INVOICE_HARDWARE)
        self.assertEqual(outcome, OUTCOME_CREATED)

    def test_only_an_order_of_the_same_client_can_be_linked(self):
        self.order.lines.filter(product=self.rolls).delete()
        _outcome, quotation = self._import(fixtures.INVOICE_HARDWARE.replace("Sample Cafe", "Somebody Else"))
        with self.assertRaises(ValidationError):
            link_quotation_to_request(quotation, client_request=self.order, reviewed_by=self.user)


class ReviewTests(QuotationTestData):
    def setUp(self):
        super().setUp()
        _outcome, self.quotation = self._import(fixtures.QTY_FIRST)

    def test_create_request_uses_the_reviewers_choices(self):
        request = create_request_from_quotation(
            self.quotation,
            client=self.beta,
            lines=[{"product": self.ds22, "quantity": 2}],
            reviewed_by=self.user,
        )

        self.assertEqual(request.status, ClientRequest.STATUS_REQUESTED)
        self.assertEqual((request.client, request.quotation_number, request.created_by), (self.beta, "7781", self.user))
        self.assertEqual(request.notes, "Imported from email.")
        self.quotation.refresh_from_db()
        self.assertEqual(
            (self.quotation.status, self.quotation.client_request, self.quotation.reviewed_by),
            ("approved", request, self.user),
        )
        self.assertTrue(
            RecordChange.objects.filter(record_id=request.pk, field_label="Source", changed_by=self.user).exists()
        )
        self.assertFalse(StockMovement.objects.exists())

    def test_create_request_can_name_a_new_client(self):
        request = create_request_from_quotation(
            self.quotation,
            client_name_input="Brand New Client",
            lines=[{"product": self.ds22, "quantity": 1}],
            reviewed_by=self.user,
        )
        self.assertEqual(request.client.name, "Brand New Client")

    def test_a_handled_quotation_cannot_be_handled_again(self):
        dismiss_quotation(self.quotation, dismissed_by=self.user, reason="Not ours")
        self.quotation.refresh_from_db()
        self.assertEqual((self.quotation.status, self.quotation.dismiss_reason), ("dismissed", "Not ours"))

        with self.assertRaises(ValidationError):
            create_request_from_quotation(
                self.quotation, client=self.beta, lines=[{"product": self.ds22, "quantity": 1}], reviewed_by=self.user
            )
        with self.assertRaises(ValidationError):
            dismiss_quotation(self.quotation, dismissed_by=self.user)
        self.assertFalse(ClientRequest.objects.exists())

    def test_a_refused_request_leaves_the_quotation_pending(self):
        with self.assertRaises(ValidationError):
            create_request_from_quotation(self.quotation, client=self.beta, lines=[], reviewed_by=self.user)
        self.quotation.refresh_from_db()
        self.assertEqual(self.quotation.status, "pending")


class SecondOrderTests(InvoiceAgainstOpenOrderTests):
    def test_different_quantities_wait_for_review(self):
        self.order.lines.filter(product=self.rolls).update(quantity=3)
        outcome, quotation = self._import(fixtures.INVOICE_HARDWARE)
        self.assertEqual(outcome, OUTCOME_PENDING)
        self.assertIn(self.order.request_number, quotation.problem)

    def test_a_quotation_after_the_order_exists_waits_too(self):
        outcome, _quotation = self._import(fixtures.LAYOUT_ACCESSORIES.replace("Sample Cafe Jal", "Sample Cafe").replace(
            "Thermal Receipt Rolls 45 meters, 6cm diameter 1", "Thermal Receipt Rolls 1"))
        self.assertEqual(outcome, OUTCOME_PENDING)

    def test_no_number_waits_for_review(self):
        self.order.delete()
        outcome, quotation = self._import(fixtures.INVOICE_HARDWARE.replace("26No#            -     1235", ""))
        self.assertEqual(outcome, OUTCOME_PENDING)
        self.assertIn("No Number", quotation.problem)

    def test_a_typed_bare_number_and_an_old_full_number_count(self):
        self.order.delete()
        IncomingQuotation.objects.create(message_id="<old>", attachment_name="a.pdf", quote_number="QT26-1239.1-H")
        outcome, _q = self._import(fixtures.LAYOUT_ACCESSORIES)
        self.assertEqual(outcome, OUTCOME_PENDING)
        ClientRequest.objects.create(client=self.acme, quotation_number="1240")
        outcome, quotation = self._import(fixtures.LAYOUT_ACCESSORIES.replace("1239", "1240"), message_id="<m9>")
        self.assertIn("already imported", quotation.problem)

    def test_an_unrecognised_pdf_with_a_document_name_waits(self):
        outcome, _quotation = self._import("OFFER 12", attachment_name="quote 12.pdf")
        self.assertEqual(outcome, OUTCOME_PENDING)
