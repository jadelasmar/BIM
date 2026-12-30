import logging

from django.core.exceptions import ValidationError as DjangoValidationError
from django.db.models import Q
from django.shortcuts import get_object_or_404
from rest_framework import generics, permissions, serializers, status
from rest_framework.parsers import MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.stock import constants as stock_constants
from apps.stock.api_views import _require_perm

from .emailfile import MAX_EMAIL_FILE_BYTES, EmailFileError, read_email_file
from .importer import import_email
from .models import IncomingQuotation
from .serializers import (
    CreateRequestFromQuotationSerializer,
    DismissQuotationSerializer,
    IncomingQuotationSerializer,
    LinkQuotationSerializer,
)
from .services import dismiss_quotation, link_quotation_to_request
from .suggestions import suggest_clients, suggest_products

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


class IncomingQuotationLinkRequestAPIView(APIView):
    """Attaches a waiting document to the order that already asks for its items."""

    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, pk):
        _require_perm(request.user, stock_constants.CHANGE_INCOMING_QUOTATION)
        _require_perm(request.user, stock_constants.CHANGE_CLIENT_REQUEST)
        quotation = get_object_or_404(IncomingQuotation, pk=pk)
        serializer = LinkQuotationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            quotation = link_quotation_to_request(
                quotation, client_request=serializer.validated_data["client_request"], reviewed_by=request.user
            )
        except DjangoValidationError as exc:
            raise serializers.ValidationError(exc.messages) from exc
        return Response(IncomingQuotationSerializer(quotation).data)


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


MAX_UPLOAD_FILES = 20
MAX_EMAIL_BYTES = MAX_EMAIL_FILE_BYTES
logger = logging.getLogger("apps.quotes.import")
OUTCOME_MESSAGES = {
    "failed": "Could not import this quotation; try again.",
}


class IncomingQuotationSuggestionsAPIView(APIView):
    """The closest active clients and products, for the review page's pickers."""

    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request, pk):
        _require_perm(request.user, stock_constants.VIEW_INCOMING_QUOTATION)
        quotation = get_object_or_404(IncomingQuotation, pk=pk)
        return Response(
            {"client": suggest_clients(quotation), "lines": suggest_products(quotation.lines or [])}
        )


def _row(file, outcome, message, quotation=None, request_number=None):
    return {
        "file": file,
        "outcome": outcome,
        "message": message,
        "quotation": quotation,
        "request_number": request_number,
    }


def _upload_rows(name, size, read, replace_dismissed=False):
    """Result rows for one uploaded file; `read()` gives its bytes. Never raises."""
    if not name.lower().endswith((".msg", ".eml")):
        return [_row(name, "ignored", "Not an .eml or .msg email file.")]
    if size > MAX_EMAIL_BYTES:
        return [_row(name, "failed", "This file is larger than 25 MB and was not read.")]
    try:
        mail = read_email_file(name, read())
    except EmailFileError as exc:
        return [_row(name, "failed", str(exc))]
    except Exception:
        return [_row(name, "failed", "Could not read this file.")]
    if mail is None or not mail.attachments:
        return [_row(name, "ignored", "No PDF in this email.")]
    try:
        results = import_email(mail, replace_dismissed=replace_dismissed)
    except Exception:
        logger.exception("Quotation upload failed for %s", name)
        return [_row(name, "failed", OUTCOME_MESSAGES["failed"])]
    rows = []
    for result in results:
        outcome = "failed" if result["rolled_back"] else result["outcome"]
        message = result["text"] or OUTCOME_MESSAGES["failed"]
        if result["rolled_back"] and result["outcome"] != "failed":
            message = "Not kept because another PDF in this email failed; upload it again."
        if result["dismissed"] and not result["rolled_back"]:
            outcome, message = "dismissed", "dismissed, or its request was cancelled. Add it as new?"
        rows.append(
            {
                **_row(name, outcome, f"{result['attachment']}: {message}", result["quotation_id"], result["request_number"]),
            }
        )
    return rows


class IncomingQuotationUploadAPIView(APIView):
    """Quotation emails dragged from Outlook (.msg or .eml), multipart field
    `files`. Read in memory and imported like the mailbox import; neither the
    email nor its PDF is stored."""

    permission_classes = (permissions.IsAuthenticated,)
    parser_classes = (MultiPartParser,)

    def post(self, request):
        _require_perm(request.user, stock_constants.CHANGE_INCOMING_QUOTATION)
        _require_perm(request.user, stock_constants.ADD_CLIENT_REQUEST)
        files = request.FILES.getlist("files")
        if not files:
            raise serializers.ValidationError({"files": "Choose at least one email file."})
        if len(files) > MAX_UPLOAD_FILES:
            raise serializers.ValidationError({"files": f"At most {MAX_UPLOAD_FILES} files at a time."})
        replace = request.data.get("replace_dismissed") == "1"
        results = []
        for upload in files:
            results.extend(_upload_rows(upload.name or "", upload.size, upload.read, replace))
        return Response({"results": results})
