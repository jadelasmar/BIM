from django.test import SimpleTestCase

from ..parser import parse_quotation_text
from ..pdf_text import PdfTextError, extract_pdf_text
from . import fixtures
from .pdf_fixture import make_pdf


class ExtractPdfTextTests(SimpleTestCase):
    def test_reads_a_pdf_and_the_parser_understands_it(self):
        data = make_pdf(fixtures.SECTIONED_TABLE.strip().split("\n"))

        result = parse_quotation_text(extract_pdf_text(data))

        self.assertEqual(result["quote_number"], "Q-2026-0042")
        self.assertEqual(result["client_name"], "Acme Restaurants")
        self.assertEqual(
            [(line["description"], line["quantity"]) for line in result["lines"]],
            [("Sunmi T2 POS Terminal", 2), ("Zebra DS22 Scanner", 3)],
        )

    def test_bytes_that_are_not_a_pdf_raise_pdf_text_error(self):
        for data in (b"", b"hello", b"%PDF-1.4\n garbage"):
            with self.subTest(data=data):
                with self.assertRaises(PdfTextError):
                    extract_pdf_text(data)
