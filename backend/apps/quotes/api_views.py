from django.core.exceptions import ValidationError as DjangoValidationError
from django.db.models import Q
from django.shortcuts import get_object_or_404
from rest_framework import generics, permissions, serializers, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.stock import constants as stock_constants
from apps.stock.api_views import _require_perm

from .models import IncomingQuotation
from .serializers import (
    CreateRequestFromQuotationSerializer,
    DismissQuotationSerializer,
    IncomingQuotationSerializer,
)
from .services import dismiss_quotation

STATUS_FILTERS = {key for key, _label in IncomingQuotation.STATUS_CHOICES} | {"all"}


def _quotations():
    return IncomingQuotation.objects.select_related("client", "client_request", "reviewed_by")


class IncomingQuotationListAPIView(generics.ListAPIView):
    """Filters: status (pending by default, or approved, dismissed, all), q."""

    serializer_class = IncomingQuotationSerializer
    permission_classes = (permissions.IsAuthenticated,)

    def get_queryset(self):
        _require_perm(self.request.user, stock_constants.VIEW_INCOMING_QUOTATION)
        queryset = _quotations()
        params = self.request.query_params
        wanted = params.get("status", IncomingQuotation.STATUS_PENDING)
        if wanted not in STATUS_FILTERS:
            return queryset.none()
        if wanted != "all":
            queryset = queryset.filter(status=wanted)
        query = params.get("q", "").strip()
        if query:
            queryset = queryset.filter(
                Q(quote_number__icontains=query)
                | Q(client_name__icontains=query)
                | Q(client__name__icontains=query)
                | Q(subject__icontains=query)
                | Q(attachment_name__icontains=query)
            )
        return queryset


class IncomingQuotationDetailAPIView(generics.RetrieveAPIView):
    serializer_class = IncomingQuotationSerializer
    permission_classes = (permissions.IsAuthenticated,)

    def get_queryset(self):
        _require_perm(self.request.user, stock_constants.VIEW_INCOMING_QUOTATION)
        return _quotations()


class IncomingQuotationCreateRequestAPIView(APIView):
    """Creates the client request (at Requested; no unit is touched)."""

    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, pk):
        _require_perm(request.user, stock_constants.CHANGE_INCOMING_QUOTATION)
        _require_perm(request.user, stock_constants.ADD_CLIENT_REQUEST)
        quotation = get_object_or_404(IncomingQuotation, pk=pk)
        serializer = CreateRequestFromQuotationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        client_request = serializer.create_request(quotation, request.user)
        quotation.refresh_from_db()
        return Response(
            {
                "client_request": {"id": client_request.pk, "request_number": client_request.request_number},
                "quotation": IncomingQuotationSerializer(quotation).data,
            },
            status=status.HTTP_201_CREATED,
        )


class IncomingQuotationDismissAPIView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, pk):
        _require_perm(request.user, stock_constants.CHANGE_INCOMING_QUOTATION)
        quotation = get_object_or_404(IncomingQuotation, pk=pk)
        serializer = DismissQuotationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            quotation = dismiss_quotation(
                quotation, dismissed_by=request.user, reason=serializer.validated_data.get("reason", "")
            )
        except DjangoValidationError as exc:
            raise serializers.ValidationError(exc.messages) from exc
        return Response(IncomingQuotationSerializer(quotation).data)
