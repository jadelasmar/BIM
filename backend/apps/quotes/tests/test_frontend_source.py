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
        self.assertIn("pending && canReview", page)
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
