"""Synthetic quotation texts, as a PDF text extractor might return them.

No real accounting quotation was available when these were written: they cover
the layouts the parser is meant to tolerate, and must be extended with a real
sample (prices replaced) once one is seen.
"""

# Column layout with a "#" column, sections, a vendor letterhead with its own
# phone and email, and totals after the table.
SECTIONED_TABLE = """
BIMPOS s.a.l.
Beirut, Lebanon     Tel: +961 1 111111     Email: sales@bimpos.example
QUOTATION
Quotation No: Q-2026-0042                          Date: 15/12/2026
Customer: Acme Restaurants
Tel: +961 3 123 456
Email: it@acme.example

#    Description                         Qty    Unit Price     Total
Hardware
1    Sunmi T2 POS Terminal               2      $450.00        $900.00
2    Zebra DS22 Scanner                  3      $95.00         $285.00
Software
3    BIMPOS Software License             2      $300.00        $600.00
Services
4    Installation and Training           1      $150.00        $150.00
                                         Subtotal              $1,935.00
                                         VAT 11%               $212.85
                                         Total                 $2,147.85
Terms: 50% advance payment.
"""

# Quantity before the description, the client under "Bill To:" on the next
# line, an unlabelled email, no sections.
QTY_FIRST = """
Quote # 7781
Bill To:
Beta Cafe
Mobile: 03-555 777
beta@cafe.example

Qty   Item                                 Unit Price   Amount
1     Epson TM-T20III Receipt Printer      180.00       180.00
2     Cash Drawer 410                      60.00        120.00
1     Annual support subscription          200.00       200.00
Grand Total 500.00
"""

# Plain extraction: single spaces only, currency codes, upper-case labels,
# a description that wraps onto a second line.
MESSY_PLAIN = """
QUOTATION REF.: QT/2026/118
Date 2026-12-10
CLIENT NAME : Gamma Bakery
Phone 01 234567
E-mail: orders@gamma.example
Description Quantity Price Total
Sunmi V2s Handheld 4 USD 320.00 USD 1,280.00
with charger
Cloud backoffice subscription (12 months) 1 USD 240.00 USD 240.00
Thermal paper rolls 80mm 10 2.50 25.00
Total USD 1,545.00
"""

# No table header at all: "2 x item @ price" lines.
TIMES_LINES = """
Quotation Number: 555
To: Delta Hotel
Items:
2 x Barcode scanner Zebra DS22 @ $95
1 x POS software license @ $300
Total: $490
"""

# An item code column and a Type column; decimal quantities; the client's
# name and phone on one line.
TYPED_COLUMNS = """
Proforma Quotation # PQ-9
Customer Name: Echo Lounge        Customer Tel: +961 70 123 456
Item Code    Description               Type        Qty     Price
SUN-T2       Sunmi T2 Terminal         Hardware    1.00    450.00
LIC-POS      POS License               Software    1.00    300.00
INST         On-site installation      Service     1.00    100.00
"""
