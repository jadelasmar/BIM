from email.message import EmailMessage
from unittest import mock

from django.test import SimpleTestCase

from .. import emailfile
from ..emailfile import EmailFileError, read_email_file
from . import fixtures
from .pdf_fixture import make_pdf
from .test_command import make_email


class FakeAttachment:
    def __init__(self, name, data):
        self.longFilename = name
        self.shortFilename = name[:8]
        self.data = data


class FakeMsg:
    """Stands in for extract_msg.Message (a real .msg cannot be generated here)."""

    def __init__(self, **fields):
        self.sender = fields.get("sender", "Accounting <Accounting@BIMPOS.example>")
        self.subject = fields.get("subject", "  Quotation   for Acme ")
        self.date = fields.get("date", "Thu, 17 Dec 2026 10:00:00 +0200")
        self.messageId = fields.get("messageId", "<msg1@example>")
        self.header = None
        self.attachments = fields.get(
            "attachments",
            [
                FakeAttachment("Quotation Q-42.pdf", b"%PDF-1"),
                FakeAttachment("Invoice 7.pdf", b"%PDF-2"),
                FakeAttachment("logo.png", b"png"),
            ],
        )
        self.closed = False

    def close(self):
        self.closed = True


class ReadEmailFileTests(SimpleTestCase):
    def test_eml_is_read_like_the_mailbox_reader_does(self):
        mail = read_email_file("a.EML", make_email("<e1@example>"))
        self.assertEqual(mail.message_id, "<e1@example>")
        self.assertEqual(mail.sender, "accounting@bimpos.example")
        self.assertEqual(mail.subject, "Quotation for Acme")
        self.assertEqual([name for name, _data in mail.attachments], ["Quotation Q-42.pdf"])
        self.assertIsNotNone(mail.received_at)

    def test_msg_is_read_through_extract_msg(self):
        fake = FakeMsg()
        with mock.patch.object(emailfile, "_open_msg", return_value=fake):
            mail = read_email_file("a.msg", b"x")
        self.assertEqual(
            (mail.message_id, mail.sender, mail.subject),
            ("<msg1@example>", "accounting@bimpos.example", "Quotation for Acme"),
        )
        self.assertEqual(mail.attachments, [("Quotation Q-42.pdf", b"%PDF-1"), ("Invoice 7.pdf", b"%PDF-2")])
        self.assertEqual(mail.received_at.year, 2026)
        self.assertTrue(fake.closed)

    def test_msg_without_a_message_id_gets_a_stable_stand_in(self):
        with mock.patch.object(emailfile, "_open_msg", side_effect=lambda data: FakeMsg(messageId=None)):
            first = read_email_file("a.msg", b"x")
            second = read_email_file("b.msg", b"y")
        self.assertTrue(first.message_id.startswith("<no-message-id-"))
        self.assertEqual(first.message_id, second.message_id)

    def test_other_files_are_not_emails(self):
        self.assertIsNone(read_email_file("notes.txt", b"hello"))
        self.assertIsNone(read_email_file("quotation.pdf", b"%PDF"))

    def test_oversized_files_are_refused_unread(self):
        with mock.patch.object(emailfile, "_open_msg") as opener:
            with self.assertRaises(EmailFileError) as raised:
                read_email_file("big.msg", b"0" * (emailfile.MAX_EMAIL_FILE_BYTES + 1))
        opener.assert_not_called()
        self.assertIn("25 MB", str(raised.exception))

    def test_a_garbage_msg_is_a_clean_error(self):
        with self.assertRaises(EmailFileError) as raised:
            read_email_file("junk.msg", b"this is not an OLE file")
        self.assertEqual(str(raised.exception), emailfile.UNREADABLE)

    def test_a_parser_crash_is_a_clean_error(self):
        with mock.patch.object(emailfile, "_open_msg", side_effect=RecursionError("hostile")):
            with self.assertRaises(EmailFileError):
                read_email_file("x.msg", b"x")
