"""Command Center provider for quotations read from email: a Needs Attention
row while any waits for review (module "operations", so the Operations page
shows it too). No summary card: the requests they become are counted on the
Client Requests card."""

from django.urls import reverse

from apps.stock import constants as stock_constants

from .models import IncomingQuotation


def incoming_quotations_dashboard(user):
    if not user.has_perm(stock_constants.VIEW_INCOMING_QUOTATION):
        return {"section": None, "attention": []}
    count = IncomingQuotation.objects.filter(status=IncomingQuotation.STATUS_PENDING).count()
    if not count:
        return {"section": None, "attention": []}
    return {
        "section": None,
        "attention": [
            {
                "key": "incoming_quotations_pending",
                "module": "operations",
                "count": count,
                "label": "document from email is waiting for review"
                if count == 1
                else "documents from email are waiting for review",
                # Reviewed on the Orders board.
                "href": reverse("orders")
                if user.has_perm(stock_constants.VIEW_CLIENT_REQUEST)
                else reverse("operations_incoming_quotations"),
                "tone": "warning",
                "icon": "inbox",
            }
        ],
    }
