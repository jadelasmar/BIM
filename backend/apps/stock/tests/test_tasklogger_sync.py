"""The Tasklogger client sync: model fields, the HTTP client, the sync rules, the API."""

from django.contrib.auth.models import Group
from django.test import TestCase

from ..models import Client
from ..roles import prepare_bimpos_groups
from ..services import merge_clients
from .helpers import StaffStockTestMixin


class TaskloggerFieldsTests(StaffStockTestMixin, TestCase):
    def test_fields_default_empty(self):
        client = Client.objects.create(name="Acme")
        self.assertIsNone(client.tasklogger_id)
        self.assertEqual(client.tasklogger_name, "")

    def test_merge_hands_tasklogger_id_to_kept_client(self):
        source = Client.objects.create(name="Old", tasklogger_id=9278, tasklogger_name="***Old")
        target = Client.objects.create(name="New")
        merge_clients(source, target)
        source.refresh_from_db()
        target.refresh_from_db()
        self.assertEqual(target.tasklogger_id, 9278)
        self.assertEqual(target.tasklogger_name, "***Old")
        self.assertIsNone(source.tasklogger_id)
        self.assertEqual(source.tasklogger_name, "")

    def test_merge_keeps_target_tasklogger_id(self):
        source = Client.objects.create(name="Old", tasklogger_id=1, tasklogger_name="Old")
        target = Client.objects.create(name="New", tasklogger_id=2, tasklogger_name="New")
        merge_clients(source, target)
        source.refresh_from_db()
        target.refresh_from_db()
        self.assertEqual(target.tasklogger_id, 2)
        self.assertEqual(target.tasklogger_name, "New")
        self.assertIsNone(source.tasklogger_id)

    def test_admin_and_it_support_get_sync_clients(self):
        prepare_bimpos_groups()
        codename = "sync_clients"
        self.assertTrue(Group.objects.get(name="Administrator").permissions.filter(codename=codename).exists())
        self.assertTrue(Group.objects.get(name="IT Support").permissions.filter(codename=codename).exists())
        self.assertFalse(Group.objects.get(name="Viewer").permissions.filter(codename=codename).exists())


import io
import json
from unittest import mock

from django.test import override_settings


def company(pk, client_id, name, closed=0, black=0):
    """A company as Tasklogger sends it, with fields the sync must drop."""
    return {
        "id": pk, "client_id": client_id, "business_name": name, "is_closed": closed,
        "is_black_listed": black, "company_phones": [{"phone": "1"}], "company_contacts": [{"name": "x"}],
        "vendor": "BIM POS LB",
    }


# ---- the sync rules ----------------------------------------------------------

from .. import tasklogger_sync
from ..models import RecordChange
from ..tasklogger_sync import apply_sync, clean_name, plan_sync, run_sync


def row(pk, code, name, closed=False, black=False):
    """A company as the browser extension sends it."""
    return {"id": pk, "client_id": code, "business_name": name, "is_closed": closed, "is_black_listed": black}


class CleanNameTests(TestCase):
    def test_strips_the_silverlight_stars_and_spaces(self):
        self.assertEqual(clean_name("***Aal   Yamin "), "Aal Yamin")
        self.assertEqual(clean_name("*** Bean Avenue"), "Bean Avenue")
        self.assertEqual(clean_name("Plain Name"), "Plain Name")
        self.assertEqual(clean_name("***"), "")


class TaskloggerSyncTests(StaffStockTestMixin, TestCase):
    def _sync(self, *rows):
        return run_sync(list(rows), self.user)

    def _reload(self, client):
        client.refresh_from_db()
        return client

    def test_first_sync_stores_ids_and_flags_without_renaming(self):
        client = Client.objects.create(name="Aal Yamin - Mini Market", client_code="AAL237")
        summary = self._sync(row(9278, "AAL237", "***Aal Yamin"))
        client = self._reload(client)
        self.assertEqual(client.name, "Aal Yamin - Mini Market")
        self.assertEqual((client.tasklogger_id, client.tasklogger_name), (9278, "***Aal Yamin"))
        self.assertTrue(client.is_silverlight)
        self.assertEqual(summary["linked"], 1)
        self.assertEqual(summary["created"], 0)

    def test_client_id_change_follows_tasklogger(self):
        client = Client.objects.create(name="Aal", client_code="AAL237", tasklogger_id=9278, tasklogger_name="Aal")
        summary = self._sync(row(9278, "AAL999", "Aal"))
        self.assertEqual(self._reload(client).client_code, "AAL999")
        self.assertEqual(summary["client_id_changed"], [{"name": "Aal", "from": "AAL237", "to": "AAL999"}])
        self.assertEqual(summary["updated"], 1)

    def test_name_changes_only_when_tasklogger_name_changed(self):
        kept = Client.objects.create(name="Hand Edited", client_code="K1", tasklogger_id=1, tasklogger_name="Same")
        moved = Client.objects.create(name="Old Name", client_code="M1", tasklogger_id=2, tasklogger_name="Old Name")
        summary = self._sync(row(1, "K1", "Same"), row(2, "M1", "***New Name"))
        self.assertEqual(self._reload(kept).name, "Hand Edited")
        moved = self._reload(moved)
        self.assertEqual((moved.name, moved.tasklogger_name), ("New Name", "***New Name"))
        self.assertTrue(moved.is_silverlight)
        self.assertEqual(summary["renamed"], [{"from": "Old Name", "to": "New Name"}])

    def test_flags_follow_both_ways(self):
        client = Client.objects.create(
            name="Acme", client_code="A1", tasklogger_id=5, tasklogger_name="Acme", is_closed=True, is_blacklisted=False
        )
        self._sync(row(5, "A1", "Acme", closed=False, black=True))
        client = self._reload(client)
        self.assertFalse(client.is_closed)
        self.assertTrue(client.is_blacklisted)

    def test_new_company_created_with_empty_group(self):
        summary = self._sync(row(7, "NEW001", "***Fresh Cafe", closed=True))
        client = Client.objects.get(tasklogger_id=7)
        self.assertEqual(
            (client.name, client.client_code, client.group, client.tasklogger_name),
            ("Fresh Cafe", "NEW001", "", "***Fresh Cafe"),
        )
        self.assertTrue(client.is_silverlight)
        self.assertTrue(client.is_closed)
        self.assertEqual(summary["created"], 1)
        self.assertEqual(summary["created_names"], ["Fresh Cafe"])

    def test_name_clash_appends_client_id(self):
        Client.objects.create(name="Dupe Name")
        self._sync(row(8, "DUP1", "Dupe Name"))
        self.assertEqual(Client.objects.get(tasklogger_id=8).name, "Dupe Name (DUP1)")

    def test_client_id_owned_by_another_client_is_listed_not_created(self):
        Client.objects.create(name="Owner", client_code="TAKEN", tasklogger_id=1, tasklogger_name="Owner")
        summary = self._sync(row(1, "TAKEN", "Owner"), row(2, "taken", "Someone Else"))
        self.assertFalse(Client.objects.filter(tasklogger_id=2).exists())
        self.assertEqual(len(summary["conflicts"]), 1)
        self.assertIn("belongs to Owner", summary["conflicts"][0])

    def test_client_id_change_onto_another_clients_id_is_not_applied(self):
        Client.objects.create(name="One", client_code="ONE", tasklogger_id=1, tasklogger_name="One")
        two = Client.objects.create(name="Two", client_code="TWO", tasklogger_id=2, tasklogger_name="Two")
        summary = self._sync(row(1, "ONE", "One"), row(2, "ONE", "Two"))
        self.assertEqual(self._reload(two).client_code, "TWO")
        self.assertEqual(len(summary["conflicts"]), 1)

    def test_too_long_name_or_client_id_is_listed(self):
        summary = self._sync(row(1, "X" * 31, "Fine"), row(2, "OK2", "N" * 151))
        self.assertEqual(Client.objects.filter(tasklogger_id__in=(1, 2)).count(), 0)
        self.assertEqual(len(summary["conflicts"]), 2)

    def test_only_stars_name_is_skipped(self):
        summary = self._sync(row(1, "AAA", "***"), row(2, "BBB", ""))
        self.assertEqual(Client.objects.count(), 0)
        self.assertEqual(len(summary["skipped"]), 2)

    def test_blank_client_id_creates_client_without_code(self):
        self._sync(row(3, "", "No Code Cafe"))
        client = Client.objects.get(tasklogger_id=3)
        self.assertEqual(client.client_code, "")

    def test_inactive_client_holding_the_code_is_not_matched(self):
        inactive = Client.objects.create(name="Merged Away", client_code="OLD1", isactive=False)
        summary = self._sync(row(4, "OLD1", "Merged Away"))
        inactive = self._reload(inactive)
        self.assertIsNone(inactive.tasklogger_id)
        self.assertFalse(Client.objects.filter(tasklogger_id=4).exists())
        self.assertEqual(len(summary["conflicts"]), 1)

    def test_missing_clients_listed_not_changed(self):
        gone = Client.objects.create(name="Gone Co", client_code="G1", tasklogger_id=99, tasklogger_name="Gone Co")
        summary = self._sync(row(1, "A1", "Present"))
        self.assertEqual(summary["missing"], ["Gone Co"])
        self.assertTrue(self._reload(gone).isactive)

    def test_second_run_changes_nothing(self):
        Client.objects.create(name="Aal Yamin - Mini", client_code="AAL237")
        rows = [row(9278, "AAL237", "***Aal Yamin"), row(7, "NEW001", "Fresh"), row(8, "NEW002", "Closed Co", closed=True)]
        self._sync(*rows)
        count, changes = Client.objects.count(), RecordChange.objects.count()
        summary = self._sync(*rows)
        self.assertEqual((summary["created"], summary["updated"], summary["linked"]), (0, 0, 0))
        self.assertEqual(summary["unchanged"], 3)
        self.assertEqual((Client.objects.count(), RecordChange.objects.count()), (count, changes))

    def test_changes_are_logged_in_record_history_for_the_user(self):
        client = Client.objects.create(name="Acme", client_code="A1", tasklogger_id=5, tasklogger_name="Acme")
        self._sync(row(5, "A1", "Acme", closed=True))
        logged = RecordChange.objects.get(record_type="client", record_id=client.pk, field_label="Closed")
        self.assertEqual(logged.changed_by, self.user)
        self.assertEqual(logged.new_value, "True")

    def test_failure_while_applying_changes_nothing(self):
        first = Client.objects.create(name="First", client_code="F1", tasklogger_id=1, tasklogger_name="First")
        second = Client.objects.create(name="Second", client_code="S1", tasklogger_id=2, tasklogger_name="Second")
        real = tasklogger_sync.update_client
        calls = []

        def flaky(client, changed_by=None, **changes):
            calls.append(client.pk)
            if len(calls) == 2:
                raise RuntimeError("boom")
            return real(client, changed_by=changed_by, **changes)

        with mock.patch.object(tasklogger_sync, "update_client", side_effect=flaky):
            with self.assertRaises(RuntimeError):
                self._sync(row(1, "F1", "First", closed=True), row(2, "S1", "Second", closed=True))
        self.assertFalse(self._reload(first).is_closed)
        self.assertFalse(self._reload(second).is_closed)


# ---- the endpoint ------------------------------------------------------------

from django.contrib.auth.models import User

SYNC_URL = "/api/stock/clients/tasklogger-sync/"


class TaskloggerSyncApiTests(StaffStockTestMixin, TestCase):
    def setUp(self):
        super().setUp()
        self.support = User.objects.create_user(username="sync-support", password="x")
        self.support.groups.set([Group.objects.get(name="IT Support")])
        self.viewer = User.objects.create_user(username="sync-viewer", password="x")
        self.viewer.groups.set([Group.objects.get(name="Viewer")])

    def _post(self, rows=None):
        return self.client.post(SYNC_URL, {"companies": rows or []}, content_type="application/json")

    def test_sync_requires_permission(self):
        self.client.force_login(self.viewer)
        response = self._post([row(1, "A1", "Acme")])
        self.assertEqual(response.status_code, 403)
        self.assertEqual(Client.objects.count(), 0)

    def test_anonymous_is_refused(self):
        self.assertIn(self._post([row(1, "A1", "Acme")]).status_code, (401, 403))
        self.assertEqual(Client.objects.count(), 0)

    def test_sync_returns_summary_and_changes_clients(self):
        self.client.force_login(self.support)
        response = self._post([row(1, "A1", "Acme", closed=True)])
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["created"], 1)
        self.assertEqual(body["created_names"], ["Acme"])
        self.assertTrue(Client.objects.get(tasklogger_id=1).is_closed)

    def test_a_body_without_companies_is_refused_and_changes_nothing(self):
        self.client.force_login(self.support)
        response = self.client.post(SYNC_URL, {}, content_type="application/json")
        self.assertEqual(response.status_code, 400)
        self.assertEqual(Client.objects.count(), 0)

    def test_get_is_not_allowed(self):
        self.client.force_login(self.support)
        self.assertEqual(self.client.get(SYNC_URL).status_code, 405)

    def test_page_data_carries_flag_and_path(self):
        self.client.force_login(self.support)
        page = self.client.get("/clients/").content.decode()
        self.assertIn("canSyncClients", page)
        self.assertIn("/api/stock/clients/tasklogger-sync/", page)


class TaskloggerSyncPanelSourceTests(TestCase):
    def test_clients_page_has_the_sync_button(self):
        from .helpers import react_declarations

        panel = react_declarations("TaskloggerSyncPanel")
        self.assertIn("canSyncClients", panel)
        self.assertIn("clientTaskloggerSync", panel)
        self.assertIn("sendClientRequest", panel)  # sends the CSRF token
        self.assertIn("Update from Tasklogger", panel)
        self.assertIn("parseCompaniesFile", panel)
        self.assertIn("taskloggerExportBookmark(window.location.origin)", panel)
        self.assertIn("TaskloggerSyncPanel", react_declarations("MasterDataListPage"))


# ---- fixes from the final review ----------------------------------------------

class TaskloggerSyncReviewFixTests(StaffStockTestMixin, TestCase):
    def _sync(self, *rows):
        return run_sync(list(rows), self.user)

    def test_two_new_companies_with_one_client_id_do_not_break_the_sync(self):
        summary = self._sync(row(1, "C1", "First"), row(2, "C1", "Second"))
        self.assertEqual(Client.objects.filter(tasklogger_id__in=(1, 2)).count(), 1)
        self.assertEqual(Client.objects.get(client_code="C1").name, "First")
        self.assertEqual(len(summary["conflicts"]), 1)

    def test_one_new_company_twice_in_the_feed_is_created_once(self):
        summary = self._sync(row(1, "C1", "First"), row(1, "C1", "First"))
        self.assertEqual(Client.objects.filter(tasklogger_id=1).count(), 1)
        self.assertEqual(summary["created"], 1)

    def test_two_companies_sharing_an_unlinked_clients_id_link_it_once(self):
        client = Client.objects.create(name="Old Hand Made", client_code="C1")
        summary = self._sync(row(1, "C1", "Open One"), row(2, "C1", "Closed Dupe", closed=True))
        client.refresh_from_db()
        self.assertEqual(client.tasklogger_id, 1)
        self.assertFalse(client.is_closed)
        self.assertEqual(summary["linked"], 1)
        self.assertEqual(len(summary["conflicts"]), 1)

    def test_refused_rename_is_tried_again_next_time(self):
        Client.objects.create(name="Taken Name", client_code="T1")
        client = Client.objects.create(name="Old", client_code="M1", tasklogger_id=2, tasklogger_name="Old")
        Client.objects.create(name="Taken Name (M1)", client_code="T2")
        first = self._sync(row(2, "M1", "Taken Name"))
        client.refresh_from_db()
        self.assertEqual(client.name, "Old")
        self.assertEqual(client.tasklogger_name, "Old")  # not advanced: the rename was refused
        self.assertEqual(len(first["conflicts"]), 1)
        Client.objects.filter(name="Taken Name (M1)").delete()
        self._sync(row(2, "M1", "Taken Name"))
        client.refresh_from_db()
        self.assertEqual(client.name, "Taken Name (M1)")


# ---- importing the companies file (made in the user's own browser) -------------

from ..tasklogger_sync import CompaniesFileError, parse_companies


class CompaniesFileTests(StaffStockTestMixin, TestCase):
    def setUp(self):
        super().setUp()
        self.support = User.objects.create_user(username="file-support", password="x")
        self.support.groups.set([Group.objects.get(name="IT Support")])
        self.client.force_login(self.support)

    def _upload(self, payload):
        return self.client.post(SYNC_URL, payload, content_type="application/json")

    def test_parse_keeps_only_the_five_fields_and_cleans_types(self):
        rows = parse_companies([{**company(5, " AB1 ", " Name "), "is_closed": 1}])
        self.assertEqual(
            rows, [{"id": 5, "client_id": "AB1", "business_name": "Name", "is_closed": True, "is_black_listed": False}]
        )

    def test_parse_refuses_bad_files(self):
        for bad in (
            {"id": 1},  # not a list
            [],  # nothing in it
            [{"client_id": "A"}],  # no id
            [{"id": "x", "client_id": "A", "business_name": "N"}],
            [{"id": True, "client_id": "A", "business_name": "N"}],
            ["text"],
            [row(i, "C", "N") for i in range(1, 20002)],
        ):
            with self.assertRaises(CompaniesFileError):
                parse_companies(bad)

    def test_upload_applies(self):
        response = self._upload({"companies": [company(1, "A1", "***Acme", closed=1)]})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["created"], 1)
        client = Client.objects.get(tasklogger_id=1)
        self.assertEqual((client.name, client.is_closed, client.is_silverlight), ("Acme", True, True))

    def test_bad_upload_is_a_400_and_changes_nothing(self):
        for payload in ({"companies": "nope"}, {"companies": [{"id": "x"}]}, {"companies": []}):
            response = self._upload(payload)
            self.assertEqual(response.status_code, 400)
            self.assertIn("detail", response.json())
        self.assertEqual(Client.objects.count(), 0)

    def test_a_company_repeated_in_the_file_is_created_once(self):
        # Companies added to Tasklogger while the pages are being read can appear twice.
        response = self._upload({"companies": [company(9, "", "Twin"), company(9, "", "Twin")]})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(Client.objects.filter(tasklogger_id=9).count(), 1)


class TaskloggerExtensionTests(TestCase):
    """The browser extension that makes Update from Tasklogger one click (tools/tasklogger-extension)."""

    def _folder(self):
        from .helpers import PROJECT_ROOT

        return PROJECT_ROOT / "tools" / "tasklogger-extension"

    def test_manifest_runs_only_on_tasklogger_and_asks_for_no_permissions(self):
        manifest = json.loads((self._folder() / "manifest.json").read_text(encoding="utf-8"))
        self.assertEqual(manifest["manifest_version"], 3)
        self.assertEqual([m for block in manifest["content_scripts"] for m in block["matches"]], ["https://tasklogger.io/*"])
        self.assertNotIn("permissions", manifest)
        self.assertNotIn("host_permissions", manifest)

    def test_content_script_acts_only_in_the_tab_bim_opened_and_keeps_five_fields(self):
        source = (self._folder() / "content.js").read_text(encoding="utf-8")
        self.assertIn("bim-sync", source)
        self.assertIn("window.opener", source)
        self.assertIn("bimpos.lb", source)
        for field in ("id:", "client_id:", "business_name:", "is_closed:", "is_black_listed:"):
            self.assertIn(field, source)
        for forbidden in ("password", "phone", "contact", "localStorage", "document.cookie"):
            self.assertNotIn(forbidden, source.lower().replace("company_contacts", ""))

    def test_extension_replies_only_to_listed_bim_addresses_and_checks_before_reading(self):
        # A web page could open Tasklogger in a tab named "bim-sync|<its own address>"; the extension
        # runs by itself, so it must refuse any address that is not listed, before it fetches anything.
        source = (self._folder() / "content.js").read_text(encoding="utf-8")
        self.assertIn("ALLOWED_BIM_ORIGINS", source)
        self.assertNotIn("reply[1]);", source.split("ALLOWED_BIM_ORIGINS.has")[0])
        self.assertLess(source.index("ALLOWED_BIM_ORIGINS.has"), source.index("fetch("))
        self.assertNotIn('"*"', source)
        for address in ("http://127.0.0.1:8001", "http://10.10.20.20:8000", "http://10.10.20.20"):
            self.assertIn('"' + address + '"', source)

    def test_panel_opens_tasklogger_and_listens_for_the_answer(self):
        from .helpers import react_declarations

        panel = react_declarations("TaskloggerSyncPanel")
        self.assertIn("readTaskloggerMessage", panel)
        self.assertIn("bimSyncWindowName", panel)
        self.assertIn("window.open", panel)


class OpenerPolicyTests(TestCase):
    def test_bim_pages_let_a_tab_they_open_answer_them(self):
        # Django's default "same-origin" cuts the link to every other site's tab BIM opens, so the
        # Tasklogger tab could not send the companies back. "same-origin-allow-popups" keeps it.
        response = self.client.get("/accounts/login/")
        self.assertEqual(response["Cross-Origin-Opener-Policy"], "same-origin-allow-popups")
