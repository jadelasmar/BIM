from email.message import EmailMessage

from django.test import SimpleTestCase

from ..mailbox import pdf_attachments


class PdfAttachmentTests(SimpleTestCase):
    def test_every_pdf_is_taken_whatever_its_name(self):
        message = EmailMessage()
        message["Subject"] = "Quotes"
        message.set_content("see attached")
        for filename in ("LB-Q-3985 Rev 2 - X.pdf", "posinvoiceretail 6873.pdf"):
            message.add_attachment(b"%PDF-1.4 x", maintype="application", subtype="pdf", filename=filename)
        message.add_attachment(b"data", maintype="application", subtype="octet-stream", filename="quotation.xlsx")

        self.assertEqual(
            [name for name, _ in pdf_attachments(message)],
            ["LB-Q-3985 Rev 2 - X.pdf", "posinvoiceretail 6873.pdf"],
        )
