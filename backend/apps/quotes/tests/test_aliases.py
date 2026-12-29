from django.contrib.auth.models import Group, User

from apps.stock.models import Client, ClientRequest, Product
from apps.stock.roles import prepare_bimpos_groups

from ..matching import match_client, match_product
from ..models import IncomingQuotation, QuotationAlias
from ..services import import_quotation
from . import fixtures
from .test_services import QuotationTestData

LIST = "/api/quotes/incoming/"


class AliasMatchingTests(QuotationTestData):
    def test_client_alias_wins_over_the_other_rules(self):
        QuotationAlias.objects.create(kind="client", text="makhlouf", client=self.beta)
        self.assertEqual(match_client("  MAKHLOUF "), self.beta)

    def test_alias_of_an_inactive_client_is_ignored(self):
        QuotationAlias.objects.create(kind="client", text="makhlouf", client=self.beta)
        self.beta.isactive = False
        self.beta.save()
        self.assertIsNone(match_client("Makhlouf"))

    def test_client_found_by_name_in_the_subject(self):
        self.assertEqual(match_client("Unknown", subject="Proposal for Beta Cafe - POS"), self.beta)
        self.assertIsNone(match_client("Unknown", subject="Proposal for Somebody Else"))

    def test_short_names_and_partial_words_do_not_match_the_subject(self):
        Client.objects.create(name="Joe")
        Client.objects.create(name="Beta")
        self.assertIsNone(match_client("Unknown", subject="Joe and the Betamax order"))

    def test_the_company_in_the_subject_wins_over_the_printed_name(self):
        # The printed name can be a contact person who is also a client.
        self.assertEqual(match_client("Acme Restaurants", subject="Quotation for Beta Cafe"), self.beta)
        QuotationAlias.objects.create(kind="client", text="georges", client=self.acme)
        self.assertEqual(match_client("Georges", subject="Quotation for Beta Cafe"), self.beta)

    def test_two_clients_in_the_subject_stay_unmatched(self):
        self.assertIsNone(match_client("Unknown", subject="Acme Restaurants and Beta Cafe"))

    def test_product_alias_wins(self):
        QuotationAlias.objects.create(kind="product", text="cash drawer 410", product=self.t2)
        self.assertEqual(match_product("Cash  Drawer 410"), self.t2)

    def test_unknown_wording_stays_unmatched(self):
        self.assertIsNone(match_product("Cash Drawer 410"))

    def test_alias_text_is_unique_per_kind(self):
        from django.db import IntegrityError, transaction

        QuotationAlias.objects.create(kind="client", text="x", client=self.beta)
        with self.assertRaises(IntegrityError), transaction.atomic():
            QuotationAlias.objects.create(kind="client", text="x", client=self.acme)
        QuotationAlias.objects.create(kind="product", text="x", product=self.t2)

    def test_import_uses_the_subject_for_the_client(self):
        text = fixtures.QTY_FIRST.replace("Beta Cafe", "Totally Other Name").replace("beta@cafe.example", "")
        text = text.replace("Mobile: 03-555 777", "")
        outcome, quotation = self._import(text, subject="Quote for Beta Cafe")
        self.assertEqual(quotation.client, self.beta)


class RememberOnCreateTests(QuotationTestData):
    def setUp(self):
        super().setUp()
        prepare_bimpos_groups()
        self.support = User.objects.create_user(username="r-support", password="test-pass")
        self.support.groups.set([Group.objects.get(name="IT Support")])
        self.client.force_login(self.support)
        self.text = fixtures.QTY_FIRST.replace("Beta Cafe", "Mini Market Makhlouf").replace(
            "Mobile: 03-555 777", ""
        ).replace("beta@cafe.example", "")

    def _create(self, quotation, body):
        return self.client.post(f"{LIST}{quotation.pk}/create-request/", body, content_type="application/json")

    def test_reviewer_choices_are_remembered_and_used_next_time(self):
        _outcome, quotation = self._import(self.text, subject="Proposal for Makhlouf")
        self.assertIsNone(quotation.client)
        descriptions = [line["description"] for line in quotation.lines]
        response = self._create(
            quotation,
            {
                "client": self.beta.pk,
                "line_inputs": [
                    {"product": self.t2.pk, "quantity": 1, "description": descriptions[0]},
                    {"product": self.ds22.pk, "quantity": 2, "description": descriptions[1]},
                ],
            },
        )
        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(
            QuotationAlias.objects.get(kind="client", text="mini market makhlouf").client, self.beta
        )
        self.assertEqual(
            QuotationAlias.objects.get(kind="product", text="cash drawer 410").product, self.ds22
        )
        # The subject-derived alias: the chosen client differed from the auto-match (none).
        self.assertEqual(QuotationAlias.objects.get(kind="client", text="proposal for makhlouf").client, self.beta)

        # The first order is out of the way, so the second is not the same job.
        ClientRequest.objects.update(status=ClientRequest.STATUS_CANCELLED)
        outcome, second = self._import(self.text.replace("7781", "7782"), message_id="<m2@example>",
                                       attachment_name="Quotation Q-43.pdf", subject="Another subject")
        self.assertEqual(second.client, self.beta)
        self.assertEqual([line["product"] for line in second.lines], [self.t2.pk, self.ds22.pk])
        self.assertEqual(outcome, "created")

    def test_an_existing_alias_is_updated_not_duplicated(self):
        QuotationAlias.objects.create(kind="client", text="mini market makhlouf", client=self.acme)
        _outcome, quotation = self._import(self.text)
        # Alias already pointed at Acme, so the import matched Acme and created a request.
        self.assertEqual(quotation.client, self.acme)

    def test_update_on_second_remember(self):
        QuotationAlias.objects.create(kind="client", text="mini market makhlouf", client=self.acme)
        quotation = IncomingQuotation.objects.create(
            message_id="<z>", attachment_name="z.pdf", client_name="Mini Market Makhlouf",
            lines=[{"description": "Zeta", "quantity": 1, "product": None}],
        )
        response = self._create(quotation, {"client": self.beta.pk, "line_inputs": [{"product": self.t2.pk, "quantity": 1}]})
        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(QuotationAlias.objects.filter(kind="client", text="mini market makhlouf").count(), 1)
        self.assertEqual(QuotationAlias.objects.get(kind="client", text="mini market makhlouf").client, self.beta)

    def test_lines_without_a_description_pair_by_position_only_when_counts_match(self):
        quotation = IncomingQuotation.objects.create(
            message_id="<y>", attachment_name="y.pdf", client_name="",
            lines=[{"description": "Zeta Thing", "quantity": 1, "product": None}],
        )
        response = self._create(quotation, {"client": self.beta.pk, "line_inputs": [{"product": self.t2.pk, "quantity": 1}]})
        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(QuotationAlias.objects.get(kind="product", text="zeta thing").product, self.t2)
        self.assertFalse(QuotationAlias.objects.filter(kind="client", text="").exists())


class SuggestionTests(QuotationTestData):
    def setUp(self):
        super().setUp()
        prepare_bimpos_groups()
        self.viewer = User.objects.create_user(username="s-viewer", password="test-pass")
        self.viewer.groups.set([Group.objects.get(name="Viewer")])
        self.client.force_login(self.viewer)
        Client.objects.create(name="Beta Cafe Jounieh")
        Client.objects.create(name="Zulu Hotel")

    def test_ranked_clients_and_products_per_line(self):
        quotation = IncomingQuotation.objects.create(
            message_id="<s>", attachment_name="s.pdf", client_name="Beta Caffe", subject="for Acme Restaurants",
            lines=[{"description": "Sunmi T2 terminal", "quantity": 1, "product": None},
                   {"description": "Zebra DS22 barcode scanner", "quantity": 1, "product": self.ds22.pk}],
        )
        response = self.client.get(f"{LIST}{quotation.pk}/suggestions/")

        self.assertEqual(response.status_code, 200)
        data = response.json()
        names = [row["name"] for row in data["client"]]
        self.assertIn("Beta Cafe", names[:2])
        self.assertIn("Acme Restaurants", names[:3])
        self.assertNotIn("Zulu Hotel", names[:3])
        self.assertLessEqual(len(names), 5)
        self.assertEqual(set(data["client"][0]), {"id", "name", "score"})
        self.assertEqual([line["index"] for line in data["lines"]], [0, 1])
        self.assertEqual(data["lines"][0]["products"][0]["id"], self.t2.pk)
        self.assertEqual(data["lines"][1]["products"][0]["id"], self.ds22.pk)
        self.assertEqual(data["lines"][0]["products"][0]["label"], "Sunmi T2 Sunmi POS")

    def test_needs_view_permission_and_a_known_quotation(self):
        quotation = IncomingQuotation.objects.create(message_id="<s2>", attachment_name="s.pdf")
        self.assertEqual(self.client.get(f"{LIST}999999/suggestions/").status_code, 404)
        nobody = User.objects.create_user(username="nobody-s", password="x")
        nobody.groups.clear()
        self.client.force_login(User.objects.get(pk=nobody.pk))
        self.assertEqual(self.client.get(f"{LIST}{quotation.pk}/suggestions/").status_code, 403)


class SourceEmailTests(QuotationTestData):
    def setUp(self):
        super().setUp()
        prepare_bimpos_groups()
        user = User.objects.create_user(username="se-support", password="test-pass")
        user.groups.set([Group.objects.get(name="IT Support")])
        self.client.force_login(user)

    def test_request_shows_the_email_it_came_from(self):
        _outcome, quotation = self._import(fixtures.SECTIONED_TABLE, message_id="<se1>")
        request = quotation.client_request
        detail = self.client.get(f"/api/stock/client-requests/{request.pk}/").json()
        self.assertEqual(
            detail["source_email"], {"sender": "accounting@bimpos.example", "subject": "Quotation for Acme"}
        )
        listed = self.client.get("/api/stock/client-requests/").json()
        rows = listed["results"] if isinstance(listed, dict) else listed
        self.assertEqual(rows[0]["source_email"]["subject"], "Quotation for Acme")

    def test_a_typed_request_has_none_and_listing_costs_no_extra_query_per_row(self):
        from django.db import connection
        from django.test.utils import CaptureQueriesContext

        from apps.stock.services import create_client_request

        self._import(fixtures.SECTIONED_TABLE, message_id="<se2>")
        def count():
            with CaptureQueriesContext(connection) as ctx:
                self.client.get("/api/stock/client-requests/")
            return len([q for q in ctx.captured_queries if "bim_quotes_incomingquotation" in q["sql"]])
        before = count()
        create_client_request(lines=[{"product": self.t2, "quantity": 1}], client=self.beta)
        create_client_request(lines=[{"product": self.t2, "quantity": 1}], client=self.beta)
        self.assertEqual(count(), before)
        typed = ClientRequest.objects.exclude(quotation_number="Q-2026-0042").first()
        self.assertIsNone(self.client.get(f"/api/stock/client-requests/{typed.pk}/").json()["source_email"])
