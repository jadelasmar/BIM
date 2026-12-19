"""Reads accounting's quotation text into a quote number, the client's details
and the hardware lines (description and quantity).

Prices are recognised only so they can be dropped: nothing returned here holds
an amount. Software and services lines are counted in `skipped_lines` and never
become stock lines.

Built without a real quotation sample: it tolerates the usual layouts (column
tables, quantity first or last, "2 x item" lines, section headings, Type
columns) and must be tuned on a real accounting PDF.
"""

import re

# --- Labels -----------------------------------------------------------------

QUOTE_NUMBER = re.compile(
    r"\b(?:quotation|quote|qtn|qt|proforma)\b\.?\s*"
    r"(?:no\b\.?|nbr\b\.?|num\b\.?|number\b|ref\b\.?|reference\b|id\b|#)?\s*[:#.\-]?\s*#?\s*"
    r"([A-Z0-9][A-Z0-9/_.\-]*\d[A-Z0-9/_.\-]*)",
    re.IGNORECASE,
)
CLIENT_LABEL = re.compile(
    r"^(?:customer|client|company)(?:\s*name)?(?!\s*(?:code|id|no|tel|phone|mobile|e-?mail)\b)\s*[:\-]?\s*(.*)$"
    r"|^(?:bill(?:ed)?\s*to|sold\s*to|to|attention|attn)\s*:\s*(.*)$",
    re.IGNORECASE,
)
PHONE = re.compile(
    r"\b(?:tel(?:ephone)?|phone|mobile|mob|cell(?:ular)?|gsm|whatsapp|contact\s*(?:no|number))\b\.?"
    r"\s*(?:no\b\.?|number\b|#)?\s*[:\-]?\s*"
    r"(\+?\d(?:[\d\-/().]|\s(?!\s)){5,}\d)",
    re.IGNORECASE,
)
EMAIL = re.compile(r"[\w.+\-]+@[\w\-]+(?:\.[\w\-]+)+")
# Text after the client's name on the same line that belongs to another label.
TRAILING_LABEL = re.compile(
    r"\s+(?:date|tel(?:ephone)?|phone|mobile|e-?mail|customer\s+tel)\b.*$", re.IGNORECASE
)
CONTACT_LINE = re.compile(
    r"^\s*(?:tel(?:ephone)?|phone|mobile|mob|cell|gsm|e-?mail|fax|date)\b", re.IGNORECASE
)

# --- Table ------------------------------------------------------------------

DESCRIPTION_WORDS = {"description", "item", "items", "product", "products", "designation", "particulars", "details"}
QUANTITY_WORDS = {"qty", "qty.", "quantity", "quantities", "qte"}
INDEX_WORDS = {"#", "no", "no.", "n°", "sn", "s/n", "sr", "sr.", "line", "item", "ser"}
CODE_WORDS = {"code", "item code", "sku", "part", "part no", "part no.", "ref", "reference", "model"}
TYPE_WORDS = {"type", "category", "kind"}

# A table ends at its totals or the terms under it.
TABLE_END = re.compile(
    r"^(?:sub\s*-?\s*total|grand\s+total|total|vat|tax|discount|net\s+amount|amount\s+in\s+words"
    r"|terms|payment|validity|valid\s+until|bank|signature|prepared\s+by|thank\s+you)\b",
    re.IGNORECASE,
)
HARDWARE_SECTION = re.compile(r"^(?:hardware|equipment|devices)(?:\s+\w+)?$", re.IGNORECASE)
OTHER_SECTION = re.compile(
    r"^(?:software|licen[cs]es?|services?|installation|training|support|subscriptions?|maintenance)"
    r"(?:\s+(?:and|&)\s+\w+)?(?:\s+\w+)?$",
    re.IGNORECASE,
)
NON_STOCK_WORDS = re.compile(
    r"\b(?:software|licen[cs]es?|subscriptions?|services?|installation|install|training|support"
    r"|maintenance|set-?up|configuration|consult\w*|hosting|labou?r|annual|monthly)\b",
    re.IGNORECASE,
)
NON_STOCK_TYPES = re.compile(r"^(?:software|services?|licen[cs]es?|subscriptions?)$", re.IGNORECASE)

CURRENCY_TOKENS = {"usd", "lbp", "eur", "us$", "$", "€", "£", "lb", "l.l.", "ll"}
UNIT_WORDS = {"pcs", "pc", "pce", "units", "unit", "ea", "each", "nos", "no", "x"}
QUANTITY = re.compile(r"^\d{1,5}(?:\.0+)?$")
PRICE = re.compile(
    r"^(?:[$€£]|usd|lbp|eur)?\s*-?(?:\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+\.\d{1,3})(?:[$€£]|usd|lbp)?$"
    r"|^(?:[$€£]|usd|lbp|eur)\s*\d+$|^\d+\s*(?:[$€£])$",
    re.IGNORECASE,
)
TIMES_LINE = re.compile(r"^(\d{1,5})\s*[x×]\s+(.+)$", re.IGNORECASE)
COLUMN_SPLIT = re.compile(r"\s{2,}")


# Some patterns above take time quadratic in a line's length; a quotation's
# lines are short, so a hostile PDF's enormous line or text is cut first.
MAX_TEXT_LENGTH = 300_000
MAX_LINE_LENGTH = 500


def _normalise(text):
    text = (text or "")[:MAX_TEXT_LENGTH].replace("\r\n", "\n").replace("\r", "\n")
    text = text.replace("\u00a0", " ").replace("\t", "    ")
    return [line[:MAX_LINE_LENGTH].rstrip() for line in text.split("\n")]


def _cells(line):
    return [cell.strip() for cell in COLUMN_SPLIT.split(line.strip()) if cell.strip()]


def _quantity(token):
    token = token.strip()
    if QUANTITY.match(token):
        value = int(float(token))
        return value if value > 0 else None
    return None


def _is_price(token):
    return bool(PRICE.match(token.strip()))


def _clean_description(text):
    text = re.sub(r"\s+@.*$", "", text)  # "2 x scanner @ $95"
    text = re.sub(r"\s+", " ", text).strip(" -•*:\t")
    return text


# --- Header fields ------------------------------------------------------------


def _find_quote_number(lines):
    for line in lines:
        match = QUOTE_NUMBER.search(line)
        if match:
            return match.group(1).rstrip(".-/")
    return ""


def _find_client(lines, end):
    """(name, index of the label line) for the first client label before `end`."""
    for index, line in enumerate(lines[:end]):
        match = CLIENT_LABEL.match(line.strip())
        if not match:
            continue
        value = (match.group(1) if match.group(1) is not None else match.group(2)) or ""
        value = _cells(value)[0] if _cells(value) else ""
        value = TRAILING_LABEL.sub("", value).strip(" :-")
        if not value:
            for following in lines[index + 1 : end]:
                if following.strip():
                    if not CONTACT_LINE.match(following) and not EMAIL.search(following):
                        value = _cells(following)[0]
                    break
        if CONTACT_LINE.match(value):
            value = ""
        return value, index
    return "", None


def _contact(pattern, lines, block_start, end, group=0):
    """The first match in the client's block, else the last one before the table
    (a letterhead usually comes first)."""
    if block_start is not None:
        for line in lines[block_start : min(block_start + 7, end)]:
            match = pattern.search(line)
            if match:
                return match.group(group).strip()
    found = ""
    for line in lines[:end]:
        for match in pattern.finditer(line):
            found = match.group(group).strip()
    return found


# --- Lines --------------------------------------------------------------------


def _header_info(line):
    """Column layout of a table header line, or None if it is not one."""
    lowered = line.strip().lower()
    words = re.findall(r"[a-z#°/.]+", lowered)
    if not any(word in DESCRIPTION_WORDS for word in words):
        return None
    if not any(word in QUANTITY_WORDS for word in words):
        return None
    cells = [cell.lower() for cell in _cells(line)]

    def first_index(names):
        for position, cell in enumerate(cells):
            if cell in names or cell.rstrip(".") in names:
                return position
        return None

    # "Description" beats "Item", which is often the line number or code column.
    strong = DESCRIPTION_WORDS - {"item", "items"}
    description = None
    for names in (strong, DESCRIPTION_WORDS):
        description = next(
            (
                position
                for position, cell in enumerate(cells)
                if cell not in CODE_WORDS and any(word in names for word in cell.split())
            ),
            None,
        )
        if description is not None:
            break
    quantity_word = next(word for word in words if word in QUANTITY_WORDS)
    description_word = next(
        (word for word in words if word in strong),
        next(word for word in words if word in DESCRIPTION_WORDS),
    )
    first_word = words[0] if words else ""
    return {
        "cells": cells if len(cells) >= 3 else None,
        "description": description,
        "quantity": first_index(QUANTITY_WORDS),
        "code": first_index(CODE_WORDS),
        "type": first_index(TYPE_WORDS),
        "quantity_first": words.index(quantity_word) < words.index(description_word),
        "has_index": first_word in INDEX_WORDS and first_word != description_word,
    }


def _row_from_columns(cells, header):
    """{description, quantity, code, type} when the row lines up with the header."""
    if not header["cells"] or len(cells) != len(header["cells"]):
        return None
    if header["description"] is None or header["quantity"] is None:
        return None
    quantity = _quantity(cells[header["quantity"]])
    description = _clean_description(cells[header["description"]])
    if quantity is None or not re.search(r"[A-Za-z]", description):
        return None
    row = {"description": description, "quantity": quantity}
    if header["code"] is not None and header["code"] != header["description"]:
        row["code"] = cells[header["code"]]
    if header["type"] is not None:
        row["type"] = cells[header["type"]]
    return row


def _strip_trailing_prices(tokens):
    tokens = list(tokens)
    removed = 0
    while tokens and (_is_price(tokens[-1]) or tokens[-1].lower() in CURRENCY_TOKENS):
        if _is_price(tokens[-1]):
            removed += 1
        tokens.pop()
    return tokens, removed


def _row_from_tokens(line, quantity_first=False, has_index=False, need_price=False):
    """{description, quantity} from a row whose columns are not separable."""
    stripped = line.strip()
    times = TIMES_LINE.match(stripped)
    if times:
        description = _clean_description(times.group(2))
        description = " ".join(_strip_trailing_prices(description.split())[0])
        return {"description": description, "quantity": int(times.group(1))} if description else None

    tokens = stripped.split()
    if has_index and len(tokens) > 2 and _quantity(tokens[0]) is not None:
        tokens = tokens[1:]
    tokens, prices = _strip_trailing_prices(tokens)
    if need_price and not prices:
        return None
    if len(tokens) < 2:
        return None
    if quantity_first:
        quantity = _quantity(tokens[0])
        description = tokens[1:]
    else:
        if tokens[-1].lower() in UNIT_WORDS and len(tokens) > 2:
            tokens = tokens[:-1]
        quantity = _quantity(tokens[-1])
        description = tokens[:-1]
    if quantity is None:
        return None
    description = _clean_description(" ".join(description))
    if not description or not re.search(r"[A-Za-z]", description):
        return None
    return {"description": description, "quantity": quantity}


def _is_stock_line(row, section):
    """Hardware stays; software, licences and services never become stock lines."""
    row_type = (row.get("type") or "").strip()
    if row_type:
        return not NON_STOCK_TYPES.match(row_type)
    if section == "hardware":
        return True
    if section == "other":
        return False
    return not NON_STOCK_WORDS.search(row["description"])


def _section_of(line):
    text = line.strip().rstrip(":").strip()
    if not text or re.search(r"\d", text):
        return None
    if HARDWARE_SECTION.match(text):
        return "hardware"
    if OTHER_SECTION.match(text):
        return "other"
    return None


def _read_lines(lines, header_index, header):
    """(stock rows, skipped count) from the table under the header, or from every
    price-carrying row when no header was found."""
    rows, skipped = [], 0
    section = None
    previous = None
    in_table = header is not None
    body = lines[header_index + 1 :] if in_table else lines
    for line in body:
        if not line.strip():
            continue
        if TABLE_END.match(line.strip()):
            if in_table:
                break
            previous = None
            continue
        new_section = _section_of(line)
        if new_section:
            section, previous = new_section, None
            continue
        if in_table:
            row = _row_from_columns(_cells(line), header) or _row_from_tokens(
                line, header["quantity_first"], header["has_index"]
            )
        else:
            row = _row_from_tokens(line, need_price=True)
        if row is None:
            # A wrapped description continues the line above it.
            if in_table and previous is not None and not re.search(r"\d+\.\d", line):
                previous["description"] = _clean_description(f"{previous['description']} {line}")[:200]
            continue
        if _is_stock_line(row, section):
            row.pop("type", None)
            rows.append(row)
            previous = row
        else:
            skipped += 1
            previous = None
    return rows, skipped


def parse_quotation_text(text):
    """{quote_number, client_name, client_phone, client_email, lines:
    [{description, quantity, code?}], skipped_lines}. Never returns a price."""
    lines = _normalise(text)
    header_index, header = None, None
    for index, line in enumerate(lines):
        info = _header_info(line)
        if info:
            header_index, header = index, info
            break
    end = header_index if header_index is not None else len(lines)

    client_name, client_index = _find_client(lines, end)
    rows, skipped = _read_lines(lines, header_index, header)
    return {
        "quote_number": _find_quote_number(lines),
        "client_name": client_name,
        "client_phone": _contact(PHONE, lines, client_index, end, group=1),
        "client_email": _contact(EMAIL, lines, client_index, end),
        "lines": rows,
        "skipped_lines": skipped,
    }
