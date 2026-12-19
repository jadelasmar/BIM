from io import StringIO
from datetime import date, time, timedelta
from unittest.mock import patch

from django.contrib import admin
from django.contrib.auth.models import Group, Permission, User
from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.test import RequestFactory, TransactionTestCase
from django.utils import timezone

from apps.core.dashboard import build_dashboard

from ..models import Client, ClientUpgradeRecord, Updater, RecordChange
from .helpers import (
    REACT_APP_SOURCE,
    REACT_REGISTRY_SOURCE,
    UpgradeTrackingTestCase,
    InventoryApiTestCase,
    react_app_source,
    react_declarations,
)


class ClientUpgradeApiTests(InventoryApiTestCase):
    def test_client_upgrade_api_tracks_needs_upgrade_then_upgraded_then_cancel(self):
        user = self._user_with_permissions(
            "view_clientupgraderecord",
            "add_clientupgraderecord",
            "change_clientupgraderecord",
        )
        self.client.force_login(user)
        u741 = Updater.objects.create(number="741")

        # A brand-new client that still needs an upgrade: no date, no updater yet.
        response = self.client.post(
            "/api/stock/client-upgrades/",
            {"client_name_input": "Waiting Client", "status": "needs_upgrade"},
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 201, response.content)
        body = response.json()
        self.assertEqual(body["status"], "needs_upgrade")
        self.assertIsNone(body["upgrade_date"])
        self.assertEqual(body["client_name"], "Waiting Client")
        self.assertTrue(body["upgrade_number"].startswith("UPG-"))
        record = ClientUpgradeRecord.objects.get(pk=body["id"])
        self.assertTrue(Client.objects.filter(name="Waiting Client").exists())

        # A planned date is optional but allowed.
        planned = self.client.patch(
            f"/api/stock/client-upgrades/{record.pk}/",
            {"upgrade_date": "2026-11-01", "updater": u741.pk},
            content_type="application/json",
        )
        self.assertEqual(planned.status_code, 200, planned.content)

        # Marking it upgraded needs the date done and the updater number.
        no_updater = self.client.patch(
            f"/api/stock/client-upgrades/{record.pk}/",
            {"status": "upgraded", "updater": None},
            content_type="application/json",
        )
        self.assertEqual(no_updater.status_code, 400)
        no_date = self.client.patch(
            f"/api/stock/client-upgrades/{record.pk}/",
            {"status": "upgraded", "upgrade_date": None},
            content_type="application/json",
        )
        self.assertEqual(no_date.status_code, 400)
        record.refresh_from_db()
        self.assertEqual(record.status, ClientUpgradeRecord.STATUS_NEEDS_UPGRADE)

        done = self.client.patch(
            f"/api/stock/client-upgrades/{record.pk}/",
            {"status": "upgraded", "upgrade_date": "2026-10-12", "updater": u741.pk},
            content_type="application/json",
        )
        self.assertEqual(done.status_code, 200, done.content)
        record.refresh_from_db()
        self.assertEqual(record.status, ClientUpgradeRecord.STATUS_UPGRADED)
        self.assertEqual(str(record.upgrade_date), "2026-10-12")
        self.assertEqual(record.updater, u741)

        listing = self.client.get("/api/stock/client-upgrades/?q=741")
        self.assertEqual([row["id"] for row in listing.json()], [record.pk])

        cancel = self.client.post(
            f"/api/stock/client-upgrades/{record.pk}/cancel/",
            {"cancel_reason": "Added twice"},
            content_type="application/json",
        )
        self.assertEqual(cancel.status_code, 200, cancel.content)
        record.refresh_from_db()
        self.assertEqual(record.status, ClientUpgradeRecord.STATUS_CANCELLED)
        blocked = self.client.patch(
            f"/api/stock/client-upgrades/{record.pk}/",
            {"notes": "too late"},
            content_type="application/json",
        )
        self.assertEqual(blocked.status_code, 400)

    def test_client_upgrade_api_can_log_an_already_upgraded_client(self):
        user = self._user_with_permissions(
            "view_clientupgraderecord",
            "add_clientupgraderecord",
        )
        existing_client = Client.objects.create(name="Done Client")
        u740 = Updater.objects.create(number="740")
        self.client.force_login(user)

        missing_date = self.client.post(
            "/api/stock/client-upgrades/",
            {"client": existing_client.pk, "status": "upgraded", "updater": u740.pk},
            content_type="application/json",
        )
        self.assertEqual(missing_date.status_code, 400)

        response = self.client.post(
            "/api/stock/client-upgrades/",
            {
                "client": existing_client.pk,
                "status": "upgraded",
                "upgrade_date": "2026-10-05",
                "updater": u740.pk,
            },
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(response.json()["status_label"], "Upgraded")
        self.assertEqual(response.json()["updater_number"], "740")

    def test_client_upgrade_api_requires_client_and_permissions(self):
        viewer = self._user_with_permissions("view_clientupgraderecord")
        self.client.force_login(viewer)
        denied = self.client.post(
            "/api/stock/client-upgrades/",
            {"client_name_input": "Someone"},
            content_type="application/json",
        )
        self.assertEqual(denied.status_code, 403)
        self.assertEqual(self.client.get("/operations/upgrades/new/").status_code, 403)
        self.assertEqual(self.client.get("/operations/upgrades/").status_code, 200)

        viewer.user_permissions.add(Permission.objects.get(codename="add_clientupgraderecord"))
        self.client.force_login(viewer)
        no_client = self.client.post(
            "/api/stock/client-upgrades/",
            {"status": "needs_upgrade"},
            content_type="application/json",
        )
        self.assertEqual(no_client.status_code, 400)
        self.assertEqual(ClientUpgradeRecord.objects.count(), 0)


# ---------------------------------------------------------------------------
# Client upgrade tracking: see docs/superpowers/specs/2026-11-30-client-upgrade-tracking-design.md
# ---------------------------------------------------------------------------


class UpdaterMigrationTests(TransactionTestCase):
    """0047-0049 move the free-text updater of client upgrades into the catalogue."""

    BEFORE = [("bim_stock", "0046_issuerecord_from_reservation")]
    AFTER = [("bim_stock", "0049_replace_updater_text")]
    TEXTS = (" 741 ", "741", "v741", "V741", "", "   ", "7४1", "740")

    def _migrate(self, target):
        executor = MigrationExecutor(connection)
        executor.migrate(target)
        executor.loader.build_graph()
        return executor.loader.project_state(target).apps

    def tearDown(self):
        executor = MigrationExecutor(connection)
        executor.migrate(executor.loader.graph.leaf_nodes())

    def test_lookalike_key_groups_the_same_updater_written_differently(self):
        import importlib

        key = importlib.import_module(
            "apps.stock.migrations.0048_link_upgrade_updaters"
        ).lookalike_key
        for variant in ("v741", "V 741", "ver.741", "Updater 741", "0741", "#741", "741."):
            with self.subTest(variant=variant):
                self.assertEqual(key(variant), key("741"))
        self.assertNotEqual(key("742"), key("741"))
        self.assertNotEqual(key("7410"), key("741"))

    def test_text_values_become_updaters_and_reverse_restores_the_text(self):
        from contextlib import redirect_stdout
        from io import StringIO

        old = self._migrate(self.BEFORE)
        Record = old.get_model("bim_stock", "ClientUpgradeRecord")
        for index, text in enumerate(self.TEXTS, start=1):
            Record.objects.create(
                upgrade_number=f"UPG-2026-{index:04d}", client_name=f"Client {index}", updater=text
            )

        with redirect_stdout(StringIO()) as out:
            new = self._migrate(self.AFTER)

        Updater = new.get_model("bim_stock", "Updater")
        Record = new.get_model("bim_stock", "ClientUpgradeRecord")
        self.assertEqual(
            sorted(Updater.objects.values_list("number", flat=True)),
            sorted({"741", "v741", "V741", "7४1", "740"}),
        )
        linked = {
            row.upgrade_number: row.updater.number if row.updater else None
            for row in Record.objects.select_related("updater")
        }
        self.assertEqual(
            [linked[f"UPG-2026-{index:04d}"] for index in range(1, 9)],
            ["741", "741", "v741", "V741", None, None, "7४1", "740"],
        )
        report = out.getvalue()
        # Printable on a Windows console whatever the old text held.
        self.assertTrue(report.isascii(), report)
        self.assertIn("Look-alike values, NOT merged", report)
        lookalikes = report[report.index("Look-alike values, NOT merged"):]
        self.assertIn("'741', 'v741', 'V741'", lookalikes)
        self.assertNotIn("'740'", lookalikes)
        self.assertIn("UPG-2026-0005", report)  # listed as having no updater

        old = self._migrate(self.BEFORE)
        texts = list(
            old.get_model("bim_stock", "ClientUpgradeRecord")
            .objects.order_by("upgrade_number")
            .values_list("updater", flat=True)
        )
        self.assertEqual(texts, [text.strip() for text in self.TEXTS])


class UpdaterApiTests(UpgradeTrackingTestCase):
    def test_viewer_reads_but_cannot_write(self):
        self.client.force_login(self.viewer)

        self.assertEqual(self.client.get("/api/stock/updaters/").status_code, 200)
        self.assertEqual(self.client.get(f"/api/stock/updaters/{self.u741.pk}/").status_code, 200)
        self.assertEqual(self._post("/api/stock/updaters/", {"number": "742"}).status_code, 403)
        self.assertEqual(
            self._patch(f"/api/stock/updaters/{self.u741.pk}/", {"notes": "x"}).status_code, 403
        )
        self.assertEqual(Updater.objects.count(), 1)

    def test_a_user_without_updater_permission_sees_nothing(self):
        self.client.force_login(self._user("up-nobody"))

        self.assertEqual(self.client.get("/api/stock/updaters/").status_code, 403)
        self.assertEqual(self.client.get(f"/api/stock/updaters/{self.u741.pk}/").status_code, 403)

    def test_it_support_creates_and_edits_with_history(self):
        self.client.force_login(self.support)

        created = self._post(
            "/api/stock/updaters/", {"number": " 742 ", "release_date": "2026-11-20", "notes": "Autumn"}
        )
        self.assertEqual(created.status_code, 201, created.content)
        body = created.json()
        self.assertEqual((body["number"], body["release_date"], body["isactive"]), ("742", "2026-11-20", True))
        self.assertEqual(body["created_by_name"], "up-support")

        edited = self._patch(
            f"/api/stock/updaters/{body['id']}/",
            {"release_date": None, "isactive": False, "number": "742A"},
        )
        self.assertEqual(edited.status_code, 200, edited.content)
        updater = Updater.objects.get(pk=body["id"])
        self.assertEqual((updater.number, updater.release_date, updater.isactive), ("742A", None, False))
        history = self.client.get("/api/stock/record-history/", {"type": "updater", "id": updater.pk}).json()
        self.assertEqual(
            {(row["field_label"], row["old_value"], row["new_value"]) for row in history},
            {
                ("Release date", "2026-11-20", ""),
                ("Updater number", "742", "742A"),
                ("Active", "Yes", "No"),
            },
        )
        self.assertEqual(history[0]["changed_by_name"], "up-support")

    def test_number_is_required_trimmed_and_unique_ignoring_case(self):
        self.client.force_login(self.support)
        Updater.objects.create(number="741a")

        for number in ("", "   ", "741", " 741 ", "741A", "x" * 51):
            with self.subTest(number=number):
                self.assertEqual(
                    self._post("/api/stock/updaters/", {"number": number}).status_code, 400
                )
        duplicate = self._post("/api/stock/updaters/", {"number": "741A"})
        self.assertIn("already exists", duplicate.content.decode())
        rename = self._patch(f"/api/stock/updaters/{self.u741.pk}/", {"number": "741A"})
        self.assertEqual(rename.status_code, 400)
        self.u741.refresh_from_db()
        self.assertEqual(self.u741.number, "741")
        self.assertEqual(Updater.objects.count(), 2)

    def test_a_legacy_lookalike_pair_stays_editable(self):
        lower = Updater.objects.create(number="v741")
        Updater.objects.create(number="V741")
        self.client.force_login(self.support)

        response = self._patch(f"/api/stock/updaters/{lower.pk}/", {"number": "v741", "isactive": False})

        self.assertEqual(response.status_code, 200, response.content)

    def test_nobody_deletes(self):
        for group in ("Administrator", "IT Support", "Viewer"):
            with self.subTest(group=group):
                codenames = set(
                    Group.objects.get(name=group).permissions.values_list("codename", flat=True)
                )
                self.assertIn("view_updater", codenames)
                self.assertFalse(codenames & {"delete_updater", "delete_clientupgraderecord"})
                self.assertEqual("add_updater" in codenames, group != "Viewer")
                self.assertEqual("change_updater" in codenames, group != "Viewer")
        superuser = User.objects.create_superuser("up-root", "root@example.com", "test-pass")
        request = RequestFactory().get("/")
        request.user = superuser
        for model in (Updater, ClientUpgradeRecord):
            self.assertFalse(admin.site._registry[model].has_delete_permission(request))
        self.client.force_login(superuser)
        self.assertEqual(self.client.delete(f"/api/stock/updaters/{self.u741.pk}/").status_code, 405)
        record = self._upgrade()
        self.assertEqual(self.client.delete(f"/api/stock/client-upgrades/{record.pk}/").status_code, 405)

    def test_list_counts_search_and_counts_need_the_upgrade_permission(self):
        today = timezone.localdate()
        self._upgrade(upgrade_date=today - timedelta(days=1))
        self._upgrade(upgrade_date=today)
        self._upgrade()
        self._upgrade(status="upgraded", upgrade_date=today)
        self._upgrade(status="cancelled")
        Updater.objects.create(number="740", notes="spring release")
        self.client.force_login(self.viewer)

        rows = {row["number"]: row for row in self.client.get("/api/stock/updaters/").json()}
        self.assertEqual(
            [rows["741"][key] for key in ("overdue_count", "planned_count", "upgraded_count")], [1, 2, 1]
        )
        self.assertEqual(rows["740"]["upgraded_count"], 0)
        found = self.client.get("/api/stock/updaters/", {"q": "spring"}).json()
        self.assertEqual([row["number"] for row in found], ["740"])

        self.client.force_login(self._user("up-updaters-only", "view_updater"))
        only = self.client.get(f"/api/stock/updaters/{self.u741.pk}/").json()
        self.assertIsNone(only["upgraded_count"])
        self.assertIsNone(only["overdue_count"])

    def test_global_search_finds_updaters_including_inactive_ones(self):
        Updater.objects.create(number="739", isactive=False, release_date=date(2025, 3, 2))
        self.client.force_login(self.viewer)

        groups = self.client.get("/api/stock/search/", {"q": "739"}).json()["groups"]
        group = next(group for group in groups if group["key"] == "updaters")
        result = group["results"][0]
        self.assertEqual(group["label"], "Updaters")
        self.assertEqual(result["title"], "739")
        self.assertEqual(result["subtitle"], "Released 02 Mar 2025 - Inactive")
        self.assertEqual(result["href"], f"/operations/updaters/{result['id']}/")

        self.client.force_login(self._user("up-search-none", "view_client"))
        keys = [g["key"] for g in self.client.get("/api/stock/search/", {"q": "739"}).json()["groups"]]
        self.assertNotIn("updaters", keys)


class ClientUpgradeScheduleTests(UpgradeTrackingTestCase):
    """Planned time, assignee and the updater link on an upgrade record."""

    def setUp(self):
        super().setUp()
        self.tech = User.objects.create_user(
            username="rami", password="test-pass", first_name="Rami", last_name="Haddad",
            email="rami@example.com",
        )
        self.client.force_login(self.support)

    def _create(self, **data):
        data.setdefault("client", self.acme.pk)
        return self._post("/api/stock/client-upgrades/", data)

    def test_create_with_updater_time_and_assignee(self):
        response = self._create(
            upgrade_date="2026-12-03", upgrade_time="14:30", updater=self.u741.pk, assigned_to=self.tech.pk
        )

        self.assertEqual(response.status_code, 201, response.content)
        body = response.json()
        self.assertEqual(
            (body["updater"], body["updater_number"], body["upgrade_time"]),
            (self.u741.pk, "741", "14:30:00"),
        )
        self.assertEqual((body["assigned_to"], body["assigned_to_name"]), (self.tech.pk, "Rami Haddad"))
        self.assertFalse(body["assigned_to_me"])

    def test_all_scheduling_fields_are_optional(self):
        response = self._create()

        self.assertEqual(response.status_code, 201, response.content)
        body = response.json()
        self.assertEqual(
            (body["updater"], body["updater_number"], body["upgrade_time"], body["assigned_to_name"]),
            (None, "", None, ""),
        )

    def test_a_time_needs_a_date(self):
        response = self._create(upgrade_time="09:00")

        self.assertEqual(response.status_code, 400, response.content)
        self.assertIn("planned date", response.content.decode())
        record = self._upgrade()
        patched = self._patch(f"/api/stock/client-upgrades/{record.pk}/", {"upgrade_time": "09:00"})
        self.assertEqual(patched.status_code, 400)

    def test_clearing_the_date_clears_the_time(self):
        record = self._upgrade(upgrade_date=date(2026, 12, 3), upgrade_time=time(9, 0))

        response = self._patch(f"/api/stock/client-upgrades/{record.pk}/", {"upgrade_date": None})

        self.assertEqual(response.status_code, 200, response.content)
        record.refresh_from_db()
        self.assertEqual((record.upgrade_date, record.upgrade_time), (None, None))

    def test_becoming_upgraded_clears_the_planned_time_and_keeps_the_assignee(self):
        record = self._upgrade(upgrade_date=date(2026, 12, 3), upgrade_time=time(9, 0), assigned_to=self.tech)

        response = self._patch(
            f"/api/stock/client-upgrades/{record.pk}/",
            {"status": "upgraded", "upgrade_date": "2026-12-01", "upgrade_time": "09:00"},
        )

        self.assertEqual(response.status_code, 200, response.content)
        record.refresh_from_db()
        self.assertEqual((record.upgrade_time, record.assigned_to), (None, self.tech))

    def test_upgraded_needs_an_updater(self):
        response = self._create(status="upgraded", upgrade_date="2026-12-01")
        self.assertEqual(response.status_code, 400)
        record = self._upgrade(status="upgraded", upgrade_date=date(2026, 12, 1))
        cleared = self._patch(f"/api/stock/client-upgrades/{record.pk}/", {"updater": None})
        self.assertEqual(cleared.status_code, 400)

    def test_inactive_choices_are_refused_when_new_and_kept_when_unchanged(self):
        old = Updater.objects.create(number="739", isactive=False)
        gone = User.objects.create_user(username="gone", password="test-pass", is_active=False)
        self.assertEqual(self._create(updater=old.pk).status_code, 400)
        self.assertEqual(self._create(assigned_to=gone.pk).status_code, 400)
        record = self._upgrade(updater=old, assigned_to=gone)

        kept = self._patch(
            f"/api/stock/client-upgrades/{record.pk}/",
            {"updater": old.pk, "assigned_to": gone.pk, "notes": "still editable"},
        )
        self.assertEqual(kept.status_code, 200, kept.content)

        other = self._upgrade()
        for payload in ({"updater": old.pk}, {"assigned_to": gone.pk}):
            with self.subTest(payload=payload):
                self.assertEqual(
                    self._patch(f"/api/stock/client-upgrades/{other.pk}/", payload).status_code, 400
                )
        cleared = self._patch(
            f"/api/stock/client-upgrades/{record.pk}/", {"updater": None, "assigned_to": None}
        )
        self.assertEqual(cleared.status_code, 200, cleared.content)
        record.refresh_from_db()
        self.assertEqual((record.updater, record.assigned_to), (None, None))

    def test_scheduling_edits_are_logged(self):
        record = self._upgrade(upgrade_date=date(2026, 12, 3))
        u742 = Updater.objects.create(number="742")

        response = self._patch(
            f"/api/stock/client-upgrades/{record.pk}/",
            {"upgrade_time": "14:30", "assigned_to": self.tech.pk, "updater": u742.pk},
        )

        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(
            {
                (change.field_label, change.old_value, change.new_value)
                for change in RecordChange.objects.filter(record_type="client_upgrade", record_id=record.pk)
            },
            {("Planned time", "", "14:30"), ("Assigned to", "", "rami"), ("Updater", "741", "742")},
        )

    def test_list_filters_by_updater_and_client_and_marks_mine(self):
        beta = Client.objects.create(name="Beta")
        u742 = Updater.objects.create(number="742")
        mine = self._upgrade(assigned_to=self.support)
        theirs = self._upgrade(client=beta, updater=u742)

        def ids(**params):
            return [row["id"] for row in self.client.get("/api/stock/client-upgrades/", params).json()]

        self.assertEqual(ids(updater=u742.pk), [theirs.pk])
        self.assertEqual(ids(client=self.acme.pk), [mine.pk])
        self.assertEqual(ids(updater="abc"), [])
        # Too large for the database: nothing matches, no server error.
        self.assertEqual(ids(client="9" * 30), [])
        self.assertEqual(ids(q="742"), [theirs.pk])
        rows = {row["id"]: row for row in self.client.get("/api/stock/client-upgrades/").json()}
        self.assertTrue(rows[mine.pk]["assigned_to_me"])
        self.assertFalse(rows[theirs.pk]["assigned_to_me"])

    def test_assignable_users_need_write_access_and_show_only_names(self):
        User.objects.create_user(username="gone", password="test-pass", is_active=False)
        url = "/api/stock/client-upgrades/assignees/"

        rows = self.client.get(url).json()
        self.assertTrue(all(set(row) == {"id", "name"} for row in rows))
        names = [row["name"] for row in rows]
        self.assertIn("Rami Haddad", names)
        self.assertNotIn("gone", names)

        self.client.force_login(self.viewer)
        self.assertEqual(self.client.get(url).status_code, 403)
        self.client.force_login(self._user("up-adder", "add_clientupgraderecord"))
        self.assertEqual(self.client.get(url).status_code, 200)


class RolloutTests(UpgradeTrackingTestCase):
    """Planning an updater for many clients in one atomic call."""

    def setUp(self):
        super().setUp()
        self.beta = Client.objects.create(name="Beta")
        self.cedar = Client.objects.create(name="Cedar")
        self.delta = Client.objects.create(name="Delta")
        self.url = f"/api/stock/updaters/{self.u741.pk}/rollout/"
        self.client.force_login(self.support)

    def _entries(self, *clients, upgrade_date="2026-12-03"):
        return {"entries": [{"client": c.pk, "upgrade_date": upgrade_date} for c in clients]}

    def test_creates_needs_upgrade_records_with_one_date_per_client(self):
        response = self._post(
            self.url,
            {"entries": [
                {"client": self.beta.pk, "upgrade_date": "2026-12-04"},
                {"client": self.acme.pk, "upgrade_date": "2026-12-03"},
                {"client": self.cedar.pk, "upgrade_date": None},
            ]},
        )

        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(response.json()["skipped"], [])
        rows = {row["client_name"]: row for row in response.json()["created"]}
        self.assertEqual(
            {name: row["upgrade_date"] for name, row in rows.items()},
            {"Acme": "2026-12-03", "Beta": "2026-12-04", "Cedar": None},
        )
        for record in ClientUpgradeRecord.objects.all():
            self.assertEqual(
                (record.status, record.updater, record.created_by),
                ("needs_upgrade", self.u741, self.support),
            )
            self.assertTrue(record.upgrade_number.startswith("UPG-"))
        self.assertEqual(ClientUpgradeRecord.objects.values("upgrade_number").distinct().count(), 3)

    def test_skips_open_and_upgraded_clients_and_reports_them(self):
        planned = self._upgrade(client=self.acme)
        done = self._upgrade(client=self.beta, status="upgraded", upgrade_date=date(2026, 11, 1))
        self._upgrade(client=self.cedar, status="cancelled")
        self._upgrade(client=self.delta, updater=Updater.objects.create(number="740"))

        response = self._post(self.url, self._entries(self.acme, self.beta, self.cedar, self.delta))

        self.assertEqual(response.status_code, 201, response.content)
        body = response.json()
        self.assertEqual(sorted(row["client_name"] for row in body["created"]), ["Cedar", "Delta"])
        self.assertEqual(
            [(row["client_name"], row["status"], row["upgrade_number"]) for row in body["skipped"]],
            [
                ("Acme", "needs_upgrade", planned.upgrade_number),
                ("Beta", "upgraded", done.upgrade_number),
            ],
        )

    def test_a_second_identical_rollout_creates_nothing(self):
        self._post(self.url, self._entries(self.acme, self.beta))

        again = self._post(self.url, self._entries(self.acme, self.beta))

        self.assertEqual(again.status_code, 200, again.content)
        self.assertEqual(again.json()["created"], [])
        self.assertEqual(len(again.json()["skipped"]), 2)
        self.assertEqual(ClientUpgradeRecord.objects.count(), 2)

    def test_refused_calls_create_nothing(self):
        inactive = Client.objects.create(name="Closed", isactive=False)
        cases = {
            "empty": {"entries": []},
            "missing": {},
            "twice": self._entries(self.acme, self.acme),
            "inactive client": self._entries(self.acme, inactive),
            "unknown client": {"entries": [{"client": self.acme.pk}, {"client": 999999}]},
            "bad date": {"entries": [{"client": self.acme.pk, "upgrade_date": "soon"}]},
        }
        for name, payload in cases.items():
            with self.subTest(name=name):
                self.assertEqual(self._post(self.url, payload).status_code, 400)
        self.u741.isactive = False
        self.u741.save(update_fields=("isactive",))
        self.assertEqual(self._post(self.url, self._entries(self.acme)).status_code, 400)
        self.assertEqual(ClientUpgradeRecord.objects.count(), 0)

    def test_a_failure_part_way_rolls_everything_back(self):
        from apps.stock import services

        real_create = services.create_client_upgrade_record
        calls = []

        def fail_on_second(**kwargs):
            calls.append(kwargs)
            if len(calls) == 2:
                raise RuntimeError("disk full")
            return real_create(**kwargs)

        entries = [{"client": self.acme, "upgrade_date": None}, {"client": self.beta, "upgrade_date": None}]
        with patch.object(services, "create_client_upgrade_record", side_effect=fail_on_second):
            with self.assertRaises(RuntimeError):
                services.plan_client_upgrade_rollout(self.u741, entries, created_by=self.support)

        self.assertEqual(len(calls), 2)
        self.assertEqual(ClientUpgradeRecord.objects.count(), 0)

    def test_candidates_list_active_clients_with_their_state(self):
        Client.objects.create(name="Closed", isactive=False)
        u740 = Updater.objects.create(number="740")
        self._upgrade(client=self.beta, updater=u740, status="upgraded", upgrade_date=date(2026, 10, 1))
        planned = self._upgrade(client=self.beta)
        self._upgrade(client=self.cedar, status="cancelled")

        rows = self.client.get(self.url).json()

        self.assertEqual([row["name"] for row in rows], ["Acme", "Beta", "Cedar", "Delta"])
        by_name = {row["name"]: row for row in rows}
        self.assertEqual(by_name["Beta"]["current_version"], "740")
        self.assertEqual(
            by_name["Beta"]["existing"],
            {"id": planned.pk, "upgrade_number": planned.upgrade_number, "status": "needs_upgrade"},
        )
        self.assertIsNone(by_name["Cedar"]["existing"])
        self.assertIsNone(by_name["Acme"]["current_version"])

    def test_permissions(self):
        self.client.force_login(self.viewer)
        self.assertEqual(self.client.get(self.url).status_code, 403)
        self.assertEqual(self._post(self.url, self._entries(self.acme)).status_code, 403)
        for name, codenames, get_status, post_status in (
            ("add-only", ["add_clientupgraderecord"], 403, 403),
            ("no-client-view", ["add_clientupgraderecord", "view_updater"], 403, 201),
            ("all", ["add_clientupgraderecord", "view_updater", "view_client"], 200, 200),
        ):
            with self.subTest(name=name):
                self.client.force_login(self._user(f"up-{name}", *codenames))
                self.assertEqual(self.client.get(self.url).status_code, get_status)
                self.assertEqual(self._post(self.url, self._entries(self.acme)).status_code, post_status)
        missing = "/api/stock/updaters/999999/rollout/"
        self.client.force_login(self.support)
        self.assertEqual(self.client.get(missing).status_code, 404)


class UserPickerTests(UpgradeTrackingTestCase):
    """Accounts waiting for password setup and inactive users are never offered."""

    def setUp(self):
        super().setUp()
        self.ready = User.objects.create_user(username="rami", password="test-pass", first_name="Rami")
        self.waiting = User.objects.create_user(username="pending-new.hire", email="new.hire@example.com")
        self.gone = User.objects.create_user(username="gone", password="test-pass", is_active=False)
        self.client.force_login(self.support)

    def test_the_assignee_list_offers_only_ready_active_users(self):
        names = [row["name"] for row in self.client.get("/api/stock/client-upgrades/assignees/").json()]

        self.assertIn("Rami", names)
        self.assertNotIn("pending-new.hire", names)
        self.assertNotIn("gone", names)

    def test_a_waiting_account_cannot_be_newly_assigned_but_is_kept(self):
        data = {"client": self.acme.pk, "assigned_to": self.waiting.pk}
        refused = self._post("/api/stock/client-upgrades/", data)
        self.assertEqual(refused.status_code, 400, refused.content)

        record = self._upgrade(assigned_to=self.waiting)
        kept = self._patch(
            f"/api/stock/client-upgrades/{record.pk}/", {"assigned_to": self.waiting.pk, "notes": "ok"}
        )
        self.assertEqual(kept.status_code, 200, kept.content)

    def test_admin_user_pickers_offer_only_ready_active_users(self):
        self.client.force_login(
            User.objects.create_superuser("picker-root", "picker@example.com", "test-pass")
        )
        for model_name, field_name in (
            ("clientupgraderecord", "assigned_to"),
            ("deliveryrecord", "created_by"),
            ("issuerecord", "returned_by"),
        ):
            with self.subTest(field=field_name):
                response = self.client.get(
                    "/admin/autocomplete/",
                    {"app_label": "bim_stock", "model_name": model_name, "field_name": field_name},
                )
                self.assertEqual(response.status_code, 200)
                ids = {row["id"] for row in response.json()["results"]}
                self.assertIn(str(self.ready.pk), ids)
                self.assertFalse(ids & {str(self.waiting.pk), str(self.gone.pk)})

    def test_the_admin_user_list_still_shows_everyone(self):
        self.client.force_login(
            User.objects.create_superuser("picker-root", "picker@example.com", "test-pass")
        )

        page = self.client.get("/admin/auth/user/", {"q": "new.hire"})

        self.assertContains(page, "pending-new.hire")


class UpgradeDuplicateTests(UpgradeTrackingTestCase):
    """One open or completed upgrade per client and updater, as in the rollout."""

    def setUp(self):
        super().setUp()
        self.client.force_login(self.support)

    def _create(self, **data):
        data.setdefault("client", self.acme.pk)
        data.setdefault("updater", self.u741.pk)
        return self._post("/api/stock/client-upgrades/", data)

    def test_a_second_record_is_refused_while_one_is_open_or_upgraded(self):
        for fields in ({}, {"status": "upgraded", "upgrade_date": date(2026, 11, 1)}):
            with self.subTest(fields=fields):
                ClientUpgradeRecord.objects.all().delete()
                existing = self._upgrade(**fields)

                response = self._create()

                self.assertEqual(response.status_code, 400, response.content)
                self.assertEqual(
                    response.json(),
                    [
                        f"Acme already has an upgrade for updater 741: {existing.upgrade_number} "
                        f"({existing.get_status_display()}). Edit that record, or cancel it first."
                    ],
                )
                self.assertEqual(ClientUpgradeRecord.objects.count(), 1)

    def test_a_cancelled_record_does_not_block(self):
        self._upgrade(status="cancelled")

        self.assertEqual(self._create().status_code, 201)

    def test_other_updaters_other_clients_and_no_updater_are_allowed(self):
        self._upgrade()
        u742 = Updater.objects.create(number="742")
        beta = Client.objects.create(name="Beta")

        for data in ({"updater": u742.pk}, {"client": beta.pk}, {"updater": None}, {"updater": None}):
            with self.subTest(data=data):
                self.assertEqual(self._create(**data).status_code, 201)

    def test_a_typed_client_name_that_exists_is_checked_too(self):
        self._upgrade()

        response = self._post(
            "/api/stock/client-upgrades/", {"client_name_input": "Acme", "updater": self.u741.pk}
        )

        self.assertEqual(response.status_code, 400, response.content)

    def test_an_edit_cannot_move_a_record_onto_a_taken_client_and_updater(self):
        self._upgrade()
        u742 = Updater.objects.create(number="742")
        beta = Client.objects.create(name="Beta")
        other_updater = self._upgrade(updater=u742)
        other_client = self._upgrade(client=beta)

        for record, payload in ((other_updater, {"updater": self.u741.pk}), (other_client, {"client": self.acme.pk})):
            with self.subTest(payload=payload):
                response = self._patch(f"/api/stock/client-upgrades/{record.pk}/", payload)
                self.assertEqual(response.status_code, 400, response.content)
                self.assertIn("already has an upgrade", response.content.decode())
        other_client.refresh_from_db()
        self.assertEqual((other_client.client, other_client.client_name), (beta, "Beta"))

    def test_existing_duplicates_stay_editable(self):
        self._upgrade()
        second = self._upgrade()

        response = self._patch(
            f"/api/stock/client-upgrades/{second.pk}/",
            {"client": self.acme.pk, "updater": self.u741.pk, "status": "upgraded", "upgrade_date": "2026-12-01"},
        )

        self.assertEqual(response.status_code, 200, response.content)


class UpgradeReminderTests(UpgradeTrackingTestCase):
    """Due groups, the Command Center rows and a client's current version.
    2026-12-02 is a Wednesday; its week ends Sunday 2026-12-06."""

    WEDNESDAY = date(2026, 12, 2)
    SUNDAY = date(2026, 12, 6)
    DATES = (
        ("overdue", date(2026, 12, 1)),
        ("today", date(2026, 12, 2)),
        ("week", date(2026, 12, 3)),
        ("week", date(2026, 12, 6)),
        ("later", date(2026, 12, 7)),
        ("later", None),
    )

    def _on(self, day):
        return patch("django.utils.timezone.localdate", return_value=day)

    def _records(self):
        return [(group, self._upgrade(upgrade_date=day)) for group, day in self.DATES]

    def test_due_groups_follow_the_server_date(self):
        records = self._records()
        done = self._upgrade(status="upgraded", upgrade_date=self.WEDNESDAY)
        cancelled = self._upgrade(status="cancelled", upgrade_date=self.WEDNESDAY)
        self.client.force_login(self.viewer)

        with self._on(self.WEDNESDAY):
            rows = {row["id"]: row["due_group"] for row in self.client.get("/api/stock/client-upgrades/").json()}

        self.assertEqual([rows[record.pk] for _group, record in records], [group for group, _record in records])
        self.assertEqual((rows[done.pk], rows[cancelled.pk]), ("upgraded", "cancelled"))

    def test_on_sunday_nothing_is_left_for_this_week(self):
        from apps.stock.selectors import upgrade_due_group

        groups = [upgrade_due_group("needs_upgrade", day, self.SUNDAY) for _group, day in self.DATES]

        self.assertEqual(groups, ["overdue", "overdue", "overdue", "today", "later", "later"])

    def test_command_center_rows_count_and_link_to_the_filtered_list(self):
        self._records()
        self._upgrade(upgrade_date=date(2026, 12, 4), assigned_to=self.viewer)
        self._upgrade(status="upgraded", upgrade_date=self.WEDNESDAY, assigned_to=self.viewer)
        self._upgrade(status="cancelled", upgrade_date=self.WEDNESDAY)

        with self._on(self.WEDNESDAY):
            dashboard = build_dashboard(self.viewer)

        rows = {item["key"]: item for item in dashboard["attention"] if item["module"] == "clients"}
        self.assertEqual(
            {key: (row["count"], row["href"], row["tone"], row["label"]) for key, row in rows.items()},
            {
                "overdue_client_upgrades": (
                    1, "/operations/upgrades/?filter=overdue", "danger",
                    "client upgrade is past its planned date",
                ),
                "client_upgrades_due_today": (
                    1, "/operations/upgrades/?filter=today", "warning", "client upgrade is due today",
                ),
                "client_upgrades_due_this_week": (
                    3, "/operations/upgrades/?filter=week", "warning",
                    "client upgrades are due later this week",
                ),
            },
        )
        clients = next(section for section in dashboard["sections"] if section["key"] == "clients")
        stats = {stat["key"]: stat for stat in clients["stats"]}
        self.assertEqual(
            (stats["my_upgrades"]["value"], stats["my_upgrades"]["href"]),
            (1, "/operations/upgrades/?mine=1&filter=needs_upgrade"),
        )
        self.assertEqual(
            (stats["updaters"]["value"], stats["updaters"]["href"]), (1, "/operations/updaters/")
        )
        with self._on(self.WEDNESDAY):
            other = build_dashboard(self.support)
        section = next(section for section in other["sections"] if section["key"] == "clients")
        self.assertEqual(
            next(stat for stat in section["stats"] if stat["key"] == "my_upgrades")["value"], 0
        )

    def test_command_center_shows_nothing_without_the_permissions(self):
        self._records()

        with self._on(self.WEDNESDAY):
            dashboard = build_dashboard(self._user("up-clients-only", "view_client"))

        self.assertEqual(dashboard["attention"], [])
        keys = [stat["key"] for section in dashboard["sections"] for stat in section["stats"]]
        self.assertEqual(keys, ["clients"])

    def test_current_version_is_the_latest_upgraded_record(self):
        u740 = Updater.objects.create(number="740")
        u742 = Updater.objects.create(number="742")
        # Created first but done last, so the upgrade date wins over the id.
        latest = self._upgrade(updater=self.u741, status="upgraded", upgrade_date=date(2026, 11, 20))
        self._upgrade(updater=u740, status="upgraded", upgrade_date=date(2026, 5, 1))
        self._upgrade(updater=u742, upgrade_date=date(2026, 12, 20))
        self._upgrade(updater=u742, status="cancelled", upgrade_date=date(2026, 11, 30))
        self._upgrade(client=Client.objects.create(name="Other"), updater=u742, status="upgraded", upgrade_date=date(2026, 11, 29))
        self.client.force_login(self.viewer)
        url = f"/api/stock/clients/{self.acme.pk}/upgrades/"

        body = self.client.get(url).json()

        self.assertEqual(
            (body["current_version"]["id"], body["current_version"]["updater_number"]),
            (latest.pk, "741"),
        )
        self.assertEqual(
            [row["upgrade_date"] for row in body["upgrades"]],
            ["2026-12-20", "2026-11-30", "2026-11-20", "2026-05-01"],
        )
        # Same day: the newer record wins.
        newer = self._upgrade(updater=u742, status="upgraded", upgrade_date=date(2026, 11, 20))
        self.assertEqual(self.client.get(url).json()["current_version"]["id"], newer.pk)

    def test_a_client_never_upgraded_has_no_current_version(self):
        self._upgrade()
        self.client.force_login(self.viewer)

        body = self.client.get(f"/api/stock/clients/{self.acme.pk}/upgrades/").json()

        self.assertIsNone(body["current_version"])
        self.assertEqual(len(body["upgrades"]), 1)

    def test_client_history_needs_client_and_upgrade_view(self):
        url = f"/api/stock/clients/{self.acme.pk}/upgrades/"
        for name, codenames in (("c", ["view_client"]), ("u", ["view_clientupgraderecord"])):
            with self.subTest(name=name):
                self.client.force_login(self._user(f"up-history-{name}", *codenames))
                self.assertEqual(self.client.get(url).status_code, 403)
        self.client.force_login(self.viewer)
        self.assertEqual(self.client.get("/api/stock/clients/999999/upgrades/").status_code, 404)


class UpgradeCountWordingTests(UpgradeTrackingTestCase):
    """The upgrade counts are records, so they are worded as upgrades."""

    def test_counts_are_worded_as_upgrades(self):
        self._upgrade()
        self._upgrade(updater=Updater.objects.create(number="742"))

        dashboard = build_dashboard(self.viewer)
        clients = next(s for s in dashboard["sections"] if s["key"] == "clients")
        stat = next(s for s in clients["stats"] if s["key"] == "upgrades_needed")
        source = react_app_source()
        page = react_declarations("ClientUpgradeRecordsPage")

        # One client, two upgrades.
        self.assertEqual((stat["label"], stat["value"]), ("Open upgrades", 2))
        for detail in ("upgrades still to do", "completed upgrades", "open upgrades with a planned date"):
            self.assertIn(f'detail: "{detail}"', page)
        self.assertNotIn("clients already upgraded", source)


class UpgradeCalendarTests(UpgradeTrackingTestCase):
    """The .ics download for one open upgrade."""

    def _url(self, record):
        return f"/api/stock/client-upgrades/{record.pk}/calendar/"

    def _lines(self, response):
        """Unfolded content lines."""
        return response.content.decode("utf-8").replace("\r\n ", "").split("\r\n")

    def test_timed_event_in_utc_with_two_alarms_and_a_link_back(self):
        record = self._upgrade(upgrade_date=date(2026, 12, 3), upgrade_time=time(14, 30))
        self.client.force_login(self.viewer)

        response = self.client.get(self._url(record))

        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response["Content-Type"], "text/calendar; charset=utf-8")
        self.assertEqual(
            response["Content-Disposition"], f'attachment; filename="{record.upgrade_number}.ics"'
        )
        self.assertEqual(response["Cache-Control"], "private, no-store")
        lines = self._lines(response)
        link = f"http://testserver/operations/upgrades/{record.pk}/"
        self.assertEqual((lines[0], lines[-2], lines[-1]), ("BEGIN:VCALENDAR", "END:VCALENDAR", ""))
        # 14:30 in Beirut (UTC+2 in December), one hour long.
        self.assertIn("DTSTART:20261203T123000Z", lines)
        self.assertIn("DTEND:20261203T133000Z", lines)
        self.assertIn(f"UID:client-upgrade-{record.pk}@bim-nexus", lines)
        self.assertIn("SUMMARY:Client upgrade: Acme - updater 741", lines)
        self.assertIn(f"URL:{link}", lines)
        description = next(line for line in lines if line.startswith("DESCRIPTION:Client"))
        for part in ("Client: Acme", "Updater: 741", "Planned: 2026-12-03 14:30", record.upgrade_number, link):
            self.assertIn(part, description)
        self.assertEqual(lines.count("BEGIN:VALARM"), 2)
        self.assertEqual(
            [line for line in lines if line.startswith("TRIGGER")], ["TRIGGER:-P1D", "TRIGGER:-PT1H"]
        )
        self.assertEqual(lines.count("ACTION:DISPLAY"), 2)

    def test_summer_time_is_converted_too(self):
        record = self._upgrade(upgrade_date=date(2027, 7, 1), upgrade_time=time(9, 0))
        self.client.force_login(self.viewer)

        self.assertIn("DTSTART:20270701T060000Z", self._lines(self.client.get(self._url(record))))

    def test_a_date_without_a_time_is_an_all_day_event(self):
        record = self._upgrade(upgrade_date=date(2026, 12, 31), updater=None)
        self.client.force_login(self.viewer)

        lines = self._lines(self.client.get(self._url(record)))

        self.assertIn("DTSTART;VALUE=DATE:20261231", lines)
        self.assertIn("DTEND;VALUE=DATE:20270101", lines)
        self.assertIn("SUMMARY:Client upgrade: Acme - updater not set", lines)
        self.assertEqual(lines.count("BEGIN:VALARM"), 2)

    def test_text_is_escaped_and_folded_without_splitting_characters(self):
        name = "Caf\u00e9; \u0634\u0631\u0643\u0629 \u0627\u0644\u0623\u0631\u0632, Beirut\\North\r\nBranch " + "\u00e9" * 60
        client = Client.objects.create(name=name)
        record = self._upgrade(client=client, upgrade_date=date(2026, 12, 3))
        self.client.force_login(self.viewer)

        content = self.client.get(self._url(record)).content

        for line in content.split(b"\r\n"):
            self.assertLessEqual(len(line), 75, line)
            line.decode("utf-8")  # no character was cut in half
        self.assertNotIn(b"\n", content.replace(b"\r\n", b""))
        unfolded = content.decode("utf-8").replace("\r\n ", "")
        escaped = name.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\r\n", "\\n")
        self.assertIn(f"SUMMARY:Client upgrade: {escaped} - updater 741\r\n", unfolded)

    def test_access(self):
        record = self._upgrade(upgrade_date=date(2026, 12, 3))
        self.assertIn(self.client.get(self._url(record)).status_code, (401, 403))
        self.client.force_login(self._user("up-cal-none", "view_client", "view_updater"))
        self.assertEqual(self.client.get(self._url(record)).status_code, 403)
        self.client.force_login(self.viewer)
        self.assertEqual(self.client.get(self._url(record)).status_code, 200)
        self.assertEqual(self.client.get("/api/stock/client-upgrades/999999/calendar/").status_code, 404)
        self.assertEqual(self.client.post(self._url(record)).status_code, 405)

    def test_only_an_open_dated_upgrade_has_a_calendar_file(self):
        self.client.force_login(self.viewer)
        for record in (
            self._upgrade(),
            self._upgrade(status="upgraded", upgrade_date=date(2026, 12, 3)),
            self._upgrade(status="cancelled", upgrade_date=date(2026, 12, 3)),
        ):
            with self.subTest(status=record.status, date=record.upgrade_date):
                self.assertEqual(self.client.get(self._url(record)).status_code, 400)


class UpdaterPageTests(UpgradeTrackingTestCase):
    """Shell routes, permissions and the data the updater pages need."""

    def test_pages_follow_permissions(self):
        pages = ("/operations/updaters/", f"/operations/updaters/{self.u741.pk}/")
        write_pages = (
            "/operations/updaters/new/",
            f"/operations/updaters/{self.u741.pk}/rollout/",
        )
        self.client.force_login(self.viewer)
        for url in pages:
            self.assertEqual(self.client.get(url).status_code, 200, url)
        for url in write_pages:
            self.assertEqual(self.client.get(url).status_code, 403, url)
        self.client.force_login(self.support)
        for url in pages + write_pages:
            self.assertEqual(self.client.get(url).status_code, 200, url)

    def test_initial_data_for_viewer_and_it_support(self):
        flags = ("canViewClientUpgrade", "canViewUpdater", "canCreateUpdater", "canEditUpdater", "canPlanRollout")
        self.client.force_login(self.viewer)
        data = self.client.get("/").context["initial_data"]
        self.assertEqual([data["permissions"][flag] for flag in flags], [True, True, False, False, False])
        self.client.force_login(self.support)
        data = self.client.get("/").context["initial_data"]
        self.assertEqual([data["permissions"][flag] for flag in flags], [True] * 5)
        self.assertEqual(data["routes"]["updaters"], "/operations/updaters/")
        self.assertEqual(data["routes"]["createUpdater"], "/operations/updaters/new/")
        self.assertEqual(
            {key: data["api"][key] for key in (
                "updaters", "updaterDetail", "updaterRollout", "clientUpgradeAssignees",
                "clientUpgradeCalendar", "clientUpgradeHistory",
            )},
            {
                "updaters": "/api/stock/updaters/",
                "updaterDetail": "/api/stock/updaters/{id}/",
                "updaterRollout": "/api/stock/updaters/{id}/rollout/",
                "clientUpgradeAssignees": "/api/stock/client-upgrades/assignees/",
                "clientUpgradeCalendar": "/api/stock/client-upgrades/{id}/calendar/",
                "clientUpgradeHistory": "/api/stock/clients/{id}/upgrades/",
            },
        )
        action = next(item for item in data["quickActions"] if item["label"] == "Add Updater")
        self.assertEqual((action["enabled"], action["href"]), (True, "/operations/updaters/new/"))
        self.assertEqual((action["icon"], action["tone"]), ("layers", "indigo"))
        self.assertIn(
            'create_updater: { icon: "layers", tone: "indigo" }',
            REACT_REGISTRY_SOURCE.read_text(encoding="utf-8"),
        )

    def test_react_routes_render_the_updater_pages(self):
        source = REACT_APP_SOURCE.read_text(encoding="utf-8")
        routes = source[source.index("const appRoutes = ["):]
        for page in ("UpdaterRecordsPage", "CreateUpdaterPage", "UpdaterDetailPage", "UpdaterRolloutPage"):
            with self.subTest(page=page):
                self.assertIn(f"<{page} data={{data}} />", routes)


class UpgradeWeekTests(UpgradeTrackingTestCase):
    """The "This week" board. 2026-12-02 is a Wednesday; its week is
    Monday 2026-11-30 to Sunday 2026-12-06."""

    URL = "/api/stock/client-upgrades/week/"
    WEDNESDAY = date(2026, 12, 2)

    def _on(self, day):
        return patch("django.utils.timezone.localdate", return_value=day)

    def test_current_week_by_server_date_with_an_overdue_lane(self):
        old_overdue = self._upgrade(upgrade_date=date(2026, 11, 2))
        monday_open = self._upgrade(upgrade_date=date(2026, 11, 30))
        monday_done = self._upgrade(status="upgraded", upgrade_date=date(2026, 11, 30))
        today = self._upgrade(upgrade_date=self.WEDNESDAY, upgrade_time=time(9, 0))
        sunday = self._upgrade(upgrade_date=date(2026, 12, 6), assigned_to=self.support)
        self._upgrade(upgrade_date=date(2026, 12, 7))  # next week
        self._upgrade()  # undated
        self._upgrade(status="cancelled", upgrade_date=self.WEDNESDAY)
        self.client.force_login(self.viewer)

        with self._on(self.WEDNESDAY):
            body = self.client.get(self.URL).json()

        self.assertEqual(
            (body["today"], body["week_start"], body["week_end"]),
            ("2026-12-02", "2026-11-30", "2026-12-06"),
        )
        # Every open upgrade past its date, oldest first, whatever week is shown.
        self.assertEqual([row["id"] for row in body["overdue"]], [old_overdue.pk, monday_open.pk])
        # The week: done ones and open ones not yet overdue, by date. An open
        # upgrade already in the Overdue lane is not repeated on its day.
        self.assertEqual(
            [row["id"] for row in body["upgrades"]], [monday_done.pk, today.pk, sunday.pk]
        )
        row = body["upgrades"][-1]
        self.assertEqual((row["client_name"], row["updater_number"]), ("Acme", "741"))
        self.assertTrue(row["assigned_to_name"])

    def test_any_day_picks_its_monday_to_sunday_week(self):
        planned = self._upgrade(upgrade_date=date(2026, 12, 9))
        self.client.force_login(self.viewer)

        with self._on(self.WEDNESDAY):
            body = self.client.get(self.URL, {"date": "2026-12-13"}).json()

        self.assertEqual((body["week_start"], body["week_end"]), ("2026-12-07", "2026-12-13"))
        self.assertEqual([row["id"] for row in body["upgrades"]], [planned.pk])

    def test_a_bad_date_is_refused(self):
        self.client.force_login(self.viewer)
        for value in ("tomorrow", "2026-13-01", "2026-12-02T00:00"):
            with self.subTest(value=value):
                self.assertEqual(self.client.get(self.URL, {"date": value}).status_code, 400)

    def test_needs_the_upgrade_view_permission(self):
        self.assertIn(self.client.get(self.URL).status_code, (401, 403))
        self.client.force_login(self._user("up-week-none", "view_client", "view_updater"))
        self.assertEqual(self.client.get(self.URL).status_code, 403)
        self.client.force_login(self.viewer)
        self.assertEqual(self.client.get(self.URL).status_code, 200)
        self.assertEqual(self.client.post(self.URL).status_code, 405)


class UpgradedReportTests(UpgradeTrackingTestCase):
    """The "Upgraded" report: completed upgrades in a date range, with the
    version each client came from. Never a price."""

    URL = "/api/stock/client-upgrades/report/"

    def test_defaults_to_the_current_month_by_server_date(self):
        inside = self._upgrade(status="upgraded", upgrade_date=date(2026, 12, 31))
        self._upgrade(status="upgraded", upgrade_date=date(2026, 11, 30))
        self._upgrade(upgrade_date=date(2026, 12, 3))  # still open
        self._upgrade(status="cancelled", upgrade_date=date(2026, 12, 3))
        self.client.force_login(self.viewer)

        with patch("django.utils.timezone.localdate", return_value=date(2026, 12, 19)):
            body = self.client.get(self.URL).json()

        self.assertEqual((body["from"], body["to"]), ("2026-12-01", "2026-12-31"))
        self.assertEqual([row["id"] for row in body["rows"]], [inside.pk])

    def test_rows_carry_the_previous_version_and_the_technician(self):
        u740 = Updater.objects.create(number="740")
        u742 = Updater.objects.create(number="742")
        other = Client.objects.create(name="Beta")
        self._upgrade(updater=u740, status="upgraded", upgrade_date=date(2026, 5, 1))
        first = self._upgrade(updater=self.u741, status="upgraded", upgrade_date=date(2026, 12, 2), assigned_to=self.support)
        # Same day, newer record: it came from the one above.
        second = self._upgrade(updater=u742, status="upgraded", upgrade_date=date(2026, 12, 2))
        fresh = self._upgrade(client=other, updater=u742, status="upgraded", upgrade_date=date(2026, 12, 1))
        self.client.force_login(self.viewer)

        body = self.client.get(self.URL, {"from": "2026-12-01", "to": "2026-12-02"}).json()

        self.assertEqual(
            [
                (row["id"], row["client_name"], row["from_version"], row["updater_number"], row["upgrade_date"])
                for row in body["rows"]
            ],
            [
                (fresh.pk, "Beta", "", "742", "2026-12-01"),
                (first.pk, "Acme", "740", "741", "2026-12-02"),
                (second.pk, "Acme", "741", "742", "2026-12-02"),
            ],
        )
        self.assertTrue(body["rows"][1]["assigned_to_name"])
        self.assertEqual(body["rows"][1]["upgrade_number"], first.upgrade_number)
        for key in body["rows"][0]:
            self.assertNotIn("price", key)
            self.assertNotIn("cost", key)

    def test_bad_or_reversed_ranges_are_refused(self):
        self.client.force_login(self.viewer)
        for params in ({"from": "nope"}, {"to": "2026-02-30"}, {"from": "2026-12-05", "to": "2026-12-01"}):
            with self.subTest(params=params):
                self.assertEqual(self.client.get(self.URL, params).status_code, 400)

    def test_needs_the_upgrade_view_permission(self):
        self.assertIn(self.client.get(self.URL).status_code, (401, 403))
        self.client.force_login(self._user("up-report-none", "view_client", "view_updater"))
        self.assertEqual(self.client.get(self.URL).status_code, 403)
        self.client.force_login(self.viewer)
        self.assertEqual(self.client.get(self.URL).status_code, 200)

    def test_list_page_offers_the_week_board_and_the_report(self):
        page = react_declarations("ClientUpgradeRecordsPage", "UPGRADE_VIEWS")
        week = react_declarations("UpgradeWeekView", "WeekUpgradeCard")
        report = react_declarations("UpgradedReportView", "UpgradedReportSheet")
        helpers = react_declarations(
            "upgradeWeekText", "upgradeLine", "upgradedReportText",
            "UPGRADED_REPORT_CSV_HEADER", "upgradedReportCsvRows",
        )

        for key in ('["week", "This week"]', '["report", "Upgraded report"]'):
            self.assertIn(key, page)
        self.assertIn('params.set("view", view)', page)
        # Real data from the server, which decides today and overdue.
        self.assertIn("data.api.clientUpgradeWeek", week)
        self.assertIn("week.today", week)
        self.assertNotIn("todayLocal", week)
        self.assertIn("/operations/upgrades/${record.id}/", week)
        self.assertIn("copyText(upgradeWeekText(week))", week)
        self.assertIn("Share week", week)
        self.assertIn("data.api.clientUpgradeReport", report)
        for action in ("copyText(upgradedReportText(shown))", "window.print()", "downloadCsv("):
            self.assertIn(action, report)
        code = "\n".join(
            line for line in (week + report + helpers).lower().splitlines()
            if not line.strip().startswith("//")
        )
        for word in ("price", "cost", "amount"):
            self.assertNotIn(word, code)

    def test_initial_data_names_both_endpoints(self):
        self.client.force_login(self.viewer)
        api = self.client.get("/").context["initial_data"]["api"]
        self.assertEqual(
            (api["clientUpgradeWeek"], api["clientUpgradeReport"]),
            ("/api/stock/client-upgrades/week/", "/api/stock/client-upgrades/report/"),
        )
