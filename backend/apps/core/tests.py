import json
import os
import re
import shutil
import subprocess
import sys
from datetime import datetime, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import mock

from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.test import SimpleTestCase, TestCase, override_settings
from django.utils import timezone

from .dashboard import build_dashboard
from .templatetags import vite


class ViteManifestTests(SimpleTestCase):
    def test_debug_mode_reloads_changed_manifest(self):
        with TemporaryDirectory() as temporary_directory:
            base_dir = Path(temporary_directory)
            manifest_path = base_dir / "static" / "frontend" / "manifest.json"
            manifest_path.parent.mkdir(parents=True)
            manifest_path.write_text(
                json.dumps({"src/main.jsx": {"file": "assets/first.js"}}),
                encoding="utf-8",
            )

            if hasattr(vite._vite_manifest, "cache_clear"):
                vite._vite_manifest.cache_clear()

            with override_settings(BASE_DIR=base_dir, DEBUG=True):
                first_tags = str(vite.vite_react_assets())
                manifest_path.write_text(
                    json.dumps({"src/main.jsx": {"file": "assets/second.js"}}),
                    encoding="utf-8",
                )
                second_tags = str(vite.vite_react_assets())

        self.assertIn("assets/first.js", first_tags)
        self.assertIn("assets/second.js", second_tags)
        self.assertNotIn("assets/first.js", second_tags)

    def test_assets_keep_the_names_vite_chunks_import(self):
        # Page chunks import the entry by Vite's filename. If the page loads it under Django's
        # renamed copy, the browser runs it twice and every lazy page goes blank.
        manifest = {"src/main.jsx": {"file": "assets/main-abc.js", "css": ["assets/main-abc.css"]}}

        with mock.patch.object(vite, "_vite_manifest", return_value=manifest):
            with mock.patch(
                "django.contrib.staticfiles.storage.staticfiles_storage.url",
                side_effect=lambda path: f"/static/{path}.renamed",
            ):
                tags = str(vite.vite_react_assets())

        self.assertIn('src="/static/frontend/assets/main-abc.js"', tags)
        self.assertIn('href="/static/frontend/assets/main-abc.css"', tags)


class StaticCachingTests(SimpleTestCase):
    def test_built_and_hashed_files_are_cached_forever(self):
        cached_forever = re.compile(settings.WHITENOISE_IMMUTABLE_FILE_TEST).match

        self.assertTrue(cached_forever("/static/frontend/assets/main-Clm540wM.js"))
        self.assertTrue(cached_forever("/static/admin/css/base.428a30193bdc.css"))
        self.assertFalse(cached_forever("/static/frontend/manifest.json"))
        self.assertFalse(cached_forever("/static/pwa/icon-192.png"))


class BackupStatusDashboardTests(TestCase):
    """Command Center backup card and Needs Attention row (apps/core/backup_status.py)."""

    def setUp(self):
        temporary_directory = TemporaryDirectory()
        self.addCleanup(temporary_directory.cleanup)
        self.log = Path(temporary_directory.name) / "backup.log"
        log_setting = override_settings(BIM_BACKUP_LOG=self.log)
        log_setting.enable()
        self.addCleanup(log_setting.disable)

        # A fixed "now" away from any clock change, in the server's time zone.
        self.now = timezone.make_aware(datetime(2026, 11, 30, 20, 0, 0))
        clock = mock.patch("django.utils.timezone.now", return_value=self.now)
        clock.start()
        self.addCleanup(clock.stop)

        self.admin = get_user_model().objects.create_superuser(
            username="backup-admin", email="backup-admin@example.com", password="test-pass"
        )

    def _line(self, level, age, message="db_prod_daily.sqlite3 verified"):
        stamp = timezone.localtime(self.now - age).strftime("%Y-%m-%d %H:%M:%S")
        return f"{stamp} {level} {message}"

    def _write(self, *lines, encoding="utf-8"):
        # backup.ps1 appends with Add-Content: CRLF line ends and a UTF-8 BOM.
        self.log.write_bytes("".join(f"{line}\r\n" for line in lines).encode(encoding))

    def _result(self, user=None):
        dashboard = build_dashboard(user or self.admin)
        section = next((s for s in dashboard["sections"] if s["key"] == "backups"), None)
        rows = [row for row in dashboard["attention"] if row["key"] == "backup_status"]
        return section, rows

    def _assert_danger(self, value, label_part):
        section, rows = self._result()
        self.assertEqual(section["stats"][0]["value"], value)
        self.assertEqual(section["stats"][0]["tone"], "danger")
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["tone"], "danger")
        self.assertEqual(rows[0]["module"], "system")
        self.assertEqual(rows[0]["count"], 1)
        self.assertIsNone(rows[0]["href"])
        self.assertIn(label_part, rows[0]["label"])

    def test_recent_ok_shows_the_time_and_needs_no_attention(self):
        self._write(self._line("OK", timedelta(hours=7)), encoding="utf-8-sig")

        section, rows = self._result()

        self.assertEqual(section["stats"][0]["label"], "Last backup")
        self.assertEqual(section["stats"][0]["value"], "30 Nov 2026 13:00, OK")
        self.assertIsNone(section["stats"][0]["tone"])
        self.assertEqual(rows, [])

    def test_ok_exactly_15_hours_old_is_still_fine(self):
        self._write(self._line("OK", timedelta(hours=15)))

        self.assertEqual(self._result()[1], [])

    def test_ok_older_than_15_hours_is_danger(self):
        self._write(self._line("OK", timedelta(hours=15, seconds=1)))

        self._assert_danger("30 Nov 2026 04:59, OK", "overdue")

    def test_failed_last_line_is_danger_even_after_a_recent_ok(self):
        self._write(
            self._line("OK", timedelta(hours=7)),
            self._line("FAILED", timedelta(hours=1), "backup share not reachable"),
        )

        self._assert_danger("30 Nov 2026 19:00, FAILED", "failed")

    def test_ok_after_a_failure_clears_the_alert(self):
        self._write(
            self._line("FAILED", timedelta(hours=7), "backup share not reachable"),
            self._line("OK", timedelta(hours=1)),
            "",
        )

        section, rows = self._result()

        self.assertEqual(section["stats"][0]["value"], "30 Nov 2026 19:00, OK")
        self.assertEqual(rows, [])

    def test_only_the_end_of_a_long_log_is_read(self):
        old = self._line("FAILED", timedelta(days=30), "x" * 200)
        self._write(*([old] * 500), self._line("OK", timedelta(hours=1)))

        self.assertEqual(self._result()[1], [])

    def test_missing_log_is_danger(self):
        self._assert_danger("No log found", "missing")

    def test_empty_log_is_danger(self):
        self.log.write_bytes(b"")

        self._assert_danger("Log unreadable", "could not be read")

    def test_unrecognised_last_line_is_danger(self):
        # A multi-line error message leaves a last line without a time or level.
        self._write(self._line("OK", timedelta(hours=1)), "    at line 66 of backup.ps1")

        self._assert_danger("Log unreadable", "could not be read")

    def test_impossible_date_is_danger(self):
        self._write("2026-13-45 99:00:00 OK nonsense")

        self._assert_danger("Log unreadable", "could not be read")

    def test_log_that_cannot_be_opened_is_danger_not_a_crash(self):
        self.log.mkdir()

        self._assert_danger("Log unreadable", "could not be read")

    def test_administrator_group_sees_the_backup_status(self):
        user = get_user_model().objects.create_user(username="backup-lead", password="test-pass")
        user.groups.add(Group.objects.get_or_create(name="Administrator")[0])

        section, rows = self._result(user)

        self.assertIsNotNone(section)
        self.assertEqual(len(rows), 1)

    def test_other_users_see_nothing_about_backups(self):
        for group in ("IT Support", "Viewer"):
            with self.subTest(group=group):
                user = get_user_model().objects.create_user(
                    username=f"backup-{group}", password="test-pass", is_staff=True
                )
                user.groups.clear()
                user.groups.add(Group.objects.get_or_create(name=group)[0])

                self.assertEqual(self._result(user), (None, []))

    def test_default_log_is_the_one_backup_ps1_writes(self):
        from bim import settings as project_settings

        self.assertEqual(
            project_settings.BIM_BACKUP_LOG, project_settings.BASE_DIR / "backups" / "backup.log"
        )


class ProductionConfigCheckTests(SimpleTestCase):
    """`run_production.py --check-config`, the preflight deploy.ps1 runs.

    A copy of the launcher runs in a temporary folder with a made-up
    .env.production, so the real one is never read.
    """

    SECRET = "test-only-secret-value-abc123"

    def _check(self, env_text):
        with TemporaryDirectory() as temporary_directory:
            launcher = Path(temporary_directory) / "run_production.py"
            shutil.copy(Path(settings.BASE_DIR) / "run_production.py", launcher)
            (launcher.parent / "bim").mkdir()
            for name in ("__init__.py", "env_flags.py"):
                shutil.copy(Path(settings.BASE_DIR) / "bim" / name, launcher.parent / "bim" / name)
            if env_text is not None:
                (launcher.parent / ".env.production").write_text(env_text, encoding="utf-8")
            clean_env = {
                key: value for key, value in os.environ.items()
                if not key.startswith(("DJANGO_", "BIM_", "WAITRESS_"))
            }
            return subprocess.run(
                [sys.executable, str(launcher), "--check-config"],
                capture_output=True, text=True, env=clean_env, timeout=60,
            )

    def test_good_config_passes_without_starting_the_server(self):
        result = self._check(f"DJANGO_SECRET_KEY={self.SECRET}\nDJANGO_DEBUG=False\n")

        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("Production config check passed.", result.stdout)
        self.assertNotIn("Starting waitress", result.stderr)
        self.assertNotIn(self.SECRET, result.stdout + result.stderr)

    def test_bad_configs_fail_with_the_reason(self):
        cases = {
            "no file": (None, "not found"),
            "no secret": ("DJANGO_DEBUG=False\n", "DJANGO_SECRET_KEY is missing"),
            "default secret": (
                "DJANGO_SECRET_KEY=django-insecure-abc123\nDJANGO_DEBUG=False\n",
                "insecure development default",
            ),
            "debug on": (f"DJANGO_SECRET_KEY={self.SECRET}\nDJANGO_DEBUG=True\n", "DJANGO_DEBUG is true"),
            "debug missing": (f"DJANGO_SECRET_KEY={self.SECRET}\n", "DJANGO_DEBUG is missing"),
            "debug empty": (f"DJANGO_SECRET_KEY={self.SECRET}\nDJANGO_DEBUG=\n", "must be true, false, 1 or 0"),
            "debug y": (f"DJANGO_SECRET_KEY={self.SECRET}\nDJANGO_DEBUG=y\n", "must be true, false, 1 or 0"),
            "debug ok": (f"DJANGO_SECRET_KEY={self.SECRET}\nDJANGO_DEBUG=ok\n", "must be true, false, 1 or 0"),
        }
        for name, (env_text, reason) in cases.items():
            with self.subTest(name):
                result = self._check(env_text)
                output = result.stdout + result.stderr

                self.assertEqual(result.returncode, 1, output)
                self.assertIn(reason, output)
                self.assertNotIn(self.SECRET, output)
                self.assertNotIn("django-insecure-abc123", output)

    def test_debug_accepts_only_true_false_1_0(self):
        for value in ("false", "FALSE", " 0 ", "False"):
            with self.subTest(value):
                result = self._check(f"DJANGO_SECRET_KEY={self.SECRET}\nDJANGO_DEBUG={value}\n")
                self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_malformed_lines_are_reported_by_line_and_key_only(self):
        result = self._check(
            f"DJANGO_SECRET_KEY={self.SECRET}\n"
            "DJANGO_DEBUG=False\n"
            "BIM_EMAIL_HOST_PASSWORD = spaced-password-xyz\n"
            "bare-password-line-qrs\n"
        )
        output = result.stdout + result.stderr

        self.assertEqual(result.returncode, 0, output)
        self.assertIn("line 3 (key BIM_EMAIL_HOST_PASSWORD)", output)
        self.assertIn("line 4 is not in KEY=value form", output)
        for value in (self.SECRET, "spaced-password-xyz", "bare-password-line-qrs"):
            self.assertNotIn(value, output)

    def test_values_are_never_printed(self):
        # A mistyped line (no "=") is one django-environ would otherwise log in full.
        result = self._check(
            f"DJANGO_SECRET_KEY {self.SECRET}\n"
            "BIM_EMAIL_HOST_PASSWORD: mail-password-xyz\n"
            "BIM_EMAIL_BACKEND=hidden.backend.console.EmailBackend\n"
        )
        output = result.stdout + result.stderr

        self.assertEqual(result.returncode, 1, output)
        for value in (self.SECRET, "mail-password-xyz", "hidden.backend"):
            self.assertNotIn(value, output)
