from django.contrib import admin

from .models import IncomingQuotation


@admin.register(IncomingQuotation)
class IncomingQuotationAdmin(admin.ModelAdmin):
    """Read-only: quotations are reviewed on the Incoming quotations page."""

    list_display = ("quote_number", "client_name", "status", "client_request", "created_at")
    list_filter = ("status",)
    search_fields = ("quote_number", "client_name", "subject", "message_id")

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False
