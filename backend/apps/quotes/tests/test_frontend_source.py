from django.test import SimpleTestCase

from apps.stock.tests.helpers import REACT_APP_SOURCE, REACT_STATUS_STYLES_SOURCE, react_declarations


class IncomingQuotationsFrontendTests(SimpleTestCase):
    def test_page_is_routed_and_its_statuses_are_styled(self):
        router = REACT_APP_SOURCE.read_text(encoding="utf-8-sig")
        self.assertIn('path === "/operations/incoming-quotations/"', router)
        self.assertIn("<IncomingQuotationsPage data={data} />", router)
        styles = REACT_STATUS_STYLES_SOURCE.read_text(encoding="utf-8-sig")
        for status in ("pending", "approved", "dismissed"):
            self.assertIn(f"  {status}: {{ icon:", styles)

    def test_review_calls_the_quotation_endpoints_and_hides_writes_without_permission(self):
        page = react_declarations("IncomingQuotationsPage", "QuotationRow", "QuotationReviewForm")
        self.assertIn("canReviewIncomingQuotations", page)
        self.assertIn("open && canReview", page)
        self.assertIn("data.api.incomingQuotationCreateRequest", page)
        self.assertIn("data.api.incomingQuotationDismiss", page)
        self.assertIn("line_inputs: quotationLinePayload(lines)", page)

    def test_dismiss_reason_is_a_plain_input_not_a_search_bar(self):
        # A search icon on the reason box read as a filter.
        row = react_declarations("QuotationRow")
        self.assertNotIn("<SearchBar", row)
        self.assertIn("<Input", row)
        self.assertIn('aria-label="Dismiss reason"', row)
        self.assertIn("setReason(event.target.value)", row)


class QuotationEmailUploadFrontendTests(SimpleTestCase):
    def read(self, *parts):
        return REACT_APP_SOURCE.parent.parent.joinpath(*parts).read_text(encoding="utf-8-sig")

    def test_drop_zone_accepts_outlook_emails_and_posts_them(self):
        zone = self.read("components", "quotations", "QuotationDropZone.jsx")
        self.assertIn('accept=".msg,.eml"', zone)
        self.assertIn("event.preventDefault()", zone)
        self.assertIn("onDrop", zone)
        hook = self.read("hooks", "useQuotationUpload.js")
        self.assertIn("data.api.incomingQuotationUpload", hook)
        self.assertIn('body.append("files", file)', hook)
        self.assertIn("X-CSRFToken", hook)
        page = react_declarations("IncomingQuotationsPage")
        self.assertIn("canReview ? <QuotationDropZone", page)

    def test_documents_are_reviewed_on_the_orders_board(self):
        board = react_declarations("OrdersBoardPage")
        self.assertIn("?status=pending", board)
        self.assertIn("canViewIncomingQuotations", board)
        self.assertIn("<ReviewDocumentPanel", board)
        self.assertIn("<AddEmailPanel", board)
        self.assertIn("All documents", board)
        self.assertIn("<QuotationRow", react_declarations("ReviewDocumentPanel"))
        # A new upload that needs a person opens its review at once.
        self.assertIn('setPanel({ name: "review", id: waiting.quotation })', board)

    def test_review_form_requests_and_shows_suggestions(self):
        form = react_declarations("QuotationReviewForm", "SuggestionChips")
        self.assertIn("data.api.incomingQuotationSuggestions", form)
        self.assertIn("Did you mean:", form)
        self.assertIn("focus-visible:ring-2", form)
        self.assertIn("Your choices are remembered", form)

    def test_ask_for_po_replies_to_the_source_email(self):
        panel = react_declarations("AskForPoPanel")
        self.assertIn("record.source_email", panel)
        self.assertIn("askAccountingForPoMessage", panel)
