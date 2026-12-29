"""Reads accounting's quotation text into a quote number, the client's details
and the hardware lines (description and quantity).

Prices are recognised only so they can be dropped: nothing returned here holds
an amount. Software and services lines are counted in `skipped_lines` and never
become stock lines.

Tuned on two real accounting PDFs (see LAYOUT_* in tests/fixtures.py) and
tolerant of the usual layouts besides (column tables, quantity first or last,
"2 x item" lines, section headings, Type columns, a Category column).
"""

import re

# --- Labels -----------------------------------------------------------------

QUOTE_NUMBER = re.compile(
    r"\b(?:quotation|quote|qtn|qt|proforma)\b\.?\s*"
    r"(?:no\b\.?|nbr\b\.?|num\b\.?|number\b|ref\b\.?|reference\b|id\b|#)?\s*[:#.\-]?\s*#?\s*"
    r"([A-Z0-9][A-Z0-9/_.\-]*\d[A-Z0-9/_.\-]*(?:\s+rev(?:ision)?\.?\s*\d+)?)",
    re.IGNORECASE,
)
# "No.   LB-Q-3985 Rev 2" with no word "quotation" in front of it.
BARE_NUMBER = re.compile(
    r"^\s*(?:no|nr|number)\b\.?\s*[:#]?\s+"
    r"([A-Z0-9][A-Z0-9/_.\-]*\d[A-Z0-9/_.\-]*(?:\s+rev(?:ision)?\.?\s*\d+)?)",
    re.IGNORECASE,
)
PREPARED_FOR = re.compile(r"\bprepared\s+for\b\s*:?", re.IGNORECASE)
# Letterhead lines of our own company, never the client.
VENDOR_LINE = re.compile(r"bim\s*pos|\bmof\b|@|^\s*[\d\s+()/.\-]+$", re.IGNORECASE)
CATEGORY_ROW = re.compile(
    r"^ {0,8}(hardware|equipment|devices|accessor(?:y|ies)|consumables?|supplies"
    r"|software|services?|licen[cs]es?|subscriptions?|support"
    r"|installation|training|maintenance)\s{2,}(\S.*)$",
    re.IGNORECASE,
)
# Category names that are physical things to order.
STOCK_CATEGORIES = re.compile(r"^(?:hardware|equipment|devices|accessor(?:y|ies)|consumables?|supplies)$", re.IGNORECASE)

# --- Kind of document ---------------------------------------------------------

INVOICE_MARK = re.compile(
    r"\b(?:sales|tax|commercial)\s+invoice\b|^\s*invoice\s*(?:no\b|#|number\b|\d)", re.IGNORECASE | re.MULTILINE
)
# A quotation's own number label or title; a mention in a sentence is not enough.
QUOTATION_MARK = re.compile(
    r"\b(?:quotation|quote)\s*(?:no\b|#|number\b|ref\b)|(?:^|\s{2})\s*quotation(?=\s{2}|\s*$)|\bproforma\b",
    re.IGNORECASE | re.MULTILINE,
)
# "SALES INVOICE   26No#   -   1093": the year, then the number at the line's end.
INVOICE_NUMBER = re.compile(r"\binvoice\b\s+(\d{2})\D*?(\d{1,7})\s*$", re.IGNORECASE)
BILLED_TO = re.compile(r"^\s*billed\s+to\b", re.IGNORECASE)
INVOICE_HEADER = re.compile(r"^\s*type\s+qty\b", re.IGNORECASE)
INVOICE_END = re.compile(r"^\s*(?:sub\s*-?\s*total|grand\s+total|total|only|net\s+total)\b", re.IGNORECASE)
QUOTE_NO_CELL = re.compile(r"^quote\s*no", re.IGNORECASE)
# A phone with no label, alone in its column.
BARE_PHONE = re.compile(r"^(\+?\d(?:[\d \-]){5,14}\d)\s*(?:$|[\u00b7\u2022\ufffd])")
# Our own addresses are never a client's.
OWN_EMAIL = re.compile(r"@bimpos\.", re.IGNORECASE)

REVISION = r"(?:\s+r(?:ev(?:ision)?)?\.?\s*\d+)?$"
SHORT_QUOTE = re.compile(r"^(?:QT[- ]?)?(\d{2})-(\d{3,})(?:\.\d+)?(?:-[A-Z]+)?" + REVISION, re.IGNORECASE)
SHORT_UNTAXED = re.compile(r"^(?:[A-Z]{1,4}-)?Q-(\d+)(?:-[A-Z]+)?" + REVISION, re.IGNORECASE)


def short_number(text):
    """The Number kept for a document: "QT26-7629.1-H" -> "26-7629",
    "LB-Q-3985 Rev 2" -> "3985"; anything else is left as written."""
    text = (text or "").strip()
    match = SHORT_QUOTE.match(text)
    if match:
        return f"{match.group(1)}-{match.group(2)}"
    match = SHORT_UNTAXED.match(text)
    return match.group(1) if match else text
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
HARDWARE_SECTION = re.compile(
    r"^(?:hardware|equipment|devices|accessories|consumables)(?:\s+(?:and|&)\s+\w+)?(?:\s+\w+)?$", re.IGNORECASE
)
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


TOTAL_LINE = re.compile(r"^\s*(?:sub\s*-?\s*total|grand\s+total|total)\b", re.IGNORECASE)


# An amount of money: two decimals or a currency sign, so "USB 2.0" or a page
# footer's "14,008" is not one.
MONEY = re.compile(r"\.\d{2}(?!\d)|[$\u20ac\u00a3]\s*\d")


def _has_price(line):
    return any(_is_price(token) and MONEY.search(token) for token in line.split())


def _indent(line):
    return len(line) - len(line.lstrip())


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
            return re.sub(r"\s+", " ", match.group(1)).rstrip(".-/")
    for line in lines:
        match = BARE_NUMBER.match(line)
        if match:
            return re.sub(r"\s+", " ", match.group(1)).rstrip(".-/")
    return ""


def _find_client(lines, end):
    """(name, index of the label line) for the first client label before `end`."""
    for index, line in enumerate(lines[:end]):
        match = PREPARED_FOR.search(line)
        if match:
            # The name sits under the label, in the same column.
            for following in lines[index + 1 : end]:
                if following.strip():
                    column = following[match.start() :].strip() if following[: match.start()].strip() == "" else ""
                    value = _cells(column)[0] if column else (_cells(following)[0] if following.strip() else "")
                    if CONTACT_LINE.match(value) or EMAIL.search(value):
                        value = ""
                    if value:
                        return value, index
                    break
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


def _find_unlabelled_client(lines, end):
    """(name, index) of the first line before the table that is not our own
    letterhead or a quote detail: a quotation that names its client at the top."""
    for index, line in enumerate(lines[:end]):
        if not line.strip() or VENDOR_LINE.search(line) or CONTACT_LINE.match(line):
            continue
        name = _cells(line)[0]
        if re.search(r"[A-Za-z]{2}", name) and not re.search(r"\d", name):
            return name, index
        return "", None
    return "", None


def _bare_phone(lines, block_start, end):
    """A number alone in its column inside the client's block."""
    if block_start is None:
        return ""
    for line in lines[block_start : min(block_start + 8, end)]:
        if "MOF" in line:
            continue
        for cell in _cells(line):
            match = BARE_PHONE.match(cell)
            if match:
                return match.group(1).strip()
    return ""


def _contact(pattern, lines, block_start, end, group=0):
    """The first match in the client's block, else the last one before the table
    (a letterhead usually comes first)."""
    if block_start is not None:
        for line in lines[block_start : min(block_start + 7, end)]:
            match = pattern.search(line)
            if match and not OWN_EMAIL.search(match.group(group)):
                return match.group(group).strip()
    found = ""
    for line in lines[:end]:
        for match in pattern.finditer(line):
            if not OWN_EMAIL.search(match.group(group)):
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
    priced = any(word in {"price", "total", "amount"} for word in words)
    return {
        # Where the quantity column starts in a priced table.
        "quantity_at": line.lower().find(quantity_word) if priced else None,
        "cells": cells if len(cells) >= 3 else None,
        "description": description,
        "quantity": first_index(QUANTITY_WORDS),
        "code": first_index(CODE_WORDS),
        "type": first_index(TYPE_WORDS),
        "quantity_first": words.index(quantity_word) < words.index(description_word),
        "category": first_index({"category"}) is not None,
        # Under a "Description" column a wrapped line continues the name; under a
        # bare "Item" column it is a detail line and not part of the name.
        "wraps": any(
            word in {"description", "designation", "particulars", "details"} for word in words
        ),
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


def _is_detail_line(line, header):
    """A line of an item's description that happens to end in a number
    ("UHD Graphics 730"): no price, and nothing as far right as the QTY column."""
    column = header["quantity_at"]
    if column is None or header["quantity_first"] or _has_price(line):
        return False
    return len(line.rstrip()) < column - 6


def _category_row(line):
    """(category, {description, quantity} or None) for a row that starts with its
    category: "Hardware  Name 3  1  135.00  405.00" is the name, the quantity 3,
    the warranty 1, the unit price and the line amount. The amounts only settle
    which number is the quantity (line amount = quantity x unit price)."""
    match = CATEGORY_ROW.match(line)
    if not match:
        return None
    category = match.group(1).lower()
    tokens = match.group(2).split()
    prices = []
    while tokens and (_is_price(tokens[-1]) or tokens[-1].lower() in CURRENCY_TOKENS):
        if _is_price(tokens[-1]):
            prices.append(float(re.sub(r"[^0-9.]", "", tokens[-1]) or 0))
        tokens.pop()
    numbers = []
    while len(numbers) < 2 and len(tokens) > 1 and _quantity(tokens[-1]) is not None:
        numbers.append(int(float(tokens.pop())))
    numbers.reverse()  # in line order: [quantity, warranty] or [quantity]
    quantity = None
    if len(prices) >= 2 and prices[1] > 0:
        ratio = prices[0] / prices[1]  # prices were read from the right: line / unit
        if ratio >= 1 and abs(ratio - round(ratio)) < 0.005 and round(ratio) in numbers:
            quantity = round(ratio)
            keep = numbers.index(quantity)
            tokens += [str(value) for value in numbers[:keep]]
    # No two amounts, or they do not agree with a number: a person looks.
    if len(prices) < 2:
        quantity = None
    description = _clean_description(" ".join(tokens))
    if not quantity or not re.search(r"[A-Za-z]", description):
        return category, None
    return category, {"description": description, "quantity": quantity}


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


def _row_text(line):
    """An unread row's wording for the review page, with every price taken out."""
    tokens = [token for token in line.split() if not (_is_price(token) or token.lower() in CURRENCY_TOKENS)]
    # Whole-number prices sit at the end of the row and look like any number.
    while tokens and tokens[-1].replace(",", "").isdigit():
        tokens.pop()
    return " ".join(tokens)[:80]


def _read_lines(lines, header_index, header):
    """(stock rows, skipped count) from the table under the header, or from every
    price-carrying row when no header was found."""
    rows, skipped, unread = [], 0, []
    section = None
    previous = None
    in_table = header is not None
    body = lines[header_index + 1 :] if in_table else lines
    header_indent = _indent(lines[header_index]) if in_table else 0
    ended = False
    by_category = bool(header and header.get("category"))
    for line in body:
        if not line.strip():
            continue
        if _header_info(line):
            # A repeated header (next page or next section) starts again.
            section, previous, ended = None, None, False
            continue
        if by_category:
            if re.match(r"^\s*(?:sub\s*-?\s*total|grand\s+total)\b", line, re.IGNORECASE):
                ended = True
            if ended:
                continue
            category = _category_row(line)
            if category is None:
                if _has_price(line):
                    unread.append(_row_text(line))  # a priced row of a kind not understood
                continue  # a description line under a row, a page footer
            name, row = category
            if not STOCK_CATEGORIES.match(name):
                skipped += 1
            elif row is not None:
                rows.append(row)
            else:
                unread.append(_row_text(line))
            continue
        if ended:
            continue
        if TOTAL_LINE.match(line):
            ended, previous = in_table, None
            continue
        if not in_table and TABLE_END.match(line.strip()):
            previous = None
            continue
        # A heading stands left of the rows' wording; detail lines do not.
        indent = _indent(line)
        new_section = _section_of(line) if indent <= 2 or indent < header_indent else None
        if new_section:
            section, previous = new_section, None
            continue
        if in_table and _is_detail_line(line, header):
            row = None
        elif in_table:
            row = _row_from_columns(_cells(line), header) or _row_from_tokens(
                line, header["quantity_first"], header["has_index"]
            )
        else:
            row = _row_from_tokens(line, need_price=True)
        if row is None:
            if in_table and _has_price(line) and not TABLE_END.match(line.strip()) and "subtotal" not in line.lower():
                unread.append(_row_text(line))
                previous = None
                continue
            # A wrapped description continues the line above it.
            if (
                in_table
                and header["wraps"]
                and previous is not None
                and not re.search(r"\d+\.\d", line)
            ):
                previous["description"] = _clean_description(f"{previous['description']} {line}")[:200]
            continue
        if _is_stock_line(row, section):
            row.pop("type", None)
            rows.append(row)
            previous = row
        else:
            skipped += 1
            previous = None
    return rows, skipped, unread


def _read_invoice(lines):
    """(client name, label index, header index, rows, skipped, unread) from a
    sales invoice. A row that is not software or a service is something to
    order; one that cannot be read is counted so a person looks."""
    client, label, header = "", None, None
    for index, line in enumerate(lines):
        if label is None and BILLED_TO.match(line):
            label = index
            for following in lines[index + 1 :]:
                if following.strip():
                    client = "" if INVOICE_HEADER.match(following) else _cells(following)[0]
                    break
        if INVOICE_HEADER.match(line):
            header = index
            break
    rows, skipped, unread = [], 0, []
    if header is None:
        return client, label, header, rows, skipped, [""]
    ended = False
    for line in lines[header + 1 :]:
        text = line.strip()
        if INVOICE_HEADER.match(line):
            ended = False
            continue
        if not text or text.startswith(">"):
            continue
        if INVOICE_END.match(text):
            ended = True
        if ended:
            continue
        cells = _cells(line)
        quantity = _quantity(cells[1]) if len(cells) >= 3 else None
        description = ""
        if quantity is not None:
            description = _clean_description(" ".join(_strip_trailing_prices(cells[2].split())[0]))
        if not description:
            unread.append(_row_text(line))
        elif NON_STOCK_TYPES.match(cells[0]):
            skipped += 1
        else:
            rows.append({"description": description, "quantity": quantity})
    return client, label, header, rows, skipped, unread


def _document_kind(text):
    if INVOICE_MARK.search(text):
        return "invoice"
    return "quotation" if QUOTATION_MARK.search(text) else ""


def parse_quotation_text(text):
    """{kind, quote_number, client_name, client_phone, client_email, lines:
    [{description, quantity, code?}], skipped_lines, unread_lines} for a
    quotation or a sales invoice. `kind` is "" for anything else, and
    `quote_number` is the short Number. Never returns a price."""
    lines = _normalise(text)
    kind = _document_kind("\n".join(lines))
    header_index, header = None, None
    for index, line in enumerate(lines):
        info = _header_info(line)
        if info:
            header_index, header = index, info
            break

    if kind == "invoice" and any(INVOICE_HEADER.match(line) for line in lines):
        client_name, client_index, header_index, rows, skipped, unread = _read_invoice(lines)
        end = header_index
        number = next(
            (f"{m.group(1)}-{m.group(2)}" for m in map(INVOICE_NUMBER.search, lines) if m),
            _find_quote_number(lines),
        )
    else:
        end = header_index if header_index is not None else len(lines)
        client_name, client_index = "", None
        # "Contact / Business    Quote No#  ...": the business is on that line.
        for index, line in enumerate(lines[:end]):
            cells = _cells(line)
            if len(cells) >= 2 and QUOTE_NO_CELL.match(cells[1]):
                client_name, client_index = cells[0], max(index - 1, 0)
                break
        if not client_name:
            client_name, client_index = _find_client(lines, end)
        if not client_name and header is not None:
            client_name, client_index = _find_unlabelled_client(lines, end)
        rows, skipped, unread = _read_lines(lines, header_index, header)
        number = _find_quote_number(lines)

    phone = _contact(PHONE, lines[:end], client_index, end, group=1) if kind != "invoice" else ""
    return {
        "kind": kind,
        "quote_number": short_number(number),
        "client_name": client_name,
        "client_phone": phone or _bare_phone(lines, client_index, end),
        "client_email": _contact(EMAIL, lines, client_index, end),
        "lines": rows,
        "skipped_lines": skipped,
        "unread_lines": len(unread),
        "unread_rows": unread,
    }
