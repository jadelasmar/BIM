"""Strict reading of DJANGO_DEBUG, shared by settings.py and run_production.py.

django-environ would read y, yes, on and ok as true and anything unknown as
false, so a typo could silently turn debug on or off. Only these four spellings
are accepted (case-insensitive, surrounding spaces ignored).
"""

DEBUG_MESSAGE = "DJANGO_DEBUG must be true, false, 1 or 0."


def parse_debug(value):
    """True or False for a DJANGO_DEBUG value; ValueError for anything else."""
    text = (value or "").strip().lower()
    if text in {"true", "1"}:
        return True
    if text in {"false", "0"}:
        return False
    raise ValueError(DEBUG_MESSAGE)
