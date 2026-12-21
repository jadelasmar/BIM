from email.message import EmailMessage
from io import StringIO
from unittest import mock

from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import override_settings

from apps.stock.models import ClientRequest

from .. import importer as import_command
from ..management.commands.import_quotations import Command
from ..models import IncomingQuotation
from . import fixtures
from .pdf_fixture import make_pdf
from .test_services import QuotationTestData

ACCOUNTING = "accounting@bimpos.example"
IMAP_ON = {
    "BIM_IMAP_ENABLED": True,
    "BIM_IMAP_HOST": "imap.example.invalid",
    "BIM_IMAP_PORT": 993,
    "BIM_IMAP_USER": "stock@example.invalid",
    "BIM_IMAP_PASSWORD": "not-a-real-password",
    "BIM_IMAP_FOLDER": "Quotations",
    "BIM_IMAP_ACCEPTED_SENDERS": [ACCOUNTING],
}


def make_email(message_id, sender=ACCOUNTING, attachments=(("Quotation Q-42.pdf", fixtures.SECTIONED_TABLE),)):
    message = EmailMessage()
    message["From"] = f"Accounting <{sender}>"
    message["To"] = "stock@example.invalid"
    message["Subject"] = "Quotation for Acme"
    message["Date"] = "Thu, 17 Dec 2026 10:00:00 +0200"
    if message_id:
        message["Message-ID"] = message_id
    message.set_content("Please find the quotation attached.")
    for filename, text in attachments:
        if isinstance(text, bytes):
            data = text
        else:
            data = make_pdf(text.strip().split("\n")) if text is not None else b"not a pdf"
        message.add_attachment(data, maintype="application", subtype="pdf", filename=filename)
    return message.as_bytes()


class FakeImap:
    """Answers like imaplib.IMAP4_SSL for the calls the importer makes, and
    records every call so the tests can check nothing is changed on the server."""

    def __init__(self, messages):
        self.messages = {str(uid).encode(): raw for uid, raw in enumerate(messages, start=1)}
        self.calls = []

    def login(self, user, password):
        self.calls.append(("login", user))
        return "OK", [b"Logged in"]

    def select(self, mailbox, readonly=False):
        self.calls.append(("select", mailbox, readonly))
        return "OK", [str(len(self.messages)).encode()]

    def uid(self, command, *args):
        self.calls.append(("uid", command, *args))
        if command == "SEARCH":
            sender = args[2].strip('"')
            found = [uid for uid, raw in self.messages.items() if sender.encode() in raw.split(b"\n\n", 1)[0]]
            return "OK", [b" ".join(found)]
        if command == "FETCH":
            uid, what = args
            raw = self.messages[uid]
            if "HEADER.FIELDS" in what:
                raw = raw.split(b"\n\n", 1)[0] + b"\n\n"
            return "OK", [(uid + b" (UID " + uid + b" BODY[] {1}", raw), b")"]
        raise AssertionError(f"unexpected IMAP command {command}")

    def logout(self):
        self.calls.append(("logout",))
        return "BYE", [b""]


class ImportQuotationsCommandTests(QuotationTestData):
    def _run(self, fake, **options):
        out, err = StringIO(), StringIO()
        with mock.patch.object(Command, "imap_factory", staticmethod(lambda host, port: fake)):
            call_command("import_quotations", stdout=out, stderr=err, **options)
        return out.getvalue(), err.getvalue()

    def test_off_by_default_and_never_connects(self):
        factory = mock.Mock()
        out = StringIO()
        with mock.patch.object(Command, "imap_factory", staticmethod(factory)):
            call_command("import_quotations", stdout=out)
        factory.assert_not_called()
        self.assertIn("off", out.getvalue())

    @override_settings(**{**IMAP_ON, "BIM_IMAP_PASSWORD": "", "BIM_IMAP_FOLDER": ""})
    def test_missing_settings_are_named_and_nothing_is_read(self):
        factory = mock.Mock()
        with mock.patch.object(Command, "imap_factory", staticmethod(factory)):
            with self.assertRaises(CommandError) as raised:
                call_command("import_quotations", stdout=StringIO())
        factory.assert_not_called()
        self.assertIn("BIM_IMAP_PASSWORD", str(raised.exception))
        self.assertIn("BIM_IMAP_FOLDER", str(raised.exception))

    @override_settings(**IMAP_ON)
    def test_imports_read_only_and_never_twice(self):
        fake = FakeImap([make_email("<m1@example>")])

        out, _err = self._run(fake)

        self.assertIn("created REQ-", out)
        request = ClientRequest.objects.get()
        self.assertEqual((request.client, request.quotation_number), (self.acme, "Q-2026-0042"))
        self.assertIn(("select", '"Quotations"', True), fake.calls)
        fetches = [call[3] for call in fake.calls if call[:2] == ("uid", "FETCH")]
        self.assertTrue(fetches)
        self.assertTrue(all("PEEK" in what for what in fetches))
        self.assertFalse([call for call in fake.calls if call[0] == "uid" and call[1] not in ("SEARCH", "FETCH")])
        self.assertNotIn("not-a-real-password", out)

        # The second run reads only the header of the known message.
        fake.calls.clear()
        out, _err = self._run(fake)
        self.assertEqual(ClientRequest.objects.count(), 1)
        self.assertFalse([call for call in fake.calls if call[:2] == ("uid", "FETCH") and "HEADER" not in call[3]])
        self.assertIn("0 request(s) created", out)

    @override_settings(**IMAP_ON)
    def test_only_accepted_senders_and_quotation_pdfs(self):
        fake = FakeImap(
            [
                make_email("<other@example>", sender="someone@elsewhere.example"),
                make_email("<lookalike@example>", sender=f"x{ACCOUNTING}"),
                make_email("<invoice@example>", attachments=(("Invoice 7.pdf", fixtures.SECTIONED_TABLE),)),
                make_email("<none@example>", attachments=()),
            ]
        )
        self._run(fake)
        self.assertFalse(IncomingQuotation.objects.exists())
        self.assertFalse(ClientRequest.objects.exists())

    @override_settings(**IMAP_ON)
    def test_unmatched_and_unreadable_quotations_wait_for_review(self):
        fake = FakeImap(
            [
                make_email(None, attachments=(("QUOTATION-7781.PDF", fixtures.QTY_FIRST),)),
                make_email("<bad@example>", attachments=(("quotation broken.pdf", None),)),
            ]
        )

        out, _err = self._run(fake)

        self.assertIn("2 waiting for review", out)
        pending = IncomingQuotation.objects.filter(status="pending")
        self.assertEqual(pending.count(), 2)
        self.assertTrue(pending.filter(message_id__startswith="<no-message-id-").exists())
        self.assertIn("could not be read", pending.get(message_id="<bad@example>").problem)
        self.assertFalse(ClientRequest.objects.exists())

    @override_settings(**IMAP_ON)
    def test_a_failed_pdf_is_tried_again_without_duplicating_its_sibling(self):
        fake = FakeImap(
            [
                make_email(
                    "<two@example>",
                    attachments=(
                        ("Quotation A.pdf", fixtures.QTY_FIRST),
                        ("Quotation B.pdf", fixtures.SECTIONED_TABLE),
                    ),
                )
            ]
        )
        real_import = import_command.import_quotation
        failing = {"Quotation A.pdf"}

        def flaky_import(**kwargs):
            if kwargs["attachment_name"] in failing:
                failing.discard(kwargs["attachment_name"])
                raise RuntimeError("database is locked")
            return real_import(**kwargs)

        with mock.patch.object(import_command, "import_quotation", side_effect=flaky_import):
            out, err = self._run(fake)
            self.assertIn("1 failed", out)
            self.assertIn("tried again", err)

            out, _err = self._run(fake)

        self.assertIn("0 failed", out)
        self.assertEqual(
            sorted(IncomingQuotation.objects.values_list("attachment_name", flat=True)),
            ["Quotation A.pdf", "Quotation B.pdf"],
        )
        self.assertEqual(ClientRequest.objects.count(), 1)

        # Now the whole email is handled: a third run skips it from its header.
        fake.calls.clear()
        self._run(fake)
        self.assertEqual(IncomingQuotation.objects.count(), 2)
        self.assertFalse([call for call in fake.calls if call[:2] == ("uid", "FETCH") and "HEADER" not in call[3]])

    @override_settings(**IMAP_ON, BIM_IMAP_MAX_ATTACHMENT_MB=1)
    def test_an_oversized_pdf_is_never_parsed(self):
        oversized = b"%PDF-1.4\n" + b"0" * (1024 * 1024)
        fake = FakeImap([make_email("<big@example>", attachments=(("Quotation huge.pdf", oversized),))])

        with mock.patch.object(import_command, "extract_pdf_text") as extract:
            out, _err = self._run(fake)

        extract.assert_not_called()
        self.assertIn("larger than 1 MB", out)
        quotation = IncomingQuotation.objects.get()
        self.assertEqual(quotation.status, "pending")
        self.assertIn("larger than 1 MB", quotation.problem)

    @override_settings(**IMAP_ON)
    def test_a_refused_login_stops_the_run(self):
        fake = FakeImap([])
        fake.login = mock.Mock(side_effect=Exception("AUTHENTICATIONFAILED"))
        with self.assertRaises(CommandError):
            self._run(fake)
        self.assertIn(("logout",), fake.calls)


class ImportFromFolderTests(QuotationTestData):
    """--from-folder rehearses the import from saved .eml files: no mailbox, no login."""

    def _folder_with(self, **files):
        import tempfile
        from pathlib import Path

        folder = Path(tempfile.mkdtemp())
        self.addCleanup(lambda: __import__("shutil").rmtree(folder, ignore_errors=True))
        for name, raw in files.items():
            (folder / name).write_bytes(raw)
        return folder

    def _run(self, folder):
        out, err = StringIO(), StringIO()
        call_command("import_quotations", from_folder=str(folder), stdout=out, stderr=err)
        return out.getvalue(), err.getvalue()

    def test_imports_saved_emails_without_any_mailbox_settings(self):
        folder = self._folder_with(**{"one.eml": make_email("<f1@example>"), "notes.txt": b"ignored"})

        out, _err = self._run(folder)

        self.assertIn("created REQ-", out)
        self.assertEqual(ClientRequest.objects.get().quotation_number, "Q-2026-0042")

        out, _err = self._run(folder)
        self.assertEqual(ClientRequest.objects.count(), 1)
        self.assertIn("0 request(s) created", out)

    def test_any_sender_is_accepted_but_only_quotation_pdfs(self):
        folder = self._folder_with(
            **{
                "a.eml": make_email("<f2@example>", sender="someone@elsewhere.example"),
                "b.eml": make_email("<f3@example>", attachments=(("Invoice 7.pdf", fixtures.SECTIONED_TABLE),)),
            }
        )

        self._run(folder)

        self.assertEqual(ClientRequest.objects.count(), 1)

    def test_missing_folder_is_an_error(self):
        with self.assertRaises(CommandError):
            call_command("import_quotations", from_folder="C:/definitely/not/here", stdout=StringIO())


class ImportFromFolderMsgTests(ImportFromFolderTests):
    """A .msg file in the folder goes through the same importer (reader mocked)."""

    def test_msg_files_are_imported_and_garbage_is_reported(self):
        from .. import emailfile
        from .test_emailfile import FakeAttachment, FakeMsg

        pdf = make_pdf(fixtures.SECTIONED_TABLE.strip().split("\n"))
        folder = self._folder_with(**{"a.msg": b"x", "bad.msg": b"junk"})

        def opener(data):
            if data == b"junk":
                raise ValueError("not ole")
            return FakeMsg(attachments=[FakeAttachment("Quotation Q-42.pdf", pdf)])

        with mock.patch.object(emailfile, "_open_msg", side_effect=opener):
            out, err = self._run(folder)

        self.assertEqual(ClientRequest.objects.count(), 1)
        self.assertIn("bad.msg", err)
        self.assertIn("1 failed", out)
