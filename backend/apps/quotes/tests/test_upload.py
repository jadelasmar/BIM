from unittest import mock

from django.contrib.auth.models import Group, User
from django.core.files.uploadedfile import SimpleUploadedFile

from apps.stock.services import cancel_client_request
from apps.stock.models import ClientRequest
from apps.stock.roles import prepare_bimpos_groups

from .. import emailfile
from ..models import IncomingQuotation
from . import fixtures
from .test_command import make_email
from .test_emailfile import FakeAttachment, FakeMsg
from .pdf_fixture import make_pdf
from .test_services import QuotationTestData

URL = "/api/quotes/incoming/upload/"


class UploadTests(QuotationTestData):
    def setUp(self):
        super().setUp()
        prepare_bimpos_groups()
        self.support = self._member("u-support", "IT Support")
        self.viewer = self._member("u-viewer", "Viewer")
        self.client.force_login(self.support)

    def _member(self, username, group):
        user = User.objects.create_user(username=username, password="test-pass")
        user.groups.set([Group.objects.get(name=group)])
        return user

    def _upload(self, *files):
        return self.client.post(URL, {"files": [SimpleUploadedFile(name, data) for name, data in files]})

    def test_a_dismissed_email_can_be_added_again_as_new(self):
        mail = make_email("<again@example>")
        self._upload(("q.eml", mail))
        IncomingQuotation.objects.update(status=IncomingQuotation.STATUS_DISMISSED, client_request=None)

        [row] = self._upload(("q.eml", mail)).json()["results"]
        self.assertEqual(row["outcome"], "dismissed")

        response = self.client.post(URL, {"files": [SimpleUploadedFile("q.eml", mail)], "replace_dismissed": "1"})
        [row] = response.json()["results"]
        self.assertNotIn(row["outcome"], ("dismissed", "skipped", "failed"))
        self.assertEqual(IncomingQuotation.objects.exclude(status="dismissed").count(), 1)
        self.assertEqual(IncomingQuotation.objects.count(), 1)

        # One that was not dismissed is never replaced.
        response = self.client.post(URL, {"files": [SimpleUploadedFile("q.eml", mail)], "replace_dismissed": "1"})
        self.assertEqual([row["outcome"] for row in response.json()["results"]], ["skipped"])

    def test_an_email_whose_request_was_cancelled_can_be_added_again(self):
        mail = make_email("<cancelled@example>")
        self._upload(("q.eml", mail))
        first = ClientRequest.objects.get()
        cancel_client_request(first, cancel_reason="Wrong", cancelled_by=self.support)

        [row] = self._upload(("q.eml", mail)).json()["results"]
        self.assertEqual(row["outcome"], "dismissed")
        self.assertIn("cancelled", row["message"])

        response = self.client.post(URL, {"files": [SimpleUploadedFile("q.eml", mail)], "replace_dismissed": "1"})
        [row] = response.json()["results"]
        self.assertEqual(row["outcome"], "created")
        self.assertEqual(ClientRequest.objects.count(), 2)

    def test_eml_upload_creates_the_request(self):
        response = self._upload(("q.eml", make_email("<up1@example>")))

        self.assertEqual(response.status_code, 200)
        [row] = response.json()["results"]
        request = ClientRequest.objects.get()
        self.assertEqual(
            (row["file"], row["outcome"], row["request_number"]), ("q.eml", "created", request.request_number)
        )
        self.assertEqual(row["quotation"], IncomingQuotation.objects.get().pk)
        self.assertTrue(row["message"])

    def test_msg_upload_goes_through_the_msg_reader(self):
        pdf = make_pdf(fixtures.SECTIONED_TABLE.strip().split("\n"))
        fake = FakeMsg(attachments=[FakeAttachment("Quotation 42.pdf", pdf)])
        with mock.patch.object(emailfile, "_open_msg", return_value=fake):
            response = self._upload(("mail.msg", b"x"))

        [row] = response.json()["results"]
        self.assertEqual(row["outcome"], "created")
        self.assertEqual(ClientRequest.objects.get().client, self.acme)

    def test_a_second_upload_of_the_same_email_is_skipped(self):
        self._upload(("q.eml", make_email("<up2@example>")))
        [row] = self._upload(("q.eml", make_email("<up2@example>"))).json()["results"]
        self.assertEqual(row["outcome"], "skipped")
        self.assertEqual(ClientRequest.objects.count(), 1)

    def test_unmatched_quotation_waits_for_review(self):
        self.acme.delete()
        [row] = self._upload(("q.eml", make_email("<up3@example>"))).json()["results"]
        self.assertEqual(row["outcome"], "pending")
        self.assertIsNone(row["request_number"])
        self.assertIsNotNone(row["quotation"])

    def test_ignored_and_failed_files_never_break_the_request(self):
        response = self._upload(
            ("notes.txt", b"hello"),
            ("none.eml", make_email("<up4@example>", attachments=())),
            ("junk.msg", b"not an ole file"),
            ("big.eml", b"0" * (emailfile.MAX_EMAIL_FILE_BYTES + 1)),
        )
        self.assertEqual(response.status_code, 200)
        outcomes = {row["file"]: row["outcome"] for row in response.json()["results"]}
        self.assertEqual(
            outcomes, {"notes.txt": "ignored", "none.eml": "ignored", "junk.msg": "failed", "big.eml": "failed"}
        )
        self.assertEqual(IncomingQuotation.objects.count(), 0)

    def test_nothing_is_stored(self):
        with mock.patch("django.core.files.storage.FileSystemStorage.save") as save:
            self._upload(("q.eml", make_email("<up5@example>")))
        save.assert_not_called()

    def test_viewers_cannot_upload(self):
        self.client.force_login(self.viewer)
        self.assertEqual(self._upload(("q.eml", make_email("<up6@example>"))).status_code, 403)
        self.assertEqual(IncomingQuotation.objects.count(), 0)

    def test_anonymous_and_empty_and_too_many_files(self):
        self.assertEqual(self._upload().status_code, 400)
        files = [(f"{i}.txt", b"x") for i in range(21)]
        self.assertEqual(self._upload(*files).status_code, 400)
        self.client.logout()
        self.assertIn(self._upload(("a.eml", b"x")).status_code, (401, 403))

    def test_two_pdfs_with_one_name_and_a_broken_sibling_all_survive(self):
        mail = make_email(
            "<up9@example>",
            attachments=(("document.pdf", fixtures.SECTIONED_TABLE), ("document.pdf", fixtures.QTY_FIRST)),
        )
        self._upload(("q.eml", mail))
        self.assertEqual(IncomingQuotation.objects.count(), 2)
        IncomingQuotation.objects.all().delete()
        with mock.patch("apps.quotes.importer.extract_pdf_text", side_effect=AttributeError):
            [row, _other] = self._upload(("q.eml", mail)).json()["results"]
        self.assertEqual(row["outcome"], "pending")
