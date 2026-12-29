from django.conf import settings
from django.db import models
from django.utils import timezone

from apps.stock.models import Client, ClientRequest, Product


class IncomingQuotation(models.Model):
    """One quotation or sales invoice PDF read from accounting's email by `import_quotations`.

    Kept for every email handled, so a message or quote number is never read
    twice. Holds what was read from the PDF without any price: the PDF itself is
    never stored. A quotation that could be matched becomes a client request at
    once (approved, `reviewed_by` empty); the rest wait here (pending) until
    someone creates the request or dismisses it."""

    STATUS_PENDING = "pending"
    STATUS_APPROVED = "approved"
    STATUS_DISMISSED = "dismissed"
    STATUS_NO_HARDWARE = "no_hardware"
    STATUS_CHOICES = [
        (STATUS_PENDING, "Waiting for review"),
        (STATUS_APPROVED, "Request created"),
        (STATUS_DISMISSED, "Dismissed"),
        (STATUS_NO_HARDWARE, "Nothing to order"),
    ]
    # Still waiting for, or open to, a person's decision.
    OPEN_STATUSES = (STATUS_PENDING, STATUS_NO_HARDWARE)
    KIND_QUOTATION = "quotation"
    KIND_INVOICE = "invoice"
    KIND_CHOICES = [(KIND_QUOTATION, "Quotation"), (KIND_INVOICE, "Invoice")]

    message_id = models.CharField("Message-ID", max_length=500, db_index=True)
    attachment_name = models.CharField(max_length=255)
    sender = models.CharField(max_length=254, blank=True)
    subject = models.CharField(max_length=300, blank=True)
    received_at = models.DateTimeField(blank=True, null=True)

    # Empty when the PDF could not be read.
    kind = models.CharField(max_length=10, choices=KIND_CHOICES, blank=True)
    # The short Number: "26-7629", "26-1093", "3985".
    quote_number = models.CharField("Number", max_length=100, blank=True, db_index=True)
    client_name = models.CharField(max_length=150, blank=True)
    client_phone = models.CharField(max_length=60, blank=True)
    client_email = models.CharField(max_length=254, blank=True)
    # The client found for the text above, if exactly one matched.
    client = models.ForeignKey(
        Client, on_delete=models.SET_NULL, blank=True, null=True, related_name="+"
    )
    # [{"description", "quantity", "code"?, "product": id or null}]: no prices.
    lines = models.JSONField(default=list, blank=True)
    skipped_lines = models.PositiveIntegerField(default=0)
    # Why it could not be read or matched, shown on the review page.
    problem = models.CharField(max_length=300, blank=True)

    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default=STATUS_PENDING)
    client_request = models.ForeignKey(
        ClientRequest, on_delete=models.PROTECT, blank=True, null=True, related_name="+"
    )
    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, blank=True, null=True, related_name="+"
    )
    reviewed_at = models.DateTimeField(blank=True, null=True)
    dismiss_reason = models.CharField(max_length=300, blank=True)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ("-created_at", "-pk")
        constraints = [
            models.UniqueConstraint(
                fields=["message_id", "attachment_name"], name="unique_quotation_per_attachment"
            )
        ]

    def __str__(self):
        return self.quote_number or self.attachment_name


class QuotationAlias(models.Model):
    """Wording remembered from a reviewer's choice: a client name (or email
    subject) or a product description as accounting types it, and the one
    client or product it means. Configuration, not a record: no history, search
    or dashboard entry. `text` is normalized (lower-case words)."""

    KIND_CLIENT = "client"
    KIND_PRODUCT = "product"
    KIND_CHOICES = [(KIND_CLIENT, "Client"), (KIND_PRODUCT, "Product")]

    kind = models.CharField(max_length=10, choices=KIND_CHOICES)
    text = models.CharField(max_length=255)
    client = models.ForeignKey(Client, on_delete=models.CASCADE, blank=True, null=True, related_name="+")
    product = models.ForeignKey(Product, on_delete=models.CASCADE, blank=True, null=True, related_name="+")
    created_at = models.DateTimeField(default=timezone.now)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, blank=True, null=True, related_name="+"
    )

    class Meta:
        constraints = [models.UniqueConstraint(fields=["kind", "text"], name="unique_quotation_alias")]

    def __str__(self):
        return f"{self.kind}: {self.text}"
