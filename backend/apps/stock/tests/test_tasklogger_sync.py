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


# ---- the HTTP client ---------------------------------------------------------

import io
import json
import socket
from urllib.error import HTTPError, URLError
from unittest import mock

from django.test import override_settings

from .. import tasklogger_client
from ..tasklogger_client import TaskloggerError, fetch_companies

SETTINGS = dict(
    TASKLOGGER_EMAIL="me@example.com",
    TASKLOGGER_PASSWORD="s3cret-pw",
    TASKLOGGER_BRANCH_ID="bimpos.lb",
    TASKLOGGER_API_URL="https://api.example.test/api/v1",
)


def company(pk, client_id, name, closed=0, black=0):
    """A company as Tasklogger sends it, with fields the sync must drop."""
    return {
        "id": pk, "client_id": client_id, "business_name": name, "is_closed": closed,
        "is_black_listed": black, "company_phones": [{"phone": "1"}], "company_contacts": [{"name": "x"}],
        "vendor": "BIM POS LB",
    }


class FakeResponse:
    def __init__(self, payload, status=200):
        self.status = status
        self._body = json.dumps(payload).encode()

    def read(self):
        return self._body

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


class FakeOpener:
    """Stands in for urllib's opener: answers by URL, records every request."""

    def __init__(self, routes, login_status=200, fail=None):
        self.routes, self.login_status, self.fail, self.requests = routes, login_status, fail, []

    def open(self, request, timeout=None):
        url = request.full_url
        self.requests.append((request.get_method(), url, request.data))
        if self.fail:
            raise self.fail
        if url.endswith("/users/login"):
            if self.login_status != 200:
                raise HTTPError(url, self.login_status, "Unauthorized", {}, io.BytesIO(b'{"message": "bad"}'))
            return FakeResponse({"ok": True})
        for needle, payload in self.routes.items():
            if needle in url:
                return FakeResponse(payload)
        raise AssertionError(f"unexpected request {url}")


def two_page_routes(open_rows, closed_rows):
    return {
        "branches/account/bimpos.lb": {"id": 60, "account_id": "bimpos.lb"},
        "status=open&page=1": {"rows": open_rows[:1], "hasMore": len(open_rows) > 1},
        "status=open&page=2": {"rows": open_rows[1:], "hasMore": False},
        "status=closed&page=1": {"rows": closed_rows, "hasMore": False},
    }


@override_settings(**SETTINGS)
class TaskloggerClientTests(TestCase):
    def _fetch(self, opener):
        with mock.patch.object(tasklogger_client, "_build_opener", return_value=opener):
            return fetch_companies()

    def test_fetch_walks_all_pages_open_and_closed_and_keeps_five_fields(self):
        rows = self._fetch(
            FakeOpener(two_page_routes([company(1, "AAA111", "One"), company(2, "BBB222", "Two")], [company(3, "CCC333", "Three", closed=1)]))
        )
        self.assertEqual([row["id"] for row in rows], [1, 2, 3])
        self.assertEqual(
            set(rows[0]), {"id", "client_id", "business_name", "is_closed", "is_black_listed"}
        )
        self.assertIs(rows[2]["is_closed"], True)
        self.assertIs(rows[0]["is_closed"], False)

    def test_logs_in_with_branch_lookup_id_and_asks_for_that_branch_only(self):
        opener = FakeOpener(two_page_routes([company(1, "AAA111", "One")], []))
        self._fetch(opener)
        login = next(r for r in opener.requests if r[1].endswith("/users/login"))
        body = json.loads(login[2])
        self.assertEqual(body["email"], "me@example.com")
        self.assertEqual(body["branchId"], 60)
        self.assertTrue(all("selectedBranchIds=60&" in r[1] or "selectedBranchIds=60" in r[1]
                            for r in opener.requests if "/companies?" in r[1]))

    @override_settings(TASKLOGGER_EMAIL="", TASKLOGGER_PASSWORD="")
    def test_missing_credentials_raise_before_any_request(self):
        opener = FakeOpener({})
        with self.assertRaises(TaskloggerError):
            self._fetch(opener)
        self.assertEqual(opener.requests, [])

    def test_bad_login_raises_without_the_password(self):
        opener = FakeOpener(two_page_routes([], []), login_status=401)
        with self.assertRaises(TaskloggerError) as caught:
            self._fetch(opener)
        self.assertNotIn("s3cret-pw", str(caught.exception))
        self.assertIn("sign in", str(caught.exception).lower())

    def test_unexpected_response_shape_raises(self):
        routes = two_page_routes([], [])
        routes["status=open&page=1"] = {"unexpected": True}
        with self.assertRaises(TaskloggerError):
            self._fetch(FakeOpener(routes))

    def test_timeout_and_network_errors_raise(self):
        for failure in (socket.timeout("slow"), URLError("down")):
            with self.assertRaises(TaskloggerError):
                self._fetch(FakeOpener({}, fail=failure))
