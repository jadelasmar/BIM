"""Synthetic quotation texts, as a PDF text extractor might return them.

The first seven are synthetic layouts the parser is meant to tolerate. The last
two (LAYOUT_PREPARED_FOR, LAYOUT_CATEGORY_COLUMN) are copied from real accounting
PDFs as pypdf extracts them, with every price replaced by a dummy number and the
client's name, phone and email replaced.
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


# Real layout A (letterhead top right, "PREPARED FOR" block, one table per
# section, each with its own header row). "\ufffd" is how the extractor shows
# the dot and dash glyphs.
LAYOUT_PREPARED_FOR = """
                                                                                                                  BIM POS SARL

QUOTATION                                                            PREPARED FOR
                                                                     Sample Client
No.            LB-Q-1234 Rev 2                                       \ufffd sample@client.example
Date           14/12/2026
Valid until    16/12/2026
Sales rep      Sales Rep \ufffd +961 1 000000



               ITEM                                                   QTY         UNIT PRICE     DISCOUNT                 TOTAL


    SOFTWARE

               BIM POS Silverlight Inv.                                  1          $111.00               \ufffd           $111.00
               Delivery + Take-away + Dine In + Pickup
               Customized Floor plans and Table Sections
               Product info displayed from the POS
               (nutrition info, ingredients, method of
               preparation...) Display product pictures on
               the screen Unlimited print channels per
               Reports and Dashboards (200+ Reports)

                Warranty  1 year

                                                                                                 Software \ufffd Subtotal    $111.00
               ITEM                                                   QTY        UNIT PRICE     DISCOUNT                 TOTAL


    HARDWARE

               Cashdrawer                                               1            $22.00              \ufffd             $22.00
               Metal Cashdrawer, Metal dividers, Black
               Color
               Xprinter XP-T80A Receipt Printer                         2            $33.00              \ufffd             $66.00
               Thermal receipt printer, USB and LAN

                                                                                                 Hardware \ufffd Subtotal    $88.00


    SERVICES

               Installation & Training with                             1
               Implementation
               Project Management
               Training
               3 sessions


                                                                 Subtotal                                              $199.00

                                                                    Total                                         $199.00





 DELIVERY                                    VALIDITY                                    PAYMENT
 15 days                                     16/12/2026                                  100% upon approval

TERMS & CONDITIONS

 1. Payment by cash must be 100% in advance.
 2. Support is available 24/7.
 3. Prices may change after the validity period.

Prepared by \ufffd Sales Rep                                           Signed by  Sample Client \ufffd 14/12/2026
"""

# Real layout B (company name at the top, no label; every row starts with its
# category; the quantity sits after the name and is followed by the warranty
# column, then unit price and line amount; the description is repeated under
# the row; the header is repeated on page 2).
LAYOUT_CATEGORY_COLUMN = """
                                                                                                                                                                                                        BIM POS Sarl
                                                                                                                                                                                                                  MOF 1617503-601
                                                                                                                                                                                                              finance@bimpos.example




Demo Grill
DEMO GRILL                                                                                                                                          Quote No#                                            QT26-1234.1-SH
                                                                                                                                                    Date                                                      08/12/2026
Main Branch                                                                                                                                         Prepared by                                                     Sales Rep
                                                                                                                                                    Validity                                      30 days         till 07/01/2027
                                                                                                                                                                                                    45 daysDelivery   till 22/01/2027

CATEGORY                  QTY  ITEM DESCRIPTION                                                                     WAR                                       LINE AMOUNTUNIT PRICE
Software                                  BIM POS Masterdine Station / Year 1                                                                           1                  11.00                           11.00
                                            Safe and Secure Terminals (Employee Theft Proof Garanteed)
                                            Delivery + Take-away + Dine In + Pickup
                                            Printing alert when out of paper, breakdown or failure with
                                            Auto-redirection option on Failure
Software                                  BIM Dispatcher/ Year 1                                                                                        1                  22.00                           22.00
Hardware                                 Xprinter XP-T80A Receipt Printer 3                                                                             1                  33.00                           99.00
                                            Xprinter XP-T80A Receipt Printer
Hardware                                 Metal Cashdrawer                                                                                               1                  44.00                           44.00
                                            Metal Cashdrawer


Services                                    Turnkey Implemnt. Training, Project & Success  1                                                                               55.00                           55.00
                                            Mgmt
                                            Comprehensive end-to-end service including technical meetings,
                                            operational gap assessment, tailored system setup, user onboarding,


# 14,008                                                                                                                                                                                                                  Page 1 of 2
                                                                                                                                                                                           BIM POS Sarl
                                                                                                                                                                                                    MOF 1617503-601
                                                                                                                                                                                                 finance@bimpos.example




Demo Grill
DEMO GRILL                                                                                                                               Quote No#                                         QT26-1234.1-SH
                                                                                                                                          Date                                                      08/12/2026
Main Branch                                                                                                                               Prepared by                                                  Sales Rep

CATEGORY                  QTY  ITEM DESCRIPTION                                                                                                                    LINE AMOUNTUNIT PRICE


                                                                                                                                       Sub Total                                             231.00USD
                                                                                                                                       Grand Total TTC                                                     USD 231.00
Payment Terms                      100% upon approval
"""

# Real layout C, sales invoices (posinvoice): the number is split around "No#",
# the client sits under "BILLED TO", every row is type, quantity, name, prices.
INVOICE_SERVICES = """
            SALES INVOICE            26No#            -     1234
BILLED TO            Date            27/11/2026
Sample Baker
GHANA -
  TYPE            QTY            U. PRICE    REMARKSPRODUCT DESCRIPTIONTotal
    Services            1     Integration Cost            11.00            11.00
            >  E-Vat
            Total            11.00   USD
            only eleven and xx / 100 USD            Net Total            USD 11.00
            No Refund/Exchange on Hardware
            Software Refund/Exchange 15 days from software installation date or first training date whichever comes first.
"""

INVOICE_HARDWARE = """
            SALES INVOICE            26No#            -     1235
BILLED TO            Date            03/12/2026
Sample Cafe
BEIRUT -
70000000
  TYPE            QTY            U. PRICE    REMARKSPRODUCT DESCRIPTIONTotal
    Software            1     BIM POS System            11.00            11.00
            >   per year
    Hardware            2     Xprinter XP-T80A Receipt Printer            22.00            44.00
    Accessories            10     Thermal Receipt Rolls            1.00            10.00
            Total            65.00   USD
"""

# Layout B with a contact above the business name and only an accessory row.
LAYOUT_ACCESSORIES = """
            BIM POS Sarl
            MOF 1617503-601
            finance@bimpos.com
Sample Person
Sample Cafe Jal            Quote No#            QT26-1239.1-H
            Date            30/11/2026
            Prepared by            Sales Rep
70000001            Validity            30 days        till 30/12/2026
person@client.example            45 daysDeliverytill 14/01/2027
CATEGORY            QTY  ITEM DESCRIPTION            WAR            LINE AMOUNTUNIT PRICE
Accessories            Thermal Receipt Rolls 45 meters, 6cm diameter 1            1            55.00            55.00
            Sub Total            55.00USD
"""
