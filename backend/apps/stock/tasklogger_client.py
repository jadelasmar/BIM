"""Reads the company list from Tasklogger (api.tasklogger.io) with the configured login.

How Tasklogger's web app signs in (read from its public JavaScript, not guessed):
1. GET  branches/account/<Branch ID, e.g. bimpos.lb>  -> the branch, whose numeric `id` is used below.
2. POST users/login  {"email", "password", "rememberMe": true, "branchId": <that id>}  -> a session cookie.
3. GET  companies?status=open|closed&page=&pageSize=&selectedBranchIds=<that id>&paged=1  -> {"rows", "hasMore"}.
The session is a cookie (the site sends credentials: include), so one cookie-aware opener does all three.

Only five fields of each company leave this module: id, client_id, business_name, is_closed,
is_black_listed. Phones, contacts and the rest are dropped here and never stored.
The password is never logged and never put in an error message.
"""

import http.client
import json
from http.cookiejar import CookieJar
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlencode
from urllib.request import HTTPCookieProcessor, Request, build_opener

from django.conf import settings

TIMEOUT_SECONDS = 20
PAGE_SIZE = 100
MAX_PAGES = 200  # a safety stop: 20,000 companies per status


class TaskloggerError(Exception):
    """A failure whose message is safe to show the user."""


def _build_opener():
    return build_opener(HTTPCookieProcessor(CookieJar()))


def _call(opener, method, path, body=None):
    url = settings.TASKLOGGER_API_URL.rstrip("/") + "/" + path
    data = json.dumps(body).encode() if body is not None else None
    request = Request(
        url, data=data, method=method, headers={"Content-Type": "application/json", "Accept": "application/json"}
    )
    try:
        with opener.open(request, timeout=TIMEOUT_SECONDS) as response:
            raw = response.read()
    except HTTPError as error:
        if error.code in (400, 401, 403) and path == "users/login":
            raise TaskloggerError("Tasklogger would not sign in: check the email and password saved on the server.") from None
        raise TaskloggerError(f"Tasklogger answered with an error (HTTP {error.code}) at {path.split('?')[0]}.") from None
    except (URLError, TimeoutError, OSError, http.client.HTTPException):
        raise TaskloggerError("Could not reach Tasklogger. Try again in a moment.") from None
    try:
        return json.loads(raw) if raw else {}
    except ValueError:
        raise TaskloggerError("Tasklogger sent a reply this page could not read.") from None


def _unwrap(payload):
    """Some replies carry the data under a "data" key, some do not."""
    if isinstance(payload, dict) and isinstance(payload.get("data"), (dict, list)) and "rows" not in payload:
        return payload["data"]
    return payload


def _page(opener, status, branch_id, number):
    query = urlencode(
        {"status": status, "page": number, "pageSize": PAGE_SIZE, "selectedBranchIds": branch_id, "paged": 1}
    )
    payload = _unwrap(_call(opener, "GET", f"companies?{query}"))
    rows = payload.get("rows") if isinstance(payload, dict) else None
    if not isinstance(rows, list):
        raise TaskloggerError("Tasklogger sent a company list in a shape this page does not know.")
    return rows, bool(payload.get("hasMore"))


def _clean(row):
    try:
        return {
            "id": int(row["id"]),
            "client_id": str(row.get("client_id") or "").strip(),
            "business_name": str(row.get("business_name") or "").strip(),
            "is_closed": bool(row.get("is_closed")),
            "is_black_listed": bool(row.get("is_black_listed")),
        }
    except (KeyError, TypeError, ValueError, AttributeError):
        raise TaskloggerError("Tasklogger sent a company this page could not read.") from None


def fetch_companies():
    """Every open and closed company of the configured branch, as plain dicts with the
    five fields above. Raises TaskloggerError (nothing partial is returned)."""
    if not (settings.TASKLOGGER_EMAIL and settings.TASKLOGGER_PASSWORD):
        raise TaskloggerError("The Tasklogger email and password are not saved on the server yet.")
    opener = _build_opener()
    branch = _unwrap(_call(opener, "GET", "branches/account/" + quote(settings.TASKLOGGER_BRANCH_ID, safe="")))
    branch_id = branch.get("id") if isinstance(branch, dict) else None
    if not isinstance(branch_id, int):
        raise TaskloggerError("Tasklogger did not recognise the Branch ID saved on the server.")
    _call(
        opener,
        "POST",
        "users/login",
        {
            "email": settings.TASKLOGGER_EMAIL,
            "password": settings.TASKLOGGER_PASSWORD,
            "rememberMe": True,
            "branchId": branch_id,
        },
    )
    companies = []
    for status in ("open", "closed"):
        for number in range(1, MAX_PAGES + 1):
            rows, more = _page(opener, status, branch_id, number)
            companies.extend(_clean(row) for row in rows)
            if not more:
                break
        else:
            raise TaskloggerError("Tasklogger returned too many pages; the sync stopped.")
    return companies
