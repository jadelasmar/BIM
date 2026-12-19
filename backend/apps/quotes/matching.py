"""Finds the Client and Products a quotation's text names. A match is used only
when exactly one record fits; anything ambiguous is left for review."""

import re

from apps.stock.models import Client, Product

PHONE_DIGITS = 7  # Lebanese local numbers: compare the last seven digits.


def _words(text):
    return re.sub(r"[^a-z0-9]+", " ", (text or "").lower()).strip()


def _compact(text):
    return re.sub(r"[^a-z0-9]", "", (text or "").lower())


def _phone_keys(text):
    keys = set()
    for number in re.split(r"[/,;]|\band\b", text or ""):
        digits = re.sub(r"\D", "", number)
        if len(digits) >= PHONE_DIGITS:
            keys.add(digits[-PHONE_DIGITS:])
    return keys


def _only(candidates):
    candidates = list({candidate.pk: candidate for candidate in candidates}.values())
    return candidates[0] if len(candidates) == 1 else None


def match_client(name="", phone="", email=""):
    """By exact name, else by email, else by phone; None unless exactly one."""
    clients = Client.objects.filter(isactive=True)
    name = " ".join((name or "").split())
    if name:
        found = _only(clients.filter(name__iexact=name))
        if found:
            return found
    email = (email or "").strip()
    if email:
        found = _only(clients.filter(email__iexact=email))
        if found:
            return found
    keys = _phone_keys(phone)
    if keys:
        return _only(
            client for client in clients.exclude(phone="") if _phone_keys(client.phone) & keys
        )
    return None


def _contains_words(haystack, needle):
    return bool(needle) and f" {needle} " in f" {haystack} "


def match_product(description, code="", products=None):
    """The one active product the line names: by code (SKU or barcode), exact
    description, SKU inside the text, brand and model, or every word of the
    product's description. The first rule that finds anything decides; two or
    more candidates there mean no match."""
    if products is None:
        products = list(Product.objects.filter(isactive=True).select_related("model__brand"))
    text = _words(description)
    compact_text = _compact(description)
    compact_code = _compact(code)
    rules = (
        lambda product: compact_code
        and compact_code in {_compact(product.sku), _compact(product.barcode)},
        lambda product: text and _words(product.descript) == text,
        lambda product: len(_compact(product.sku)) >= 6 and _compact(product.sku) in compact_text,
        lambda product: _contains_words(text, _words(product.model.modelname))
        and _contains_words(text, _words(product.model.brand.brandname)),
        lambda product: len(_words(product.descript).split()) >= 2
        and all(_contains_words(text, word) for word in _words(product.descript).split()),
    )
    for rule in rules:
        found = [product for product in products if rule(product)]
        if found:
            return _only(found)
    return None
