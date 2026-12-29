from django.test import SimpleTestCase

from ..parser import parse_quotation_text, short_number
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

        self.assertEqual(result["quote_number"], "1234")
        self.assertEqual(result["client_name"], "Sample Client")
        self.assertEqual(result["client_email"], "sample@client.example")
        self.assertEqual(
            _lines(result),
            [("Cashdrawer", 1), ("Xprinter XP-T80A Receipt Printer", 2)],
        )
        self.assertEqual(result["skipped_lines"], 2)  # the software and services rows

    def test_category_column_layout_with_an_unlabelled_client(self):
        result = parse_quotation_text(fixtures.LAYOUT_CATEGORY_COLUMN)

        self.assertEqual(result["quote_number"], "26-1234")
        self.assertEqual(result["client_name"], "DEMO GRILL")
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
                        "kind": "",
                        "quote_number": "",
                        "client_name": "",
                        "client_phone": "",
                        "client_email": "",
                        "lines": [],
                        "skipped_lines": 0,
                        "unread_lines": 0,
                        "unread_rows": [],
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


class AccountingDocumentTests(SimpleTestCase):
    def test_short_numbers(self):
        for full, short in (
            ("QT26-7629.1-H", "26-7629"),
            ("QT26-7635.1-SH", "26-7635"),
            ("LB-Q-3985 Rev 2", "3985"),
            ("26-1093", "26-1093"),
            ("Q-2026-0042", "Q-2026-0042"),
            ("", ""),
        ):
            self.assertEqual(short_number(full), short, full)

    def test_services_invoice(self):
        parsed = parse_quotation_text(fixtures.INVOICE_SERVICES)
        self.assertEqual(
            (parsed["kind"], parsed["quote_number"], parsed["client_name"], parsed["lines"]),
            ("invoice", "26-1234", "Sample Baker", []),
        )
        self.assertEqual((parsed["skipped_lines"], parsed["unread_lines"]), (1, 0))

    def test_invoice_hardware_and_accessory_rows(self):
        parsed = parse_quotation_text(fixtures.INVOICE_HARDWARE)
        self.assertEqual(
            parsed["lines"],
            [
                {"description": "Xprinter XP-T80A Receipt Printer", "quantity": 2},
                {"description": "Thermal Receipt Rolls", "quantity": 10},
            ],
        )
        self.assertEqual((parsed["client_phone"], parsed["skipped_lines"]), ("70000000", 1))

    def test_an_unreadable_invoice_row_is_counted(self):
        text = fixtures.INVOICE_SERVICES.replace("    Services            1     Integration", "    Hardware   Integration")
        self.assertEqual(parse_quotation_text(text)["unread_lines"], 1)

    def test_accessories_business_name_and_own_address(self):
        parsed = parse_quotation_text(fixtures.LAYOUT_ACCESSORIES)
        self.assertEqual(
            (parsed["quote_number"], parsed["client_name"], parsed["client_phone"], parsed["client_email"]),
            ("26-1239", "Sample Cafe Jal", "70000001", "person@client.example"),
        )
        self.assertEqual(parsed["lines"], [{"description": "Thermal Receipt Rolls 45 meters, 6cm diameter", "quantity": 1}])

    def test_our_own_address_is_never_the_client(self):
        text = fixtures.LAYOUT_ACCESSORIES.replace("person@client.example", "")
        self.assertEqual(parse_quotation_text(text)["client_email"], "")

    def test_another_pdf_is_not_a_document(self):
        self.assertEqual(parse_quotation_text("Delivery note\nPlease find the parcel attached.")["kind"], "")


class NothingIsDroppedTests(SimpleTestCase):
    """A priced line the reader does not understand is counted, never dropped."""

    def _qt(self, row):
        return parse_quotation_text(fixtures.LAYOUT_ACCESSORIES.replace("            Sub Total", row + "\n            Sub Total"))

    def _lb(self, old, new):
        return parse_quotation_text(fixtures.LAYOUT_PREPARED_FOR.replace(old, new))

    def test_unknown_or_malformed_quotation_rows_are_unread(self):
        for row in (
            "Printers            Epson TM 1            1            55.00            55.00",
            "Hardware Epson TM 1            1            55.00            55.00",
            "            Epson TM 1            1            55.00            55.00",
            "Hardware            Xprinter 3            1            135            405",
            "Hardware            Rolls 1,500            1            1.00            1,500.00",
            "Hardware            Zebra 2200 2            100.00            180.00",
        ):
            with self.subTest(row=row):
                self.assertGreater(self._qt(row)["unread_lines"], 0)

    def test_an_unread_row_is_returned_without_its_prices(self):
        result = self._qt("Printers            Epson TM-T20            1            55.00            $ 55.00")
        self.assertEqual(result["unread_rows"], ["Printers Epson TM-T20"])
        result = self._qt("Hardware            Xprinter 3            1            135            405")
        self.assertEqual(result["unread_rows"], ["Hardware Xprinter"])

    def test_a_detail_line_ending_in_a_number_is_not_an_item(self):
        columns = "               {:<50}{:<12}{:<16}{:<13}{:<8}{}"
        text = "\n".join(
            [
                "QUOTATION",
                "No.            LB-Q-4028",
                columns.format("ITEM", "QTY", "UNIT PRICE", "DISCOUNT", "VAT", "TOTAL"),
                "    HARDWARE",
                columns.format("Server CORE I7 14700-32GB", "1", "$1,765.00", "\u2014", "\u2713", "$1,765.00"),
                "               DDR5-NVME 512GB  ssd nvme +",
                "               KC600 512 x2",
                "               KEYBOARD & MOUSE   Integrated",
                "               Intel\u00ae UHD Graphics 730",
                "               Windows 11",
            ]
        )
        result = parse_quotation_text(text)
        self.assertEqual(_lines(result), [("Server CORE I7 14700-32GB", 1)])
        self.assertEqual(result["unread_lines"], 0)
        # A row with no price still counts when its number is under QTY.
        free = parse_quotation_text(text + "\n" + columns.format("Network Cable", "2", "", "", "", ""))
        self.assertEqual(_lines(free)[-1], ("Network Cable", 2))

    def test_a_row_after_a_page_total_is_still_read(self):
        text = fixtures.INVOICE_SERVICES + (
            "  TYPE            QTY            U. PRICE    REMARKSPRODUCT DESCRIPTIONTotal\n"
            "    Hardware            1     Cash Drawer            11.00            11.00\n"
            "            Total            11.00   USD\n"
        )
        self.assertEqual([line["description"] for line in parse_quotation_text(text)["lines"]], ["Cash Drawer"])

    def test_a_priced_row_without_a_quantity_is_unread(self):
        result = self._lb("Cashdrawer                                               1 ", "Cashdrawer                                             TBD ")
        self.assertGreater(result["unread_lines"], 0)

    def test_an_unknown_heading_does_not_hide_hardware(self):
        for heading in ("PRINTERS", "HARDWARE & ACCESSORIES", "POS HARDWARE"):
            with self.subTest(heading=heading):
                names = [line["description"] for line in self._lb("    HARDWARE", "    " + heading)["lines"]]
                self.assertIn("Cashdrawer", " ".join(names))

    def test_detail_wording_neither_switches_section_nor_ends_the_table(self):
        for detail in ("Training", "Payment by card"):
            with self.subTest(detail=detail):
                result = self._lb("Metal Cashdrawer, Metal dividers, Black", detail)
                self.assertIn("Xprinter XP-T80A Receipt Printer", [line["description"] for line in result["lines"]])

    def test_more_number_forms_shorten_alike(self):
        for full, short in (
            ("26-7629.1-H", "26-7629"),
            ("QT 26-7629.1-H", "26-7629"),
            ("QT26-7629.1-H Rev 2", "26-7629"),
            ("LB-Q-3985-H", "3985"),
            ("LB-Q-3985 R2", "3985"),
            ("Q-3985", "3985"),
        ):
            self.assertEqual(short_number(full), short, full)

    def test_document_marks(self):
        self.assertEqual(parse_quotation_text("Purchase order, as per your quotation.")["kind"], "")
        for text in ("Commercial Invoice No 12", "Invoice 26-1101"):
            self.assertEqual(parse_quotation_text(text)["kind"], "invoice", text)

    def test_a_page_footer_or_version_number_is_not_a_priced_row(self):
        result = self._qt("# 14,008                                   Page 1 of 2\n            Cable USB 2.0 included")
        self.assertEqual(result["unread_lines"], 0)
