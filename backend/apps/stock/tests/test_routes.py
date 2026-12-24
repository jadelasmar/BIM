"""Every route works: each Django page URL renders the React shell, each API GET
answers without a server error, and every page path the frontend links to has a
React route (AppRouter.jsx) and a Django URL."""

import re

from django.contrib.auth.models import User
from django.test import SimpleTestCase, TestCase
from django.urls import URLPattern, get_resolver, resolve
from django.urls.exceptions import Resolver404

from apps.core import urls as core_urls
from apps.quotes import api_urls as quotes_api_urls

from .. import api_urls as stock_api_urls
from ..roles import prepare_bimpos_groups
from .helpers import FRONTEND_SRC, REACT_APP_SOURCE

# Django page URLs that are not React pages.
NON_SHELL_ROUTES = {"command_center_data"}


def _sample_path(prefix, pattern):
    """The pattern's route with every converter filled in with 1."""
    route = re.sub(r"<(?:\w+:)?\w+>", "1", str(pattern.pattern))
    return f"{prefix}{route}"


def _get_patterns(urlpatterns):
    return [pattern for pattern in urlpatterns if isinstance(pattern, URLPattern)]


def _react_route_matchers():
    """The match rules of AppRouter.jsx's appRoutes, as Python callables."""
    source = REACT_APP_SOURCE.read_text(encoding="utf-8")
    matchers = []
    for rule in re.findall(r"match: \(path\) => (.+?),?\n", source):
        rule = rule.strip().rstrip(",")
        if match := re.fullmatch(r'path\.startsWith\("([^"]+)"\)', rule):
            matchers.append(lambda path, prefix=match.group(1): path.startswith(prefix))
        elif match := re.fullmatch(r'path === "([^"]+)"', rule):
            matchers.append(lambda path, exact=match.group(1): path == exact)
        elif match := re.fullmatch(r"/(.+)/\.test\(path\)", rule):
            pattern = re.compile(match.group(1).replace("\\/", "/"))
            matchers.append(lambda path, pattern=pattern: bool(pattern.search(path)))
        else:
            raise AssertionError(f"Unknown AppRouter match rule: {rule}")
    return matchers


def _has_react_route(path):
    return path == "/" or any(matcher(path) for matcher in _react_route_matchers())


class DjangoRouteTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        administrator = prepare_bimpos_groups().get(name="Administrator")
        cls.user = User.objects.create_user(username="route-admin", password="test-pass")
        cls.user.groups.add(administrator)

    def setUp(self):
        self.client.force_login(self.user)

    def test_every_page_url_renders_the_react_shell(self):
        for pattern in _get_patterns(core_urls.urlpatterns):
            if pattern.name in NON_SHELL_ROUTES:
                continue
            path = _sample_path("/", pattern)
            with self.subTest(path=path):
                response = self.client.get(path)

                self.assertEqual(response.status_code, 200)
                self.assertContains(response, 'id="bim-nexus-root"')
                self.assertTrue(_has_react_route(path), f"No AppRouter route for {path}")

    def test_every_api_get_answers_without_a_server_error(self):
        api_patterns = [
            ("/api/stock/", pattern) for pattern in _get_patterns(stock_api_urls.urlpatterns)
        ] + [("/api/quotes/", pattern) for pattern in _get_patterns(quotes_api_urls.urlpatterns)]
        api_patterns.append(("/", next(p for p in core_urls.urlpatterns if p.name == "command_center_data")))

        for prefix, pattern in api_patterns:
            path = _sample_path(prefix, pattern)
            with self.subTest(path=path):
                response = self.client.get(path)

                self.assertLess(response.status_code, 500)
                if "<" not in str(pattern.pattern):
                    # Parameterless GETs are list or lookup endpoints: they answer,
                    # unless the view only takes POST (405) or needs a query
                    # parameter (400: record history and signatures).
                    self.assertIn(response.status_code, (200, 400, 405))

    def test_initial_data_routes_and_navigation_resolve_to_pages(self):
        initial_data = self.client.get("/").context["initial_data"]
        hrefs = list(initial_data["routes"].values())
        hrefs += [item["href"] for item in initial_data["navigation"]["primary"] if item.get("href")]

        for href in hrefs:
            path = href.split("?")[0]
            with self.subTest(href=href):
                resolve(path)
                self.assertTrue(_has_react_route(path), f"No AppRouter route for {path}")


class FrontendRouteSourceTests(SimpleTestCase):
    def test_every_app_route_page_component_exists(self):
        source = REACT_APP_SOURCE.read_text(encoding="utf-8")
        imports = {}
        for names, module in re.findall(r'import\s*\{([^}]+)\}\s*from\s*"([^"]+)"', source):
            for name in names.split(","):
                imports[name.strip()] = module
        # Pages the router loads on demand: const Page = lazy(() => import("path").then(...)).
        for name, module in re.findall(r'const\s+(\w+)\s*=\s*lazy\(\(\)\s*=>\s*import\("([^"]+)"\)', source):
            imports[name] = module

        for component in set(re.findall(r"<(\w+Page|CommandCenter)\b", source)):
            with self.subTest(component=component):
                self.assertIn(component, imports)
                module_path = (REACT_APP_SOURCE.parent / f"{imports[component]}.jsx").resolve()
                self.assertTrue(module_path.exists(), module_path)
                self.assertRegex(
                    module_path.read_text(encoding="utf-8"),
                    rf"export (?:default )?function {component}\b",
                )

    def test_every_frontend_page_link_has_a_route(self):
        link = re.compile(
            r"""["'`](/(?:operations|inventory|orders|serial-lookup|clients|suppliers|settings|assets|knowledge-base)"""
            r"""(?:/[^"'`\s?]*)?)"""
        )
        paths = set()
        for path in FRONTEND_SRC.rglob("*.js*"):
            for href in link.findall(path.read_text(encoding="utf-8")):
                paths.add(re.sub(r"\$\{[^}]+\}", "1", href))

        self.assertGreater(len(paths), 30)
        resolver = get_resolver()
        for path in sorted(paths):
            with self.subTest(path=path):
                self.assertTrue(_has_react_route(path), f"No AppRouter route for {path}")
                if path.endswith("/"):
                    try:
                        resolver.resolve(path)
                    except Resolver404:
                        self.fail(f"No Django URL for {path}")
