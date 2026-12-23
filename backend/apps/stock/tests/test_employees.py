"""The Employees directory: Tasklogger import rules and the API."""

from django.test import TestCase
from django.urls import reverse

from ..employee_sync import EmployeeUsersError, parse_users, run_employee_sync
from ..models import InternalParty
from .helpers import StaffStockTestMixin


def user(pk, name, department="Support"):
    return {"id": pk, "full_name": name, "department_name": department}


class ParseUsersTests(TestCase):
    def test_keeps_only_the_three_fields(self):
        rows = parse_users([{"id": 5, "full_name": " Ann  Lee ", "department_name": "Sales", "email": "x@y"}])
        self.assertEqual(rows, [{"id": 5, "full_name": "Ann Lee", "department_name": "Sales"}])

    def test_rejects_bad_input(self):
        for bad in (None, [], "x", [{"id": "a", "full_name": "A"}], [{"id": 1, "full_name": "  "}]):
            with self.assertRaises(EmployeeUsersError):
                parse_users(bad)


class RunEmployeeSyncTests(StaffStockTestMixin, TestCase):
    def test_creates_new_employees_with_department(self):
        result = run_employee_sync([user(1, "Ann Lee", "Sales")])
        self.assertEqual(result["created"], 1)
        party = InternalParty.objects.get(tasklogger_id=1)
        self.assertEqual((party.name, party.department, party.kind), ("Ann Lee", "Sales", "employee"))

    def test_links_an_existing_employee_with_the_same_name(self):
        # "Rami" was typed by hand earlier; case does not matter.
        result = run_employee_sync([user(7, "rami", "IT")])
        self.assertEqual((result["linked"], result["created"]), (1, 0))
        self.employee.refresh_from_db()
        self.assertEqual((self.employee.tasklogger_id, self.employee.department), (7, "IT"))
        self.assertEqual(self.employee.name, "Rami")  # the hand-written name stays

    def test_second_run_is_unchanged(self):
        run_employee_sync([user(1, "Ann Lee")])
        result = run_employee_sync([user(1, "Ann Lee")])
        self.assertEqual((result["created"], result["updated"], result["unchanged"]), (0, 0, 1))

    def test_renamed_and_moved_follow_tasklogger(self):
        run_employee_sync([user(1, "Ann Lee", "Sales")])
        result = run_employee_sync([user(1, "Ann Smith", "HR")])
        self.assertEqual(result["updated"], 1)
        party = InternalParty.objects.get(tasklogger_id=1)
        self.assertEqual((party.name, party.department), ("Ann Smith", "HR"))

    def test_rename_to_a_taken_name_is_a_conflict_not_an_error(self):
        run_employee_sync([user(1, "Ann Lee")])
        result = run_employee_sync([user(1, "Rami")])
        self.assertEqual(len(result["conflicts"]), 1)
        self.assertEqual(InternalParty.objects.get(tasklogger_id=1).name, "Ann Lee")

    def test_people_missing_from_the_list_are_left_alone(self):
        run_employee_sync([user(1, "Ann Lee")])
        run_employee_sync([user(2, "Bob Ray")])
        self.assertTrue(InternalParty.objects.get(tasklogger_id=1).isactive)

    def test_an_inactive_linked_employee_stays_inactive(self):
        run_employee_sync([user(1, "Ann Lee")])
        InternalParty.objects.filter(tasklogger_id=1).update(isactive=False)
        run_employee_sync([user(1, "Ann Lee", "HR")])
        self.assertFalse(InternalParty.objects.get(tasklogger_id=1).isactive)

    def test_same_id_twice_creates_once(self):
        result = run_employee_sync([user(1, "Ann Lee"), user(1, "Ann Lee")])
        self.assertEqual(InternalParty.objects.filter(tasklogger_id=1).count(), 1)
        self.assertEqual(result["created"], 1)


class EmployeeApiTests(StaffStockTestMixin, TestCase):
    def setUp(self):
        super().setUp()
        self.list_url = reverse("bim_stock_api:employees")
        self.sync_url = reverse("bim_stock_api:employees-tasklogger-sync")

    def test_list_needs_view_permission(self):
        self._login()
        self.assertEqual(self.client.get(self.list_url).status_code, 403)
        self._login("view_internalparty")
        response = self.client.get(self.list_url)
        self.assertEqual(response.status_code, 200)
        self.assertEqual([row["name"] for row in response.json()], ["Rami"])

    def test_list_hides_inactive_unless_asked_and_searches(self):
        InternalParty.objects.create(kind="employee", name="Old Timer", isactive=False)
        self._login("view_internalparty")
        self.assertEqual(len(self.client.get(self.list_url).json()), 1)
        self.assertEqual(len(self.client.get(self.list_url, {"include_inactive": "1"}).json()), 2)
        self.assertEqual(len(self.client.get(self.list_url, {"q": "ram"}).json()), 1)

    def test_departments_are_not_listed(self):
        InternalParty.objects.create(kind="department", name="Warehouse")
        self._login("view_internalparty")
        self.assertEqual([row["name"] for row in self.client.get(self.list_url).json()], ["Rami"])

    def test_create_edit_and_deactivate(self):
        self._login("view_internalparty", "add_internalparty", "change_internalparty")
        created = self.client.post(self.list_url, {"name": "Ann Lee", "department": "Sales"}, content_type="application/json")
        self.assertEqual(created.status_code, 201)
        pk = created.json()["id"]
        detail = reverse("bim_stock_api:employee-detail", args=[pk])
        patched = self.client.patch(detail, {"department": "HR", "isactive": False}, content_type="application/json")
        self.assertEqual(patched.status_code, 200)
        party = InternalParty.objects.get(pk=pk)
        self.assertEqual((party.department, party.isactive), ("HR", False))

    def test_duplicate_name_is_refused(self):
        self._login("view_internalparty", "add_internalparty")
        response = self.client.post(self.list_url, {"name": "rami"}, content_type="application/json")
        self.assertEqual(response.status_code, 400)

    def test_edit_needs_change_permission(self):
        self._login("view_internalparty")
        detail = reverse("bim_stock_api:employee-detail", args=[self.employee.pk])
        self.assertEqual(self.client.patch(detail, {"name": "X"}, content_type="application/json").status_code, 403)

    def test_sync_endpoint_imports_and_needs_both_permissions(self):
        body = {"users": [user(1, "Ann Lee", "Sales")]}
        self._login("view_internalparty", "add_internalparty")
        self.assertEqual(self.client.post(self.sync_url, body, content_type="application/json").status_code, 403)
        self._login("view_internalparty", "add_internalparty", "change_internalparty")
        response = self.client.post(self.sync_url, body, content_type="application/json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["created"], 1)

    def test_sync_endpoint_rejects_bad_body(self):
        self._login("view_internalparty", "add_internalparty", "change_internalparty")
        response = self.client.post(self.sync_url, {"users": []}, content_type="application/json")
        self.assertEqual(response.status_code, 400)


class EmployeePageAndSearchTests(StaffStockTestMixin, TestCase):
    def test_page_url_and_page_data(self):
        self._login("view_internalparty", "add_internalparty", "change_internalparty")
        response = self.client.get(reverse("employees"))
        self.assertEqual(response.status_code, 200)
        permissions = response.context["initial_data"]["permissions"]
        self.assertTrue(permissions["canManageEmployees"])
        self.assertEqual(response.context["initial_data"]["api"]["employees"], "/api/stock/employees/")

    def test_global_search_finds_employees_by_name_and_team(self):
        from ..selectors import global_search

        InternalParty.objects.create(kind="employee", name="Ann Lee", department="Sales")
        self._login("view_internalparty")
        from django.contrib.auth.models import User

        user = User.objects.get(username="limited-staff")
        groups = {group["key"]: group for group in global_search(user, "sales")}
        self.assertEqual([row["title"] for row in groups["employees"]["results"]], ["Ann Lee"])


class ExtensionAnswersUsersTests(TestCase):
    def test_extension_reads_users_only_when_asked_and_keeps_three_fields(self):
        from pathlib import Path

        source = (Path(__file__).resolve().parents[4] / "tools" / "tasklogger-extension" / "content.js").read_text(encoding="utf-8")
        self.assertIn("bim-sync(-users)?", source)
        self.assertIn('"bim-tasklogger-users"', source)
        self.assertNotIn("email", source.split("bim-tasklogger-users")[1].split("window.close")[0])


class DirectoryNavigationTests(StaffStockTestMixin, TestCase):
    def _directory(self, *codenames):
        self._login(*codenames)
        items = self.client.get(reverse("employees")).context["initial_data"]["navigation"]["directory"]
        return {item["name"]: item for item in items}

    def test_directory_links_follow_view_permissions(self):
        items = self._directory("view_client", "view_internalparty")
        self.assertEqual(list(items), ["Clients", "Suppliers", "Employees"])
        self.assertTrue(items["Clients"]["enabled"])
        self.assertFalse(items["Suppliers"]["enabled"])
        self.assertTrue(items["Employees"]["enabled"])
        self.assertTrue(items["Employees"]["active"])
        self.assertFalse(items["Clients"]["active"])


class MergeEmployeesTests(StaffStockTestMixin, TestCase):
    def setUp(self):
        super().setUp()
        self.keep = InternalParty.objects.create(
            kind="employee", name="John Smith", department="Support", tasklogger_id=44
        )
        self.merge_url = reverse("bim_stock_api:employee-merge", args=[self.employee.pk])

    def test_records_move_to_the_kept_employee_and_the_old_one_is_hidden(self):
        from ..models import IssueRecord, ReservationRecord
        from ..services import merge_employees

        issue = IssueRecord.objects.create(assigned_to=self.employee, issued_to="Rami")
        reservation = ReservationRecord.objects.create(
            reserved_for_type="internal", reserved_for_internal=self.employee
        )
        result = merge_employees(self.employee, self.keep)
        issue.refresh_from_db()
        reservation.refresh_from_db()
        self.assertEqual((issue.assigned_to_id, reservation.reserved_for_internal_id), (self.keep.pk, self.keep.pk))
        self.assertEqual(issue.issued_to, "Rami")  # the wording of the day stays
        self.employee.refresh_from_db()
        self.assertFalse(self.employee.isactive)
        self.assertEqual(sum(result["moved"].values()), 2)

    def test_the_tasklogger_link_follows_to_the_kept_employee_that_has_none(self):
        from ..services import merge_employees

        linked = InternalParty.objects.create(kind="employee", name="Linked", tasklogger_id=9, department="HR")
        merge_employees(linked, self.employee)
        self.employee.refresh_from_db()
        linked.refresh_from_db()
        self.assertEqual((self.employee.tasklogger_id, self.employee.department), (9, "HR"))
        self.assertIsNone(linked.tasklogger_id)

    def test_refuses_same_employee_or_inactive_target_or_department(self):
        from django.core.exceptions import ValidationError

        from ..services import merge_employees

        with self.assertRaises(ValidationError):
            merge_employees(self.employee, self.employee)
        self.keep.isactive = False
        self.keep.save()
        with self.assertRaises(ValidationError):
            merge_employees(self.employee, self.keep)
        department = InternalParty.objects.create(kind="department", name="Warehouse")
        with self.assertRaises(ValidationError):
            merge_employees(self.employee, department)

    def test_endpoint_needs_permission_and_merges(self):
        self._login("view_internalparty")
        body = {"into": self.keep.pk}
        self.assertEqual(self.client.post(self.merge_url, body, content_type="application/json").status_code, 403)
        self._login("view_internalparty", "change_internalparty")
        response = self.client.post(self.merge_url, body, content_type="application/json")
        self.assertEqual(response.status_code, 200)
        self.employee.refresh_from_db()
        self.assertFalse(self.employee.isactive)

    def test_endpoint_refuses_a_bad_target(self):
        self._login("view_internalparty", "change_internalparty")
        response = self.client.post(self.merge_url, {"into": self.employee.pk}, content_type="application/json")
        self.assertEqual(response.status_code, 400)
        self.assertIn("detail", response.json())
