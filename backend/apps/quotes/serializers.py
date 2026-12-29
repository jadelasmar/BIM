from django.core.exceptions import ValidationError as DjangoValidationError
from django.urls import reverse
from rest_framework import serializers

from apps.stock.models import Client, ClientRequest, Product
from apps.stock.serializers import ClientRequestLineInputSerializer

from .models import IncomingQuotation
from .services import OPEN_ORDER, order_sharing_items


class IncomingQuotationSerializer(serializers.ModelSerializer):
    """What was read from the quotation (never a price) and what became of it."""

    status_label = serializers.CharField(source="get_status_display", read_only=True)
    client_label = serializers.SerializerMethodField()
    lines = serializers.SerializerMethodField()
    client_request_number = serializers.CharField(source="client_request.request_number", read_only=True, default=None)
    client_request_href = serializers.SerializerMethodField()
    reviewed_by_name = serializers.SerializerMethodField()
    matching_request = serializers.SerializerMethodField()

    class Meta:
        model = IncomingQuotation
        fields = (
            "id",
            "attachment_name",
            "kind",
            "matching_request",
            "sender",
            "subject",
            "received_at",
            "quote_number",
            "client_name",
            "client_phone",
            "client_email",
            "client",
            "client_label",
            "lines",
            "skipped_lines",
            "problem",
            "status",
            "status_label",
            "client_request",
            "client_request_number",
            "client_request_href",
            "reviewed_by_name",
            "reviewed_at",
            "dismiss_reason",
            "created_at",
        )
        read_only_fields = fields

    def get_matching_request(self, obj):
        """The open order a waiting document could belong to; only when nothing
        else is wrong with it, so linking never drops an unread item."""
        if obj.status != IncomingQuotation.STATUS_PENDING or not obj.problem.startswith(OPEN_ORDER):
            return None
        order = order_sharing_items(obj.client, obj.lines)
        if order and order.status not in order.OPEN_STATUSES:
            order = None
        return {"id": order.pk, "request_number": order.request_number} if order else None

    def get_client_label(self, obj):
        return obj.client.name if obj.client_id else ""

    def get_lines(self, obj):
        names = self.context.setdefault("product_names", {})
        missing = {line.get("product") for line in obj.lines} - set(names) - {None}
        if missing:
            names.update(
                (product.pk, product.descript) for product in Product.objects.filter(pk__in=missing)
            )
        return [
            {
                "description": line.get("description", ""),
                "quantity": line.get("quantity", 1),
                "code": line.get("code", ""),
                "product": line.get("product"),
                "product_name": names.get(line.get("product"), ""),
            }
            for line in obj.lines
        ]

    def get_client_request_href(self, obj):
        if not obj.client_request_id:
            return None
        return reverse("operations_client_request_detail", kwargs={"pk": obj.client_request_id})

    def get_reviewed_by_name(self, obj):
        if not obj.reviewed_by_id:
            return ""
        return obj.reviewed_by.get_full_name().strip() or obj.reviewed_by.get_username()


class QuotationLineInputSerializer(ClientRequestLineInputSerializer):
    # The quotation line's wording, so the choice can be remembered.
    description = serializers.CharField(required=False, allow_blank=True, max_length=300)


class CreateRequestFromQuotationSerializer(serializers.Serializer):
    """The reviewer's client and products for the request."""

    client = serializers.PrimaryKeyRelatedField(
        queryset=Client.objects.filter(isactive=True), required=False, allow_null=True
    )
    client_name_input = serializers.CharField(required=False, allow_blank=True, max_length=150)
    request_date = serializers.DateField(required=False, allow_null=True)
    quotation_number = serializers.CharField(required=False, allow_blank=True, max_length=100)
    reference = serializers.CharField(required=False, allow_blank=True, max_length=200)
    notes = serializers.CharField(required=False, allow_blank=True)
    line_inputs = QuotationLineInputSerializer(many=True)

    def create_request(self, quotation, reviewed_by):
        from .services import create_request_from_quotation

        data = dict(self.validated_data)
        lines = data.pop("line_inputs")
        try:
            return create_request_from_quotation(quotation, lines=lines, reviewed_by=reviewed_by, **data)
        except DjangoValidationError as exc:
            raise serializers.ValidationError(exc.messages) from exc


class LinkQuotationSerializer(serializers.Serializer):
    client_request = serializers.PrimaryKeyRelatedField(queryset=ClientRequest.objects.all())


class DismissQuotationSerializer(serializers.Serializer):
    reason = serializers.CharField(required=False, allow_blank=True, max_length=300)
