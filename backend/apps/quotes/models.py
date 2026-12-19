from django.conf import settings
from django.db import models
from django.utils import timezone

from apps.stock.models import Client, ClientRequest


class IncomingQuotation(models.Model):
    """One quotation PDF read from accounting's email by `import_quotations`.

    Kept for every email handled, so a message or quote number is never read
    twice. Holds what was read from the PDF without any price: the PDF itself is
    never stored. A quotation that could be matched becomes a client request at
    once (approved, `reviewed_by` empty); the rest wait here (pending) until
    someone creates the request or dismisses it."""

    STATUS_PENDING = "pending"
    STATUS_APPROVED = "approved"
    STATUS_DISMISSED = "dismissed"
    STATUS_CHOICES = [
        (STATUS_PENDING, "Waiting for review"),
        (STATUS_APPROVED, "Request created"),
        (STATUS_DISMISSED, "Dismissed"),
    ]

    message_id = models.CharField("Message-ID", max_length=500, db_index=True)
    attachment_name = models.CharField(max_length=255)
    sender = models.CharField(max_length=254, blank=True)
    subject = models.CharField(max_length=300, blank=True)
    received_at = models.DateTimeField(blank=True, null=True)

    quote_number = models.CharField("Quotation #", max_length=100, blank=True, db_index=True)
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
