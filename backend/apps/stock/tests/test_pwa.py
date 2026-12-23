"""The install-as-an-app files: manifest linked from the page, icons present."""

import json
from pathlib import Path

from django.conf import settings
from django.test import TestCase


class InstallableAppTests(TestCase):
    def test_manifest_lists_icons_that_exist(self):
        folder = Path(settings.BASE_DIR) / "static" / "pwa"
        manifest = json.loads((folder / "manifest.webmanifest").read_text(encoding="utf-8"))
        self.assertEqual(manifest["display"], "standalone")
        sizes = {icon["sizes"] for icon in manifest["icons"]}
        self.assertTrue({"192x192", "512x512"} <= sizes)
        for icon in manifest["icons"]:
            self.assertTrue((folder / Path(icon["src"]).name).exists(), icon["src"])

    def test_page_links_the_manifest(self):
        template = (Path(settings.BASE_DIR) / "templates" / "bim" / "react_app.html").read_text(encoding="utf-8")
        self.assertIn('rel="manifest"', template)
        self.assertIn("apple-touch-icon", template)
