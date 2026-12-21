"""Closest clients and products for a quotation the importer could not match,
for the review page's pickers. Plain word overlap plus difflib; read-only."""

from difflib import SequenceMatcher

from apps.stock.models import Client, Product

from .matching import _words

LIMIT = 5
MIN_SCORE = 0.3


def _similarity(query, candidate):
    """0..1: the better of character similarity and shared-word share."""
    if not query or not candidate:
        return 0.0
    ratio = SequenceMatcher(None, query, candidate).ratio()
    wanted, have = set(query.split()), set(candidate.split())
    overlap = len(wanted & have) / len(have) if have else 0.0
    if have and have <= wanted:
        overlap = max(overlap, 0.9)  # the whole candidate is named in the query
    return max(ratio, overlap)


def _top(rows):
    rows = [row for row in rows if row["score"] >= MIN_SCORE]
    rows.sort(key=lambda row: (-row["score"], row["id"]))
    return rows[:LIMIT]


def suggest_clients(quotation):
    queries = [text for text in (_words(quotation.client_name), _words(quotation.subject)) if text]
    rows = []
    for client in Client.objects.filter(isactive=True):
        name = _words(client.name)
        score = max((_similarity(query, name) for query in queries), default=0.0)
        rows.append({"id": client.pk, "name": client.name, "score": round(score, 2)})
    return _top(rows)


def product_label(product):
    return " ".join(part for part in (product.model.brand.brandname, product.model.modelname, product.descript) if part)


def suggest_products(lines):
    products = list(Product.objects.filter(isactive=True).select_related("model__brand"))
    prepared = [(product, _words(product_label(product))) for product in products]
    result = []
    for index, line in enumerate(lines):
        query = _words(f"{line.get('description', '')} {line.get('code', '')}")
        rows = [
            {"id": product.pk, "label": product_label(product), "score": round(_similarity(query, label), 2)}
            for product, label in prepared
        ]
        result.append({"index": index, "products": _top(rows)})
    return result
