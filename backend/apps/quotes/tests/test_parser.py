from django.test import SimpleTestCase

from ..parser import parse_quotation_text
from . import fixtures


def _lines(result):
    return [(line["description"], line["quantity"]) for line in result["lines"]]


class ParseQuotationTextTests(SimpleTestCase):
    def test_sectioned_table_keeps_hardware_only_and_the_client_block(self):
        result = parse_quotation_text(fixtures.SECTIONED_TABLE)

        self.assertEqual(result["quote_number"], "Q-2026-0042")
        self.assertEqual(result["client_name"], "Acme Restaurants")
        # The client's own phone and email, not the letterhead's.
        self.assertEqual(result["client_phone"], "+961 3 123 456")
        self.assertEqual(result["client_email"], "it@acme.example")
        self.assertEqual(
            _lines(result),
            [("Sunmi T2 POS Terminal", 2), ("Zebra DS22 Scanner", 3)],
        )
        self.assertEqual(result["skipped_lines"], 2)

    def test_quantity_first_rows_and_client_on_the_next_line(self):
        result = parse_quotation_text(fixtures.QTY_FIRST)

        self.assertEqual(result["quote_number"], "7781")
        self.assertEqual(result["client_name"], "Beta Cafe")
        self.assertEqual(result["client_phone"], "03-555 777")
        self.assertEqual(result["client_email"], "beta@cafe.example")
        self.assertEqual(
            _lines(result),
            [("Epson TM-T20III Receipt Printer", 1), ("Cash Drawer 410", 2)],
        )
        self.assertEqual(result["skipped_lines"], 1)

    def test_messy_plain_text(self):
        result = parse_quotation_text(fixtures.MESSY_PLAIN)

        self.assertEqual(result["quote_number"], "QT/2026/118")
        self.assertEqual(result["client_name"], "Gamma Bakery")
        self.assertEqual(result["client_phone"], "01 234567")
        self.assertEqual(result["client_email"], "orders@gamma.example")
        self.assertEqual(
            _lines(result),
            [("Sunmi V2s Handheld with charger", 4), ("Thermal paper rolls 80mm", 10)],
        )
        self.assertEqual(result["skipped_lines"], 1)

    def test_times_lines_without_a_table_header(self):
        result = parse_quotation_text(fixtures.TIMES_LINES)

        self.assertEqual(result["quote_number"], "555")
        self.assertEqual(result["client_name"], "Delta Hotel")
        self.assertEqual(_lines(result), [("Barcode scanner Zebra DS22", 2)])
        self.assertEqual(result["skipped_lines"], 1)

    def test_type_and_code_columns(self):
        result = parse_quotation_text(fixtures.TYPED_COLUMNS)

        self.assertEqual(result["quote_number"], "PQ-9")
        self.assertEqual(result["client_name"], "Echo Lounge")
        self.assertEqual(result["client_phone"], "+961 70 123 456")
        self.assertEqual(result["lines"], [{"description": "Sunmi T2 Terminal", "quantity": 1, "code": "SUN-T2"}])
        self.assertEqual(result["skipped_lines"], 2)

    def test_no_price_ever_reaches_the_result(self):
        for name in ("SECTIONED_TABLE", "QTY_FIRST", "MESSY_PLAIN", "TIMES_LINES", "TYPED_COLUMNS"):
            with self.subTest(fixture=name):
                result = parse_quotation_text(getattr(fixtures, name))
                text = repr(result)
                for price in ("450", "95.00", "180.00", "320", "2.50", "$", "USD"):
                    self.assertNotIn(price, text)
                for line in result["lines"]:
                    self.assertLessEqual(set(line), {"description", "quantity", "code"})

    def test_prepared_for_layout_with_a_revision_number(self):
        result = parse_quotation_text(fixtures.LAYOUT_PREPARED_FOR)

        self.assertEqual(result["quote_number"], "LB-Q-1234 Rev 2")
        self.assertEqual(result["client_name"], "Sample Client")
        self.assertEqual(result["client_email"], "sample@client.example")
        self.assertEqual(
            _lines(result),
            [("Cashdrawer", 1), ("Xprinter XP-T80A Receipt Printer", 2)],
        )
        self.assertEqual(result["skipped_lines"], 2)  # the software and services rows

    def test_category_column_layout_with_an_unlabelled_client(self):
        result = parse_quotation_text(fixtures.LAYOUT_CATEGORY_COLUMN)

        self.assertEqual(result["quote_number"], "QT26-1234.1-SH")
        self.assertEqual(result["client_name"], "Demo Grill")
        self.assertEqual(
            _lines(result),
            # 99.00 = 3 x 33.00: the "3" is the quantity, the "1" after it the warranty.
            [("Xprinter XP-T80A Receipt Printer", 3), ("Metal Cashdrawer", 1)],
        )
        self.assertEqual(result["skipped_lines"], 3)

    def test_real_layouts_never_return_a_price(self):
        for name in ("LAYOUT_PREPARED_FOR", "LAYOUT_CATEGORY_COLUMN"):
            with self.subTest(fixture=name):
                text = repr(parse_quotation_text(getattr(fixtures, name)))
                for price in ("11.00", "22.00", "33.00", "44.00", "99.00", "$", "USD"):
                    self.assertNotIn(price, text)

    def test_empty_or_unrelated_text_gives_empty_fields(self):
        for text in ("", "   \n\n", "Hello,\nPlease find attached.\nRegards"):
            with self.subTest(text=text):
                result = parse_quotation_text(text)
                self.assertEqual(
                    result,
                    {
                        "quote_number": "",
                        "client_name": "",
                        "client_phone": "",
                        "client_email": "",
                        "lines": [],
                        "skipped_lines": 0,
                    },
                )

    def test_quotation_words_without_a_number_are_not_a_quote_number(self):
        result = parse_quotation_text("QUOTATION\nQuotation valid for 30 days\nQuotation Date: 01/12/2026")
        self.assertEqual(result["quote_number"], "")

    def test_windows_line_endings_and_non_breaking_spaces(self):
        text = fixtures.SECTIONED_TABLE.replace("\n", "\r\n").replace("Customer: ", "Customer:\u00a0")
        result = parse_quotation_text(text)
        self.assertEqual(result["client_name"], "Acme Restaurants")
        self.assertEqual(len(result["lines"]), 2)

    def test_item_no_column_is_not_the_description(self):
        text = (
            "Quotation 2026/77\nMr. Fadi, Zeta Pub\nTel 70 111 222\n"
            "Item No  Description  Qty  Price\n1  Sunmi D3 Pro  1  700.00\n2  Kitchen printer Epson  2  210.00\n"
        )
        result = parse_quotation_text(text)
        self.assertEqual(result["quote_number"], "2026/77")
        self.assertEqual(result["client_name"], "")  # no label: left for review
        self.assertEqual(_lines(result), [("Sunmi D3 Pro", 1), ("Kitchen printer Epson", 2)])

    def test_quantity_followed_by_a_unit_word(self):
        text = "Quote No: 12\nCustomer: Acme\nDescription   Qty   Price\nSunmi T2   2 pcs   450.00\n"
        self.assertEqual(_lines(parse_quotation_text(text)), [("Sunmi T2", 2)])

    def test_hostile_long_lines_are_read_in_bounded_time(self):
        # A PDF can hold enormous lines; the email and quote patterns take time
        # quadratic in a line's length, so the parser caps lines and text.
        import time

        one_huge_line = "\n".join(["a" * 400_000, "quote-" * 60_000, "x@" * 100_000])
        many_long_lines = "\n".join(["a" * 2000] * 2000)
        for hostile in (one_huge_line, many_long_lines):
            started = time.monotonic()
            result = parse_quotation_text(hostile)
            self.assertLess(time.monotonic() - started, 5)
            self.assertEqual(result["lines"], [])
