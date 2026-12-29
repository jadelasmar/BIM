from django.contrib.auth.models import Group, Permission, User

from apps.core.dashboard import build_dashboard
from apps.stock.models import ClientRequest, RecordChange
from apps.stock.roles import prepare_bimpos_groups
from apps.stock.selectors import global_search

from ..models import IncomingQuotation
from . import fixtures
from .test_services import QuotationTestData

LIST = "/api/quotes/incoming/"


class IncomingQuotationApiTests(QuotationTestData):
    def setUp(self):
        super().setUp()
        prepare_bimpos_groups()
        _outcome, self.quotation = self._import(fixtures.QTY_FIRST)
        self.support = self._member("q-support", "IT Support")
        self.viewer = self._member("q-viewer", "Viewer")

    def _member(self, username, group):
        user = User.objects.create_user(username=username, password="test-pass")
        user.groups.set([Group.objects.get(name=group)])
        return user

    def _no_groups(self, username):
        # New users join Viewer by default.
        user = User.objects.create_user(username=username, password="test-pass")
        user.groups.clear()
        return User.objects.get(pk=user.pk)

    def _post(self, url, data):
        return self.client.post(url, data, content_type="application/json")

    def _create_url(self):
        return f"{LIST}{self.quotation.pk}/create-request/"

    def test_roles_grant_review_to_support_view_to_viewer_and_delete_to_nobody(self):
        codenames = lambda name: set(
            Permission.objects.filter(group__name=name, content_type__app_label="bim_quotes").values_list(
                "codename", flat=True
            )
        )
        self.assertLessEqual({"view_incomingquotation", "change_incomingquotation"}, codenames("Administrator"))
        self.assertLessEqual({"view_incomingquotation", "change_incomingquotation"}, codenames("IT Support"))
        self.assertEqual(codenames("Viewer"), {"view_incomingquotation"})
        for name in ("Administrator", "IT Support", "Viewer"):
            self.assertNotIn("delete_incomingquotation", codenames(name))

    def test_list_shows_pending_by_default_without_prices(self):
        self.client.force_login(self.viewer)
        response = self.client.get(LIST)

        self.assertEqual(response.status_code, 200)
        [row] = response.json()
        self.assertEqual((row["quote_number"], row["client"], row["client_label"]), ("7781", self.beta.pk, "Beta Cafe"))
        self.assertEqual([line["description"] for line in row["lines"]], ["Epson TM-T20III Receipt Printer", "Cash Drawer 410"])
        self.assertNotIn("180", response.content.decode())
        self.assertEqual(self.client.get(f"{LIST}?status=approved").json(), [])
        self.assertEqual(len(self.client.get(f"{LIST}?status=all&q=7781").json()), 1)
        self.assertEqual(self.client.get(f"{LIST}?status=bogus").json(), [])

    def test_no_view_permission_no_list(self):
        self.client.force_login(self._no_groups("nobody"))
        self.assertEqual(self.client.get(LIST).status_code, 403)

    def test_viewer_cannot_create_or_dismiss(self):
        self.client.force_login(self.viewer)
        body = {"client": self.beta.pk, "line_inputs": [{"product": self.ds22.pk, "quantity": 1}]}
        self.assertEqual(self._post(self._create_url(), body).status_code, 403)
        self.assertEqual(self._post(f"{LIST}{self.quotation.pk}/dismiss/", {}).status_code, 403)
        self.quotation.refresh_from_db()
        self.assertEqual(self.quotation.status, "pending")

    def test_support_creates_the_request_from_the_review(self):
        self.client.force_login(self.support)
        response = self._post(
            self._create_url(),
            {"client": self.beta.pk, "line_inputs": [{"product": self.ds22.pk, "quantity": 2}]},
        )

        self.assertEqual(response.status_code, 201, response.content)
        request = ClientRequest.objects.get()
        self.assertEqual(response.json()["client_request"]["request_number"], request.request_number)
        self.assertEqual((request.status, request.client, request.created_by), ("requested", self.beta, self.support))
        self.assertEqual(response.json()["quotation"]["status"], "approved")
        self.assertTrue(RecordChange.objects.filter(record_id=request.pk, field_label="Source").exists())

        again = self._post(self._create_url(), {"client": self.beta.pk, "line_inputs": [{"product": self.ds22.pk, "quantity": 1}]})
        self.assertEqual(again.status_code, 400)
        self.assertEqual(ClientRequest.objects.count(), 1)

    def test_create_needs_a_product_line(self):
        self.client.force_login(self.support)
        response = self._post(self._create_url(), {"client": self.beta.pk, "line_inputs": []})
        self.assertEqual(response.status_code, 400)
        self.assertFalse(ClientRequest.objects.exists())

    def test_support_dismisses(self):
        self.client.force_login(self.support)
        response = self._post(f"{LIST}{self.quotation.pk}/dismiss/", {"reason": "Duplicate of a typed request"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["status"], "dismissed")
        self.assertEqual(self._post(f"{LIST}{self.quotation.pk}/dismiss/", {}).status_code, 400)

    def test_global_search_and_command_center(self):
        search = global_search(self.viewer, "7781")
        group = next(group for group in search if group["key"] == "incoming_quotations")
        self.assertEqual(group["results"][0]["title"], "7781")
        self.assertIn("/operations/incoming-quotations/?status=pending", group["results"][0]["href"])
        self.assertFalse(
            [g for g in global_search(self._no_groups("plain"), "7781") if g["key"] == "incoming_quotations"]
        )

        rows = [row for row in build_dashboard(self.viewer)["attention"] if row["key"] == "incoming_quotations_pending"]
        self.assertEqual(
            [(row["count"], row["module"], row["href"]) for row in rows],
            [(1, "operations", "/operations/incoming-quotations/")],
        )
        IncomingQuotation.objects.update(status="dismissed")
        self.assertFalse([row for row in build_dashboard(self.viewer)["attention"] if row["key"] == "incoming_quotations_pending"])

    def test_sidebar_lists_the_page_only_for_users_who_may_view_it(self):
        def nav(user):
            self.client.force_login(user)
            data = self.client.get("/operations/incoming-quotations/").context["initial_data"]
            return {item["name"]: item for item in data["navigation"]["primary"]}

        items = nav(self.viewer)
        self.assertEqual(
            (items["Incoming Quotations"]["href"], items["Incoming Quotations"]["active"]),
            ("/operations/incoming-quotations/", True),
        )
        self.assertFalse(items["Operations"]["active"])
        self.assertNotIn("Incoming Quotations", nav(self._no_groups("no-nav")))

    def test_the_page_renders_with_its_permission_flags(self):
        self.client.force_login(self.support)
        response = self.client.get("/operations/incoming-quotations/")
        self.assertEqual(response.status_code, 200)
        data = response.context["initial_data"]
        self.assertTrue(data["permissions"]["canReviewIncomingQuotations"])
        self.assertEqual(data["routes"]["incomingQuotations"], "/operations/incoming-quotations/")
        self.client.force_login(self.viewer)
        data = self.client.get("/operations/incoming-quotations/").context["initial_data"]
        self.assertTrue(data["permissions"]["canViewIncomingQuotations"])
        self.assertFalse(data["permissions"]["canReviewIncomingQuotations"])
