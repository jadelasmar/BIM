"""Finds the Client and Products a quotation's text names. A match is used only
when exactly one record fits; anything ambiguous is left for review."""

import re

from apps.stock.models import Client, Product

from .models import QuotationAlias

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


ALIAS_MAX = 255
SUBJECT_NAME_MIN = 5


def alias_text(text):
    return _words(text)[:ALIAS_MAX].strip()


def _alias_target(kind, text, field):
    text = alias_text(text)
    if not text:
        return None
    alias = QuotationAlias.objects.filter(kind=kind, text=text).select_related(field).first()
    target = getattr(alias, field, None) if alias else None
    return target if target is not None and target.isactive else None


def _client_named_in(subject, clients):
    """The one client whose whole name (5+ characters) is in the subject."""
    text = _words(subject)
    if not text:
        return None
    return _only(
        client
        for client in clients
        if len(_words(client.name)) >= SUBJECT_NAME_MIN and _contains_words(text, _words(client.name))
    )


def match_client(name="", phone="", email="", subject=""):
    """The company in the email's title first (a remembered choice for that
    title, else a client named in it): the printed name is often a person. Then
    the printed name (remembered or exact), email, phone. None unless exactly one."""
    clients = Client.objects.filter(isactive=True)
    found = (
        _alias_target(QuotationAlias.KIND_CLIENT, subject, "client")
        or _client_named_in(subject, clients)
        or _alias_target(QuotationAlias.KIND_CLIENT, name, "client")
    )
    if found:
        return found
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
        found = _only(client for client in clients.exclude(phone="") if _phone_keys(client.phone) & keys)
        if found:
            return found
    return None


def _contains_words(haystack, needle):
    return bool(needle) and f" {needle} " in f" {haystack} "


def match_product(description, code="", products=None):
    """The one active product the line names: a remembered alias of the
    description first, then by code (SKU or barcode), exact
    description, SKU inside the text, brand and model, or every word of the
    product's description. The first rule that finds anything decides; two or
    more candidates there mean no match."""
    remembered = _alias_target(QuotationAlias.KIND_PRODUCT, description, "product")
    if remembered:
        return remembered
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
