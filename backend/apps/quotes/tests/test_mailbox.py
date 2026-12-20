from email.message import EmailMessage

from django.test import SimpleTestCase

from ..mailbox import is_quotation_filename, quotation_attachments


class QuotationFilenameTests(SimpleTestCase):
    def test_quotation_quote_and_quote_number_names_are_taken(self):
        for name in (
            "Quotation Q-42.pdf",
            "quotation 26-7635.1-sh chicken way.pdf",
            "LB-Q-3985 Rev 2 - Charbel Makhlouf.pdf",
            "QT26-7635.1-SH.PDF",
            "Quote 55.pdf",
            "Client quote final.pdf",
        ):
            with self.subTest(name=name):
                self.assertTrue(is_quotation_filename(name))

    def test_invoices_and_other_files_are_not(self):
        for name in (
            "posinvoiceretail 6873.pdf",
            "Invoice 12.pdf",
            "Delivery note.pdf",
            "qtyreport.pdf",
            "",
        ):
            with self.subTest(name=name):
                self.assertFalse(is_quotation_filename(name))

    def test_only_pdfs_are_attached_from_a_message(self):
        message = EmailMessage()
        message["Subject"] = "Quotes"
        message.set_content("see attached")
        for filename in ("LB-Q-3985 Rev 2 - X.pdf", "posinvoiceretail 6873.pdf"):
            message.add_attachment(b"%PDF-1.4 x", maintype="application", subtype="pdf", filename=filename)
        message.add_attachment(b"data", maintype="application", subtype="octet-stream", filename="quotation.xlsx")

        self.assertEqual([name for name, _ in quotation_attachments(message)], ["LB-Q-3985 Rev 2 - X.pdf"])
