from datetime import date, timedelta

from django.db import transaction
from django.db.models import Count, Q
from django.shortcuts import get_object_or_404
from django.urls import reverse
from django.utils import timezone
from django.core.exceptions import ValidationError as DjangoValidationError
from django.http import Http404, HttpResponse
from rest_framework import generics, permissions
from rest_framework.exceptions import PermissionDenied, ValidationError as DRFValidationError
from rest_framework.pagination import LimitOffsetPagination
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.utils import assignable_users

from . import constants as stock_constants
from .ics import build_upgrade_event
from .models import (
    Brand,
    Category,
    Client,
    ClientDuplicateDismissal,
    ClientRequest,
    ClientReturnRecord,
    ClientUpgradeRecord,
    RecordChange,
    DeliveryRecord,
    InternalParty,
    IssueRecord,
    Product,
    ProductGroup,
    ProductUnit,
    ReceivingRecord,
    RemovalRecord,
    RepairRecord,
    ReservationRecord,
    RecordSignature,
    StockMovement,
    Supplier,
    Updater,
)
from .activity import activity_feed, activity_people, can_view_activity
from .reports import (
    client_history,
    deliveries_by_client,
    held_out,
    low_stock,
    movements_by_type,
    open_repairs,
    orders_pipeline,
    receiving_by_supplier,
    stock_on_hand,
)
from .selectors import (
    RECENT_ACTIVITY_LIMIT,
    low_stock_counts,
    unit_locations,
    global_search,
    recent_activity_page,
    returnable_generic_groups,
    returnable_units,
    unit_ids_matching_party,
    unit_journey,
    rollout_candidates,
    updaters_with_counts,
    current_versions,
    receivable_client_request_ids,
    upgrade_week,
    upgraded_report,
)
from .serial_lookup import serial_history, serial_lookup
from .serializers import (
    ClientRequestSerializer,
    ClientRequestCorrectionSerializer,
    ClientRequestAdvanceSerializer,
    ClientRequestStepBackSerializer,
    ClientRequestCancelSerializer,
    ClientRequestReserveSerializer,
    ClientRequestUseReservationSerializer,
    UpdaterSerializer,
    user_display_name,
    BrandSerializer,
    CategorySerializer,
    ClientSerializer,
    ClientReturnRecordCancelSerializer,
    ClientReturnRecordCorrectionSerializer,
    ClientReturnRecordSerializer,
    DeliveryRecordCancelSerializer,
    DeliveryRecordCorrectionSerializer,
    DeliveryRecordSerializer,
    EmployeeSerializer,
    InternalPartySerializer,
    IssueRecordCorrectionSerializer,
    IssueRecordSerializer,
    IssueReturnSerializer,
    ProductGroupSerializer,
    ProductSerializer,
    ProductUnitSerializer,
    ReceivingRecordCancelSerializer,
    ReceivingRecordCorrectionSerializer,
    ReceivingRecordSerializer,
    RemovalRecordSerializer,
    RepairRecordCorrectionSerializer,
    RepairRecordSerializer,
    RepairResolveSerializer,
    ReservationRecordCorrectionSerializer,
    ReservationRecordSerializer,
    ReservationReleaseSerializer,
    ClientUpgradeRecordCancelSerializer,
    RecordChangeSerializer,
    RecordSignatureSerializer,
    ClientUpgradeRecordCorrectionSerializer,
    ClientUpgradeRecordSerializer,
    StockMovementSerializer,
    SupplierSerializer,
    UpgradeRolloutSerializer,
    ProductUnitCorrectionSerializer,
)
from .client_duplicates import find_duplicate_client_pairs, old_client_matches
from .services import client_request_active_reservations, create_stock_movement, merge_clients, merge_employees
from .employee_sync import EmployeeUsersError, parse_users, run_employee_sync
from .tasklogger_sync import CompaniesFileError, parse_companies, run_sync
from .signatures import SIGNABLE_RECORDS, add_record_signature


def _require_perm(user, permission):
    if not user.has_perm(permission):
        raise PermissionDenied("You do not have permission to use this API.")


class WritePermissionRequiredMixin:
    write_permissions = {}

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        for permission in self.write_permissions.get(request.method, ()):
            _require_perm(request.user, permission)


def _active_unit_filter(status=None):
    filters = Q(units__isactive=True)
    if status:
        filters &= Q(units__status=status)
    if status == ProductUnit.STATUS_SOLD:
        # A client's own item handed back after repair was never sold by us.
        filters &= Q(units__owner_client__isnull=True)
    return filters


def _product_queryset():
    return (
        Product.objects.filter(isactive=True)
        .select_related("category", "model__brand", "group")
        .annotate(
            # Total Stock excludes sold (and inactive-status) units -- they've
            # permanently left inventory. See ProductUnit.IN_STOCK_STATUSES.
            api_total_units=Count(
                "units",
                filter=Q(
                    units__isactive=True,
                    units__status__in=ProductUnit.IN_STOCK_STATUSES,
                ),
                distinct=True,
            ),
            api_available_units=Count(
                "units",
                filter=_active_unit_filter(ProductUnit.STATUS_AVAILABLE),
                distinct=True,
            ),
            api_reserved_units=Count(
                "units",
                filter=_active_unit_filter(ProductUnit.STATUS_RESERVED),
                distinct=True,
            ),
            api_issued_units=Count(
                "units",
                filter=_active_unit_filter(ProductUnit.STATUS_ISSUED),
                distinct=True,
            ),
            api_sold_units=Count(
                "units",
                filter=_active_unit_filter(ProductUnit.STATUS_SOLD),
                distinct=True,
            ),
            api_repair_units=Count(
                "units",
                filter=_active_unit_filter(ProductUnit.STATUS_REPAIR),
                distinct=True,
            ),
            api_removed_units=Count(
                "units",
                filter=_active_unit_filter(ProductUnit.STATUS_REMOVED),
                distinct=True,
            ),
        )
        .order_by("descript", "sku")
    )


class ProductListCreateAPIView(WritePermissionRequiredMixin, generics.ListCreateAPIView):
    serializer_class = ProductSerializer
    permission_classes = (permissions.IsAuthenticated,)
    write_permissions = {"POST": (stock_constants.ADD_PRODUCT,)}

    def get_queryset(self):
        _require_perm(self.request.user, stock_constants.VIEW_PRODUCT)
        queryset = _product_queryset()
        query = self.request.query_params.get("q", "").strip()
        category = self.request.query_params.get("category", "").strip()
        brand = self.request.query_params.get("brand", "").strip()
        status = self.request.query_params.get("status", "").strip()

        if query:
            queryset = queryset.filter(
                Q(descript__icontains=query)
                | Q(sku__icontains=query)
                | Q(barcode__icontains=query)
                | Q(group__name__icontains=query)
                | Q(units__serial_number__icontains=query)
            ).distinct()
        if category:
            queryset = queryset.filter(category_id=category)
        if brand:
            queryset = queryset.filter(model__brand_id=brand)
        if status:
            queryset = queryset.filter(units__isactive=True, units__status=status).distinct()

        return queryset

    def perform_create(self, serializer):
        _require_perm(self.request.user, stock_constants.ADD_PRODUCT)
        serializer.save()


class ProductDetailAPIView(WritePermissionRequiredMixin, generics.RetrieveUpdateAPIView):
    serializer_class = ProductSerializer
    permission_classes = (permissions.IsAuthenticated,)
    write_permissions = {
        "PUT": (stock_constants.CHANGE_PRODUCT,),
        "PATCH": (stock_constants.CHANGE_PRODUCT,),
    }

    def get_queryset(self):
        _require_perm(self.request.user, stock_constants.VIEW_PRODUCT)
        return _product_queryset()

    def perform_update(self, serializer):
        _require_perm(self.request.user, stock_constants.CHANGE_PRODUCT)
        serializer.save()


class ProductUnitListCreateAPIView(WritePermissionRequiredMixin, generics.ListCreateAPIView):
    serializer_class = ProductUnitSerializer
    permission_classes = (permissions.IsAuthenticated,)
    write_permissions = {"POST": (stock_constants.ADD_PRODUCT_UNIT,)}

    def get_queryset(self):
        _require_perm(self.request.user, stock_constants.VIEW_PRODUCT_UNIT)
        queryset = (
            ProductUnit.objects.filter(isactive=True)
            .select_related(
                "product",
                "product__category",
                "product__model__brand",
                "product__group",
                "supplier",
            )
            .prefetch_related("issue_items__issue")
            .order_by("product__descript", "serial_number")
        )
        query = self.request.query_params.get("q", "").strip()
        status = self.request.query_params.get("status", "").strip()
        exclude_status = [
            value.strip()
            for value in self.request.query_params.get("exclude_status", "").split(",")
            if value.strip()
        ]
        category = self.request.query_params.get("category", "").strip()
        brand = self.request.query_params.get("brand", "").strip()
        product = self.request.query_params.get("product", "").strip()
        group = self.request.query_params.get("group", "").strip()

        if query:
            matches = (
                Q(serial_number__icontains=query)
                | Q(product__descript__icontains=query)
                | Q(product__sku__icontains=query)
                | Q(product__barcode__icontains=query)
                | Q(product__group__name__icontains=query)
            )
            # Lists that show where each unit is can also be searched by who has it.
            if self.request.query_params.get("with_location") == "1":
                matches |= Q(pk__in=unit_ids_matching_party(queryset, query))
            queryset = queryset.filter(matches)
        if status:
            queryset = queryset.filter(status=status)
        if exclude_status:
            queryset = queryset.exclude(status__in=exclude_status)
        if category:
            queryset = queryset.filter(product__category_id=category)
        if brand:
            queryset = queryset.filter(product__model__brand_id=brand)
        if product:
            queryset = queryset.filter(product_id=product)
        if group:
            # The same members a group's merged stock numbers count.
            queryset = queryset.filter(
                product__group_id=group,
                product__group__isactive=True,
                product__isactive=True,
            )

        return queryset

    def list(self, request, *args, **kwargs):
        response = super().list(request, *args, **kwargs)
        # ?with_location=1 (Inventory > Stock Units) adds where each unit is
        # now; the workflow pickers that also use this list don't pay for it.
        if request.query_params.get("with_location") == "1":
            locations = unit_locations(
                [(row["id"], row["status"], row.get("owner_client_name")) for row in response.data]
            )
            for row in response.data:
                row["location"] = locations.get(row["id"])
        return response

    def perform_create(self, serializer):
        _require_perm(self.request.user, stock_constants.ADD_PRODUCT_UNIT)
        with transaction.atomic():
            unit = serializer.save()
            create_stock_movement(
                product_unit=unit,
                movement_type=StockMovement.TYPE_MANUAL_ADD,
                from_status="",
                to_status=unit.status,
                reason="Manual Add Unit",
                notes=unit.notes,
                performed_by=self.request.user,
                movement_date=unit.purchase_date,
                reference="Manual Add Unit",
            )


class ProductUnitDetailAPIView(WritePermissionRequiredMixin, generics.RetrieveUpdateAPIView):
    serializer_class = ProductUnitSerializer
    permission_classes = (permissions.IsAuthenticated,)
    write_permissions = {
        "PUT": (stock_constants.CHANGE_PRODUCT_UNIT,),
        "PATCH": (stock_constants.CHANGE_PRODUCT_UNIT,),
    }

    def get_queryset(self):
        _require_perm(self.request.user, stock_constants.VIEW_PRODUCT_UNIT)
        return ProductUnit.objects.select_related(
            "product",
            "product__category",
            "product__model__brand",
            "product__group",
            "supplier",
        )

    def perform_update(self, serializer):
        _require_perm(self.request.user, stock_constants.CHANGE_PRODUCT_UNIT)
        old_status = serializer.instance.status
        with transaction.atomic():
            unit = serializer.save()
            if old_status != unit.status:
                create_stock_movement(
                    product_unit=unit,
                    movement_type=StockMovement.TYPE_MANUAL_UPDATE,
                    from_status=old_status,
                    to_status=unit.status,
                    reason="Manual stock unit update",
                    notes=unit.notes,
                    performed_by=self.request.user,
                    movement_date=timezone.localdate(),
                    reference="Manual Unit Update",
                )


class ProductUnitCorrectionAPIView(WritePermissionRequiredMixin, generics.UpdateAPIView):
    """PATCH a unit's own details (serial number, purchase date, supplier, cost,
    notes). Every change is kept in the unit's edit history."""

    serializer_class = ProductUnitCorrectionSerializer
    permission_classes = (permissions.IsAuthenticated,)
    http_method_names = ("patch", "options")
    write_permissions = {"PATCH": (stock_constants.CHANGE_PRODUCT_UNIT,)}

    def get_queryset(self):
        _require_perm(self.request.user, stock_constants.VIEW_PRODUCT_UNIT)
        return ProductUnit.objects.filter(isactive=True).select_related(
            "product",
            "product__category",
            "product__model__brand",
            "product__group",
            "supplier",
        )


class MovementPagination(LimitOffsetPagination):
    """?limit=&offset= gives {count, next, previous, results}. With no limit the
    answer is the plain list of the newest page, as before pagination existed."""

    default_limit = 50
    max_limit = 200

    def get_paginated_response(self, data):
        if "limit" not in self.request.query_params:
            return Response(data)
        return super().get_paginated_response(data)


class ProductStockMovementListAPIView(generics.ListAPIView):
    serializer_class = StockMovementSerializer
    permission_classes = (permissions.IsAuthenticated,)
    pagination_class = MovementPagination

    def get_queryset(self):
        _require_perm(self.request.user, stock_constants.VIEW_STOCK_MOVEMENT)
        get_object_or_404(Product.objects.filter(isactive=True), pk=self.kwargs["pk"])
        return (
            StockMovement.objects.filter(product_id=self.kwargs["pk"], isactive=True)
            .select_related(
                "product",
                "product_unit",
                "performed_by",
                "receiving_record",
                "delivery_record",
                "reservation_record",
                "issue_record",
                "repair_record",
                "client_return_record",
                "removal_record",
                "delivery_record__client",
                "client_return_record__client",
                "issue_record__assigned_to",
                "reservation_record__reserved_for_client",
                "reservation_record__reserved_for_supplier",
                "reservation_record__reserved_for_internal",
                "repair_record__vendor",
                "repair_record__source_client",
                "receiving_record__supplier",
            )
            .order_by("-movement_date", "-crdate", "-pk")
        )


def _filter_records_by_client(queryset, request, field):
    """?client=<id> keeps that client's records (the client page's record
    lists), cancelled and closed ones included. A value that is no id matches
    nothing."""
    value = request.query_params.get("client", "").strip()
    if not value:
        return queryset
    if not value.isdecimal() or len(value) > 18:
        return queryset.none()
    return queryset.filter(**{field: int(value)})


def _filter_records_by_product(queryset, request):
    """?product=<id> keeps the records with a line for that product (the product
    page's Receiving and Deliveries tabs). A value that is no id matches nothing."""
    value = request.query_params.get("product", "").strip()
    if not value:
        return queryset
    if not value.isdecimal() or len(value) > 18:
        return queryset.none()
    # A subquery, so a record with several such lines is listed once.
    return queryset.filter(
        pk__in=queryset.model.objects.filter(items__product_id=int(value)).values("pk")
    )


class ClientReturnRecordListCreateAPIView(WritePermissionRequiredMixin, generics.ListCreateAPIView):
    serializer_class = ClientReturnRecordSerializer
    permission_classes = (permissions.IsAuthenticated,)
    write_permissions = {
        "POST": (
            stock_constants.ADD_CLIENT_RETURN_RECORD,
            stock_constants.CHANGE_PRODUCT_UNIT,
        )
    }

    def get_queryset(self):
        _require_perm(self.request.user, stock_constants.VIEW_CLIENT_RETURN_RECORD)
        queryset = (
            ClientReturnRecord.objects.all()
            .select_related("client", "delivery", "received_by")
            .prefetch_related(
                "items",
                "items__delivery_item",
                "items__delivery_item__delivery",
                "items__product",
                "items__product_unit",
            )
            .order_by("-return_date", "-return_number")
        )
        query = self.request.query_params.get("q", "").strip()

        if query:
            queryset = queryset.filter(
                Q(return_number__icontains=query)
                | Q(delivery__delivery_number__icontains=query)
                | Q(client__name__icontains=query)
                | Q(customer_name__icontains=query)
                | Q(received_from__icontains=query)
                | Q(reason__icontains=query)
                | Q(items__product_unit__serial_number__icontains=query)
                | Q(items__product__descript__icontains=query)
                | Q(items__product__sku__icontains=query)
            ).distinct()

        return _filter_records_by_client(queryset, self.request, "client_id")

    def perform_create(self, serializer):
        _require_perm(self.request.user, stock_constants.ADD_CLIENT_RETURN_RECORD)
        _require_perm(self.request.user, stock_constants.CHANGE_PRODUCT_UNIT)
        serializer.save()


class ClientReturnRecordDetailAPIView(WritePermissionRequiredMixin, generics.RetrieveUpdateAPIView):
    serializer_class = ClientReturnRecordSerializer
    permission_classes = (permissions.IsAuthenticated,)
    write_permissions = {
        "PUT": (stock_constants.CHANGE_CLIENT_RETURN_RECORD,),
        "PATCH": (stock_constants.CHANGE_CLIENT_RETURN_RECORD,),
    }

    def get_serializer_class(self):
        if self.request.method in ("PUT", "PATCH"):
            return ClientReturnRecordCorrectionSerializer
        return ClientReturnRecordSerializer

    def get_queryset(self):
        _require_perm(self.request.user, stock_constants.VIEW_CLIENT_RETURN_RECORD)
        return (
            ClientReturnRecord.objects.all()
            .select_related("client", "delivery", "received_by")
            .prefetch_related(
                "items",
                "items__delivery_item",
                "items__delivery_item__delivery",
                "items__product",
                "items__product_unit",
                "repair_records",
            )
        )

    def perform_update(self, serializer):
        _require_perm(self.request.user, stock_constants.CHANGE_CLIENT_RETURN_RECORD)
        serializer.save()


class ClientReturnRecordCancelAPIView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, pk):
        _require_perm(request.user, stock_constants.CHANGE_CLIENT_RETURN_RECORD)
        _require_perm(request.user, stock_constants.CHANGE_PRODUCT_UNIT)
        client_return = get_object_or_404(
            ClientReturnRecord.objects.select_related("client", "delivery", "received_by").prefetch_related(
                "items",
                "items__delivery_item",
                "items__delivery_item__delivery",
                "items__product",
                "items__product_unit",
            ),
            pk=pk,
        )

        serializer = ClientReturnRecordCancelSerializer(
            data=request.data,
            context={"request": request, "client_return": client_return},
        )
        serializer.is_valid(raise_exception=True)
        client_return = serializer.save()
        return Response(ClientReturnRecordSerializer(client_return).data)


class DeliveryRecordListCreateAPIView(WritePermissionRequiredMixin, generics.ListCreateAPIView):
    serializer_class = DeliveryRecordSerializer
    permission_classes = (permissions.IsAuthenticated,)
    write_permissions = {
        "POST": (
            stock_constants.ADD_DELIVERY_RECORD,
            stock_constants.CHANGE_PRODUCT_UNIT,
        )
    }

    def get_queryset(self):
        _require_perm(self.request.user, stock_constants.VIEW_DELIVERY_RECORD)
        queryset = (
            DeliveryRecord.objects.all()
            .select_related("client", "created_by")
            .prefetch_related(
                "items",
                "items__product",
                "items__product_unit",
            )
            .order_by("-delivery_date", "-delivery_number")
        )
        query = self.request.query_params.get("q", "").strip()

        if query:
            queryset = queryset.filter(
                Q(delivery_number__icontains=query)
                | Q(client__name__icontains=query)
                | Q(customer_name__icontains=query)
                | Q(receiver_name__icontains=query)
                | Q(invoice_number__icontains=query)
                | Q(items__product_unit__serial_number__icontains=query)
                | Q(items__product__descript__icontains=query)
                | Q(items__product__sku__icontains=query)
            ).distinct()

        queryset = _filter_records_by_client(queryset, self.request, "client_id")
        return _filter_records_by_product(queryset, self.request)

    def perform_create(self, serializer):
        _require_perm(self.request.user, stock_constants.ADD_DELIVERY_RECORD)
        _require_perm(self.request.user, stock_constants.CHANGE_PRODUCT_UNIT)
        serializer.save()


class DeliveryRecordDetailAPIView(WritePermissionRequiredMixin, generics.RetrieveUpdateAPIView):
    serializer_class = DeliveryRecordSerializer
    permission_classes = (permissions.IsAuthenticated,)
    write_permissions = {
        "PUT": (stock_constants.CHANGE_DELIVERY_RECORD,),
        "PATCH": (stock_constants.CHANGE_DELIVERY_RECORD,),
    }

    def get_serializer_class(self):
        if self.request.method in ("PUT", "PATCH"):
            return DeliveryRecordCorrectionSerializer
        return DeliveryRecordSerializer

    def get_queryset(self):
        _require_perm(self.request.user, stock_constants.VIEW_DELIVERY_RECORD)
        return (
            DeliveryRecord.objects.all()
            .select_related("client", "created_by")
            .prefetch_related(
                "items",
                "items__product",
                "items__product_unit",
            )
        )

    def perform_update(self, serializer):
        _require_perm(self.request.user, stock_constants.CHANGE_DELIVERY_RECORD)
        serializer.save()


class DeliveryRecordCancelAPIView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, pk):
        _require_perm(request.user, stock_constants.CHANGE_DELIVERY_RECORD)
        _require_perm(request.user, stock_constants.CHANGE_PRODUCT_UNIT)
        delivery = get_object_or_404(
            DeliveryRecord.objects.select_related("created_by").prefetch_related(
                "items",
                "items__product",
                "items__product_unit",
            ),
            pk=pk,
        )

        serializer = DeliveryRecordCancelSerializer(
            data=request.data,
            context={"request": request, "delivery": delivery},
        )
        serializer.is_valid(raise_exception=True)
        delivery = serializer.save()
        return Response(DeliveryRecordSerializer(delivery).data)


class ReservationRecordListCreateAPIView(WritePermissionRequiredMixin, generics.ListCreateAPIView):
    serializer_class = ReservationRecordSerializer
    permission_classes = (permissions.IsAuthenticated,)
    write_permissions = {
        "POST": (
            stock_constants.ADD_RESERVATION_RECORD,
            stock_constants.CHANGE_PRODUCT_UNIT,
        )
    }

    def get_queryset(self):
        _require_perm(self.request.user, stock_constants.VIEW_RESERVATION_RECORD)
        queryset = (
            ReservationRecord.objects.all()
            .select_related(
                "reserved_by",
                "released_by",
                "reserved_for_client",
                "reserved_for_supplier",
                "reserved_for_internal",
            )
            .prefetch_related(
                "items",
                "items__product",
                "items__product_unit",
                "deliveries",
                "issues",
            )
            .order_by("-reserved_at", "-reservation_number")
        )
        query = self.request.query_params.get("q", "").strip()

        if query:
            queryset = queryset.filter(
                Q(reservation_number__icontains=query)
                | Q(reserved_for__icontains=query)
                | Q(reserved_for_client__name__icontains=query)
                | Q(reserved_for_supplier__name__icontains=query)
                | Q(reserved_for_internal__name__icontains=query)
                | Q(reason__icontains=query)
                | Q(items__product_unit__serial_number__icontains=query)
                | Q(items__product__descript__icontains=query)
                | Q(items__product__sku__icontains=query)
            ).distinct()

        return _filter_records_by_client(queryset, self.request, "reserved_for_client_id")

    def perform_create(self, serializer):
        _require_perm(self.request.user, stock_constants.ADD_RESERVATION_RECORD)
        _require_perm(self.request.user, stock_constants.CHANGE_PRODUCT_UNIT)
        serializer.save()


class ReservationRecordDetailAPIView(WritePermissionRequiredMixin, generics.RetrieveUpdateAPIView):
    serializer_class = ReservationRecordSerializer
    permission_classes = (permissions.IsAuthenticated,)
    write_permissions = {
        "PUT": (stock_constants.CHANGE_RESERVATION_RECORD,),
        "PATCH": (stock_constants.CHANGE_RESERVATION_RECORD,),
    }

    def get_serializer_class(self):
        if self.request.method in ("PUT", "PATCH"):
            return ReservationRecordCorrectionSerializer
        return ReservationRecordSerializer

    def get_queryset(self):
        _require_perm(self.request.user, stock_constants.VIEW_RESERVATION_RECORD)
        return (
            ReservationRecord.objects.all()
            .select_related(
                "reserved_by",
                "released_by",
                "reserved_for_client",
                "reserved_for_supplier",
                "reserved_for_internal",
            )
            .prefetch_related(
                "items",
                "items__product",
                "items__product_unit",
                "deliveries",
                "issues",
            )
        )

    def perform_update(self, serializer):
        _require_perm(self.request.user, stock_constants.CHANGE_RESERVATION_RECORD)
        serializer.save()


class ReservationRecordReleaseAPIView(APIView):
    permission_classes = (permissions.IsAuthenticated,)
    cancel = False

    def post(self, request, pk):
        _require_perm(request.user, stock_constants.CHANGE_RESERVATION_RECORD)
        _require_perm(request.user, stock_constants.CHANGE_PRODUCT_UNIT)
        reservation = get_object_or_404(
            ReservationRecord.objects.select_related(
                "reserved_by",
                "released_by",
            ).prefetch_related(
                "items",
                "items__product",
                "items__product_unit",
            ),
            pk=pk,
        )
        serializer = ReservationReleaseSerializer(
            data=request.data,
            context={
                "request": request,
                "reservation": reservation,
                "cancel": self.cancel,
            },
        )
        serializer.is_valid(raise_exception=True)
        reservation = serializer.save()
        return Response(ReservationRecordSerializer(reservation).data)


class ReservationRecordCancelAPIView(ReservationRecordReleaseAPIView):
    cancel = True


class IssueRecordListCreateAPIView(WritePermissionRequiredMixin, generics.ListCreateAPIView):
    serializer_class = IssueRecordSerializer
    permission_classes = (permissions.IsAuthenticated,)
    write_permissions = {
        "POST": (
            stock_constants.ADD_ISSUE_RECORD,
            stock_constants.CHANGE_PRODUCT_UNIT,
        )
    }

    def get_queryset(self):
        _require_perm(self.request.user, stock_constants.VIEW_ISSUE_RECORD)
        queryset = (
            IssueRecord.objects.all()
            .select_related("issued_by", "returned_by", "assigned_to", "from_reservation")
            .prefetch_related(
                "items",
                "items__product",
                "items__product_unit",
                "items__product_unit__issue_items__issue",
            )
            .order_by("-issue_date", "-issue_number")
        )
        query = self.request.query_params.get("q", "").strip()

        if query:
            queryset = queryset.filter(
                Q(issue_number__icontains=query)
                | Q(issued_to__icontains=query)
                | Q(assigned_to__name__icontains=query)
                | Q(reason__icontains=query)
                | Q(items__product_unit__serial_number__icontains=query)
                | Q(items__product__descript__icontains=query)
                | Q(items__product__sku__icontains=query)
            ).distinct()

        return queryset

    def perform_create(self, serializer):
        _require_perm(self.request.user, stock_constants.ADD_ISSUE_RECORD)
        _require_perm(self.request.user, stock_constants.CHANGE_PRODUCT_UNIT)
        if serializer.validated_data.get("from_reservation") is not None:
            # Assigning from a reservation also releases it.
            _require_perm(self.request.user, stock_constants.CHANGE_RESERVATION_RECORD)
        serializer.save()


class IssueRecordDetailAPIView(WritePermissionRequiredMixin, generics.RetrieveUpdateAPIView):
    serializer_class = IssueRecordSerializer
    permission_classes = (permissions.IsAuthenticated,)
    write_permissions = {
        "PUT": (stock_constants.CHANGE_ISSUE_RECORD,),
        "PATCH": (stock_constants.CHANGE_ISSUE_RECORD,),
    }

    def get_serializer_class(self):
        if self.request.method in ("PUT", "PATCH"):
            return IssueRecordCorrectionSerializer
        return IssueRecordSerializer

    def get_queryset(self):
        _require_perm(self.request.user, stock_constants.VIEW_ISSUE_RECORD)
        return (
            IssueRecord.objects.all()
            .select_related("issued_by", "returned_by", "assigned_to", "from_reservation")
            .prefetch_related(
                "items",
                "items__product",
                "items__product_unit",
                "items__product_unit__issue_items__issue",
            )
        )

    def perform_update(self, serializer):
        _require_perm(self.request.user, stock_constants.CHANGE_ISSUE_RECORD)
        serializer.save()


class IssueRecordReturnAPIView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, pk):
        _require_perm(request.user, stock_constants.CHANGE_ISSUE_RECORD)
        _require_perm(request.user, stock_constants.CHANGE_PRODUCT_UNIT)
        issue = get_object_or_404(
            IssueRecord.objects.select_related(
                "issued_by",
                "returned_by",
            ).prefetch_related(
                "items",
                "items__product",
                "items__product_unit",
            ),
            pk=pk,
        )
        serializer = IssueReturnSerializer(
            data=request.data,
            context={"request": request, "issue": issue},
        )
        serializer.is_valid(raise_exception=True)
        issue = serializer.save()
        return Response(IssueRecordSerializer(issue).data)


class RepairRecordListCreateAPIView(WritePermissionRequiredMixin, generics.ListCreateAPIView):
    serializer_class = RepairRecordSerializer
    permission_classes = (permissions.IsAuthenticated,)
    write_permissions = {
        "POST": (
            stock_constants.ADD_REPAIR_RECORD,
            stock_constants.CHANGE_PRODUCT_UNIT,
        )
    }

    def get_queryset(self):
        _require_perm(self.request.user, stock_constants.VIEW_REPAIR_RECORD)
        queryset = (
            RepairRecord.objects.all()
            .select_related(
                "sent_by",
                "resolved_by",
                "vendor",
                "source_client",
                "source_internal",
            )
            .prefetch_related(
                "items",
                "items__product",
                "items__product_unit",
            )
            .order_by("-repair_date", "-repair_number")
        )
        query = self.request.query_params.get("q", "").strip()

        if query:
            queryset = queryset.filter(
                Q(repair_number__icontains=query)
                | Q(repair_reason__icontains=query)
                | Q(vendor__name__icontains=query)
                | Q(source_client__name__icontains=query)
                | Q(source_internal__name__icontains=query)
                | Q(items__product_unit__serial_number__icontains=query)
                | Q(items__product__descript__icontains=query)
                | Q(items__product__sku__icontains=query)
            ).distinct()

        return _filter_records_by_client(queryset, self.request, "source_client_id")

    def perform_create(self, serializer):
        _require_perm(self.request.user, stock_constants.ADD_REPAIR_RECORD)
        _require_perm(self.request.user, stock_constants.CHANGE_PRODUCT_UNIT)
        serializer.save()


class RepairRecordDetailAPIView(WritePermissionRequiredMixin, generics.RetrieveUpdateAPIView):
    serializer_class = RepairRecordSerializer
    permission_classes = (permissions.IsAuthenticated,)
    write_permissions = {
        "PUT": (stock_constants.CHANGE_REPAIR_RECORD,),
        "PATCH": (stock_constants.CHANGE_REPAIR_RECORD,),
    }

    def get_serializer_class(self):
        if self.request.method in ("PUT", "PATCH"):
            return RepairRecordCorrectionSerializer
        return RepairRecordSerializer

    def get_queryset(self):
        _require_perm(self.request.user, stock_constants.VIEW_REPAIR_RECORD)
        return (
            RepairRecord.objects.all()
            .select_related(
                "sent_by",
                "resolved_by",
                "client_return",
                "vendor",
                "source_client",
                "source_internal",
            )
            .prefetch_related(
                "items",
                "items__product",
                "items__product_unit",
            )
        )

    def perform_update(self, serializer):
        _require_perm(self.request.user, stock_constants.CHANGE_REPAIR_RECORD)
        serializer.save()


class RepairRecordResolveAPIView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, pk):
        _require_perm(request.user, stock_constants.CHANGE_REPAIR_RECORD)
        _require_perm(request.user, stock_constants.CHANGE_PRODUCT_UNIT)
        repair = get_object_or_404(
            RepairRecord.objects.select_related(
                "sent_by",
                "resolved_by",
                "client_return",
            ).prefetch_related(
                "items",
                "items__product",
                "items__product_unit",
            ),
            pk=pk,
        )
        serializer = RepairResolveSerializer(
            data=request.data,
            context={"request": request, "repair": repair},
        )
        serializer.is_valid(raise_exception=True)
        repair = serializer.save()
        return Response(RepairRecordSerializer(repair).data)


class RemovalRecordListCreateAPIView(WritePermissionRequiredMixin, generics.ListCreateAPIView):
    serializer_class = RemovalRecordSerializer
    permission_classes = (permissions.IsAuthenticated,)
    write_permissions = {
        "POST": (
            stock_constants.ADD_REMOVAL_RECORD,
            stock_constants.CHANGE_PRODUCT_UNIT,
        )
    }

    def get_queryset(self):
        _require_perm(self.request.user, stock_constants.VIEW_REMOVAL_RECORD)
        queryset = (
            RemovalRecord.objects.all()
            .select_related("removed_by")
            .prefetch_related(
                "items",
                "items__product",
                "items__product_unit",
            )
            .order_by("-removal_date", "-removal_number")
        )
        query = self.request.query_params.get("q", "").strip()

        if query:
            queryset = queryset.filter(
                Q(removal_number__icontains=query)
                | Q(reason__icontains=query)
                | Q(notes__icontains=query)
                | Q(items__product_unit__serial_number__icontains=query)
                | Q(items__product__descript__icontains=query)
                | Q(items__product__sku__icontains=query)
            ).distinct()

        return queryset

    def perform_create(self, serializer):
        _require_perm(self.request.user, stock_constants.ADD_REMOVAL_RECORD)
        _require_perm(self.request.user, stock_constants.CHANGE_PRODUCT_UNIT)
        serializer.save()


class RemovalRecordDetailAPIView(generics.RetrieveAPIView):
    serializer_class = RemovalRecordSerializer
    permission_classes = (permissions.IsAuthenticated,)

    def get_queryset(self):
        _require_perm(self.request.user, stock_constants.VIEW_REMOVAL_RECORD)
        return (
            RemovalRecord.objects.all()
            .select_related("removed_by")
            .prefetch_related(
                "items",
                "items__product",
                "items__product_unit",
            )
        )


class ReceivingRecordListCreateAPIView(WritePermissionRequiredMixin, generics.ListCreateAPIView):
    serializer_class = ReceivingRecordSerializer
    permission_classes = (permissions.IsAuthenticated,)
    write_permissions = {
        "POST": (
            stock_constants.ADD_RECEIVING_RECORD,
            stock_constants.ADD_PRODUCT_UNIT,
        )
    }

    def get_queryset(self):
        _require_perm(self.request.user, stock_constants.VIEW_RECEIVING_RECORD)
        queryset = (
            ReceivingRecord.objects.all()
            .select_related("supplier", "created_by")
            .prefetch_related(
                "items",
                "items__product",
                "items__product_unit",
            )
            .order_by("-received_date", "-receiving_number")
        )
        query = self.request.query_params.get("q", "").strip()

        if query:
            queryset = queryset.filter(
                Q(receiving_number__icontains=query)
                | Q(po_number__icontains=query)
                | Q(supplier_invoice_number__icontains=query)
                | Q(supplier__name__icontains=query)
                | Q(items__product__descript__icontains=query)
                | Q(items__product__sku__icontains=query)
                | Q(items__serial_number__icontains=query)
                | Q(items__product_unit__serial_number__icontains=query)
            ).distinct()

        return _filter_records_by_product(queryset, self.request)

    def perform_create(self, serializer):
        _require_perm(self.request.user, stock_constants.ADD_RECEIVING_RECORD)
        _require_perm(self.request.user, stock_constants.ADD_PRODUCT_UNIT)
        data = serializer.validated_data

        def chosen(party_field, name_field):
            return data.get(party_field) is not None or bool((data.get(name_field) or "").strip())

        if chosen("reserve_for_client", "reserve_client_name_input") or chosen(
            "reserve_for_internal", "reserve_internal_name_input"
        ):
            # Reserving on receipt also creates a reservation and changes unit status.
            _require_perm(self.request.user, stock_constants.ADD_RESERVATION_RECORD)
            _require_perm(self.request.user, stock_constants.CHANGE_PRODUCT_UNIT)
        if chosen("assign_to", "assign_to_name_input"):
            # Assigning on receipt also creates an assignment and changes unit status.
            _require_perm(self.request.user, stock_constants.ADD_ISSUE_RECORD)
            _require_perm(self.request.user, stock_constants.CHANGE_PRODUCT_UNIT)
        if any(item.get("request_line") for item in data.get("item_inputs", [])):
            # Receiving for a client request also reserves the units and moves it.
            _require_perm(self.request.user, stock_constants.CHANGE_CLIENT_REQUEST)
            _require_perm(self.request.user, stock_constants.ADD_RESERVATION_RECORD)
            _require_perm(self.request.user, stock_constants.CHANGE_PRODUCT_UNIT)
        serializer.save()


class ReceivingRecordDetailAPIView(WritePermissionRequiredMixin, generics.RetrieveUpdateAPIView):
    serializer_class = ReceivingRecordSerializer
    permission_classes = (permissions.IsAuthenticated,)
    write_permissions = {
        "PUT": (stock_constants.CHANGE_RECEIVING_RECORD,),
        "PATCH": (stock_constants.CHANGE_RECEIVING_RECORD,),
    }

    def get_serializer_class(self):
        if self.request.method in ("PUT", "PATCH"):
            return ReceivingRecordCorrectionSerializer
        return ReceivingRecordSerializer

    def get_queryset(self):
        _require_perm(self.request.user, stock_constants.VIEW_RECEIVING_RECORD)
        return (
            ReceivingRecord.objects.all()
            .select_related("supplier", "created_by")
            .prefetch_related(
                "items",
                "items__product",
                "items__product_unit",
            )
        )

    def perform_update(self, serializer):
        _require_perm(self.request.user, stock_constants.CHANGE_RECEIVING_RECORD)
        serializer.save()


class ReceivingRecordCancelAPIView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, pk):
        _require_perm(request.user, stock_constants.CHANGE_RECEIVING_RECORD)
        receiving = get_object_or_404(
            ReceivingRecord.objects.select_related("supplier", "created_by")
            .prefetch_related("items", "items__product", "items__product_unit"),
            pk=pk,
        )
        # Unlike the other five workflows, receiving items can exist without a linked
        # ProductUnit yet (quantity-only lines) — cancel_receiving_record() only mutates
        # units that are actually linked, so only require this permission when there's
        # a unit to mutate.
        if any(item.product_unit_id for item in receiving.items.all()):
            _require_perm(request.user, stock_constants.CHANGE_PRODUCT_UNIT)

        serializer = ReceivingRecordCancelSerializer(
            data=request.data,
            context={"request": request, "receiving": receiving},
        )
        serializer.is_valid(raise_exception=True)
        receiving = serializer.save()
        return Response(ReceivingRecordSerializer(receiving).data)


class InventorySummaryAPIView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        _require_perm(request.user, stock_constants.VIEW_PRODUCT)
        active_units = ProductUnit.objects.filter(isactive=True)
        low_stock_products, out_of_stock_products = low_stock_counts()
        return Response(
            {
                "total_products": Product.objects.filter(isactive=True).count(),
                "total_stock_units": active_units.filter(
                    status__in=ProductUnit.IN_STOCK_STATUSES,
                ).count(),
                "available_units": active_units.filter(
                    status=ProductUnit.STATUS_AVAILABLE,
                ).count(),
                "reserved_units": active_units.filter(
                    status=ProductUnit.STATUS_RESERVED,
                ).count(),
                "issued_units": active_units.filter(
                    status=ProductUnit.STATUS_ISSUED,
                ).count(),
                "sold_units": active_units.filter(
                    status=ProductUnit.STATUS_SOLD,
                    owner_client__isnull=True,
                ).count(),
                "repair_units": active_units.filter(
                    status=ProductUnit.STATUS_REPAIR,
                ).count(),
                # Per group (merged available vs the group's own alert level)
                # or per ungrouped product -- see selectors.stock_alert_entries().
                "out_of_stock_products": out_of_stock_products,
                "low_stock_products": low_stock_products,
            }
        )


class CategoryListAPIView(WritePermissionRequiredMixin, generics.ListCreateAPIView):
    serializer_class = CategorySerializer
    permission_classes = (permissions.IsAuthenticated,)
    write_permissions = {"POST": (stock_constants.ADD_CATEGORY,)}

    def get_queryset(self):
        _require_perm(self.request.user, stock_constants.VIEW_PRODUCT)
        queryset = Category.objects.order_by("name")
        query = self.request.query_params.get("q", "").strip()
        if query:
            queryset = queryset.filter(name__icontains=query)
        return queryset

    def perform_create(self, serializer):
        _require_perm(self.request.user, stock_constants.ADD_CATEGORY)
        serializer.save()


class BrandListAPIView(WritePermissionRequiredMixin, generics.ListCreateAPIView):
    serializer_class = BrandSerializer
    permission_classes = (permissions.IsAuthenticated,)
    write_permissions = {"POST": (stock_constants.ADD_BRAND,)}

    def get_queryset(self):
        _require_perm(self.request.user, stock_constants.VIEW_PRODUCT)
        queryset = Brand.objects.order_by("brandname")
        query = self.request.query_params.get("q", "").strip()
        if query:
            queryset = queryset.filter(brandname__icontains=query)
        return queryset

    def perform_create(self, serializer):
        _require_perm(self.request.user, stock_constants.ADD_BRAND)
        serializer.save()


class ProductGroupListAPIView(generics.ListAPIView):
    """Active groups with their members and merged stock (?all=1 includes
    deactivated ones). Groups are created from the product form."""

    serializer_class = ProductGroupSerializer
    permission_classes = (permissions.IsAuthenticated,)

    def get_queryset(self):
        _require_perm(self.request.user, stock_constants.VIEW_PRODUCT_GROUP)
        queryset = ProductGroup.objects.order_by("name")
        if self.request.query_params.get("all") != "1":
            queryset = queryset.filter(isactive=True)
        query = self.request.query_params.get("q", "").strip()
        if query:
            queryset = queryset.filter(
                Q(name__icontains=query)
                | Q(products__descript__icontains=query)
                | Q(products__sku__icontains=query)
            ).distinct()
        return queryset


class ProductGroupDetailAPIView(WritePermissionRequiredMixin, generics.RetrieveUpdateAPIView):
    serializer_class = ProductGroupSerializer
    permission_classes = (permissions.IsAuthenticated,)
    write_permissions = {
        "PUT": (stock_constants.CHANGE_PRODUCT_GROUP,),
        "PATCH": (stock_constants.CHANGE_PRODUCT_GROUP,),
    }

    def get_queryset(self):
        _require_perm(self.request.user, stock_constants.VIEW_PRODUCT_GROUP)
        return ProductGroup.objects.all()


class SupplierListAPIView(WritePermissionRequiredMixin, generics.ListCreateAPIView):
    serializer_class = SupplierSerializer
    permission_classes = (permissions.IsAuthenticated,)
    write_permissions = {"POST": (stock_constants.ADD_SUPPLIER,)}

    def get_queryset(self):
        _require_perm(self.request.user, stock_constants.VIEW_SUPPLIER)
        queryset = Supplier.objects.filter(isactive=True).order_by("name")
        query = self.request.query_params.get("q", "").strip()
        if query:
            queryset = queryset.filter(
                Q(name__icontains=query)
                | Q(contact_person__icontains=query)
                | Q(phone__icontains=query)
                | Q(email__icontains=query)
            )
        return queryset

    def perform_create(self, serializer):
        _require_perm(self.request.user, stock_constants.ADD_SUPPLIER)
        serializer.save()


class SupplierDetailAPIView(WritePermissionRequiredMixin, generics.RetrieveUpdateAPIView):
    serializer_class = SupplierSerializer
    permission_classes = (permissions.IsAuthenticated,)
    write_permissions = {
        "PUT": (stock_constants.CHANGE_SUPPLIER,),
        "PATCH": (stock_constants.CHANGE_SUPPLIER,),
    }

    def get_queryset(self):
        _require_perm(self.request.user, stock_constants.VIEW_SUPPLIER)
        return Supplier.objects.all()

    def perform_update(self, serializer):
        _require_perm(self.request.user, stock_constants.CHANGE_SUPPLIER)
        serializer.save()


class ClientListCreateAPIView(WritePermissionRequiredMixin, generics.ListCreateAPIView):
    serializer_class = ClientSerializer
    permission_classes = (permissions.IsAuthenticated,)
    write_permissions = {"POST": (stock_constants.ADD_CLIENT,)}

    def get_queryset(self):
        _require_perm(self.request.user, stock_constants.VIEW_CLIENT)
        queryset = Client.objects.filter(isactive=True).order_by("name")
        query = self.request.query_params.get("q", "").strip()
        if query:
            queryset = queryset.filter(
                Q(name__icontains=query)
                | Q(client_code__icontains=query)
                | Q(group__icontains=query)
                | Q(contact_person__icontains=query)
                | Q(phone__icontains=query)
                | Q(email__icontains=query)
            )
        return queryset

    def perform_create(self, serializer):
        _require_perm(self.request.user, stock_constants.ADD_CLIENT)
        serializer.save()


class ClientDetailAPIView(WritePermissionRequiredMixin, generics.RetrieveUpdateAPIView):
    serializer_class = ClientSerializer
    permission_classes = (permissions.IsAuthenticated,)
    write_permissions = {
        "PUT": (stock_constants.CHANGE_CLIENT,),
        "PATCH": (stock_constants.CHANGE_CLIENT,),
    }

    def get_queryset(self):
        _require_perm(self.request.user, stock_constants.VIEW_CLIENT)
        return Client.objects.all()

    def perform_update(self, serializer):
        _require_perm(self.request.user, stock_constants.CHANGE_CLIENT)
        serializer.save()


class ReturnableUnitsAPIView(APIView):
    """Sold units for the Client Return picker, each with the client derived
    from its latest delivery (or the reason it cannot be returned)."""

    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        _require_perm(request.user, stock_constants.VIEW_CLIENT_RETURN_RECORD)
        return Response(
            returnable_units(
                request.query_params.get("q", ""),
                request.query_params.get("delivery") or None,
            )
        )


class ReturnableGenericGroupsAPIView(APIView):
    """Generic (no-serial) sold units for the Client Return picker, grouped per
    product and client with their ids oldest delivery first."""

    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        _require_perm(request.user, stock_constants.VIEW_CLIENT_RETURN_RECORD)
        return Response(
            returnable_generic_groups(
                request.query_params.get("q", ""),
                request.query_params.get("delivery") or None,
            )
        )


class ProductUnitJourneyAPIView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request, pk):
        _require_perm(request.user, stock_constants.VIEW_STOCK_MOVEMENT)
        unit = get_object_or_404(ProductUnit, pk=pk)
        return Response(unit_journey(unit))


class SerialLookupAPIView(APIView):
    """Units whose serial contains ?q=, sold, removed and deactivated ones
    included. Read-only."""

    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        _require_perm(request.user, stock_constants.VIEW_PRODUCT_UNIT)
        return Response(serial_lookup(request.query_params.get("q", "")))


class SerialHistoryAPIView(APIView):
    """One unit and its whole life (client request, then every movement).
    Read-only."""

    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request, pk):
        _require_perm(request.user, stock_constants.VIEW_PRODUCT_UNIT)
        _require_perm(request.user, stock_constants.VIEW_STOCK_MOVEMENT)
        unit = get_object_or_404(ProductUnit.objects.select_related("product", "owner_client"), pk=pk)
        return Response(serial_history(request.user, unit))


class InternalPartyListAPIView(generics.ListAPIView):
    serializer_class = InternalPartySerializer
    permission_classes = (permissions.IsAuthenticated,)

    def get_queryset(self):
        _require_perm(self.request.user, stock_constants.VIEW_INTERNAL_PARTY)
        queryset = InternalParty.objects.filter(isactive=True).order_by("kind", "name")
        query = self.request.query_params.get("q", "").strip()
        if query:
            queryset = queryset.filter(name__icontains=query)
        return queryset


class EmployeeListCreateAPIView(WritePermissionRequiredMixin, generics.ListCreateAPIView):
    """The Employees page: every employee (departments are not listed); inactive ones on request."""

    serializer_class = EmployeeSerializer
    permission_classes = (permissions.IsAuthenticated,)
    write_permissions = {"POST": (stock_constants.ADD_INTERNAL_PARTY,)}

    def get_queryset(self):
        _require_perm(self.request.user, stock_constants.VIEW_INTERNAL_PARTY)
        queryset = InternalParty.objects.filter(kind=InternalParty.KIND_EMPLOYEE).order_by("name")
        if self.request.query_params.get("include_inactive") != "1":
            queryset = queryset.filter(isactive=True)
        query = self.request.query_params.get("q", "").strip()
        if query:
            queryset = queryset.filter(Q(name__icontains=query) | Q(department__icontains=query))
        return queryset


class EmployeeDetailAPIView(WritePermissionRequiredMixin, generics.RetrieveUpdateAPIView):
    serializer_class = EmployeeSerializer
    permission_classes = (permissions.IsAuthenticated,)
    write_permissions = {
        "PUT": (stock_constants.CHANGE_INTERNAL_PARTY,),
        "PATCH": (stock_constants.CHANGE_INTERNAL_PARTY,),
    }

    def get_queryset(self):
        _require_perm(self.request.user, stock_constants.VIEW_INTERNAL_PARTY)
        return InternalParty.objects.filter(kind=InternalParty.KIND_EMPLOYEE)


class EmployeeMergeAPIView(APIView):
    """Merge the employee in the URL into the one in `into` (the same person typed twice)."""

    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, pk):
        _require_perm(request.user, stock_constants.CHANGE_INTERNAL_PARTY)
        source = get_object_or_404(InternalParty, pk=pk)
        try:
            target = get_object_or_404(InternalParty, pk=int(request.data.get("into")))
        except (TypeError, ValueError):
            raise DRFValidationError({"detail": "Send the employee to keep as into."})
        try:
            return Response(merge_employees(source, target))
        except DjangoValidationError as error:
            raise DRFValidationError({"detail": " ".join(error.messages)})


class EmployeeTaskloggerSyncAPIView(APIView):
    """Import the ticked Tasklogger users as employees (read in the person's own browser)."""

    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request):
        _require_perm(request.user, stock_constants.ADD_INTERNAL_PARTY)
        _require_perm(request.user, stock_constants.CHANGE_INTERNAL_PARTY)
        try:
            users = parse_users(request.data.get("users") if isinstance(request.data, dict) else None)
        except EmployeeUsersError as error:
            raise DRFValidationError({"detail": str(error)})
        return Response(run_employee_sync(users))


class GlobalSearchAPIView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        query = request.query_params.get("q", "")
        groups = global_search(request.user, query)
        return Response({"query": query.strip(), "groups": groups})


class RecentActivityAPIView(APIView):
    """Paginated backing endpoint for Command Center's "Recent Activity"
    infinite scroll -- the initial page is still server-rendered via
    recent_stock_activity() in apps/core/views.py; this endpoint serves
    every subsequent (older) page as the user scrolls."""

    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        try:
            offset = int(request.query_params.get("offset", 0))
        except (TypeError, ValueError):
            offset = 0
        try:
            limit = int(request.query_params.get("limit", RECENT_ACTIVITY_LIMIT))
        except (TypeError, ValueError):
            limit = RECENT_ACTIVITY_LIMIT
        offset = max(offset, 0)
        limit = max(1, min(limit, 50))

        results, has_more = recent_activity_page(request.user, limit=limit, offset=offset)
        return Response({"results": results, "hasMore": has_more})


class UpdaterListCreateAPIView(WritePermissionRequiredMixin, generics.ListCreateAPIView):
    serializer_class = UpdaterSerializer
    permission_classes = (permissions.IsAuthenticated,)
    write_permissions = {"POST": (stock_constants.ADD_UPDATER,)}

    def get_queryset(self):
        _require_perm(self.request.user, stock_constants.VIEW_UPDATER)
        queryset = updaters_with_counts()
        query = self.request.query_params.get("q", "").strip()
        if query:
            queryset = queryset.filter(Q(number__icontains=query) | Q(notes__icontains=query))
        return queryset.order_by("-number")


class UpdaterDetailAPIView(WritePermissionRequiredMixin, generics.RetrieveUpdateAPIView):
    serializer_class = UpdaterSerializer
    permission_classes = (permissions.IsAuthenticated,)
    write_permissions = {
        "PUT": (stock_constants.CHANGE_UPDATER,),
        "PATCH": (stock_constants.CHANGE_UPDATER,),
    }

    def get_queryset(self):
        _require_perm(self.request.user, stock_constants.VIEW_UPDATER)
        return updaters_with_counts()


class UpdaterRolloutAPIView(APIView):
    """Plan an updater for many clients. GET lists the clients that can be
    picked; POST {entries: [{client, upgrade_date}]} creates the records. No
    unit is touched, so no CHANGE_PRODUCT_UNIT pairing."""

    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request, pk):
        for permission in (
            stock_constants.ADD_CLIENT_UPGRADE_RECORD,
            stock_constants.VIEW_UPDATER,
            stock_constants.VIEW_CLIENT,
        ):
            _require_perm(request.user, permission)
        return Response(rollout_candidates(get_object_or_404(Updater, pk=pk)))

    def post(self, request, pk):
        _require_perm(request.user, stock_constants.ADD_CLIENT_UPGRADE_RECORD)
        _require_perm(request.user, stock_constants.VIEW_UPDATER)
        serializer = UpgradeRolloutSerializer(
            data=request.data,
            context={"request": request, "updater": get_object_or_404(Updater, pk=pk)},
        )
        serializer.is_valid(raise_exception=True)
        created, skipped = serializer.save()
        return Response(
            {
                "created": ClientUpgradeRecordSerializer(
                    created, many=True, context={"request": request}
                ).data,
                "skipped": [
                    {
                        "client": row["client"].pk,
                        "client_name": row["client"].name,
                        "status": row["record"].status,
                        "upgrade_id": row["record"].pk,
                        "upgrade_number": row["record"].upgrade_number,
                    }
                    for row in skipped
                ],
            },
            status=201 if created else 200,
        )


def _upgrade_records():
    return ClientUpgradeRecord.objects.all().select_related(
        "created_by", "cancelled_by", "updater", "assigned_to"
    )


class ClientUpgradeRecordListCreateAPIView(WritePermissionRequiredMixin, generics.ListCreateAPIView):
    serializer_class = ClientUpgradeRecordSerializer
    permission_classes = (permissions.IsAuthenticated,)
    write_permissions = {"POST": (stock_constants.ADD_CLIENT_UPGRADE_RECORD,)}

    def get_queryset(self):
        _require_perm(self.request.user, stock_constants.VIEW_CLIENT_UPGRADE_RECORD)
        queryset = _upgrade_records()
        query = self.request.query_params.get("q", "").strip()

        if query:
            queryset = queryset.filter(
                Q(upgrade_number__icontains=query)
                | Q(client_name__icontains=query)
                | Q(updater__number__icontains=query)
                | Q(notes__icontains=query)
            )

        for param in ("updater", "client"):
            value = self.request.query_params.get(param, "").strip()
            if value:
                if not value.isdecimal() or len(value) > 18:
                    return queryset.none()
                queryset = queryset.filter(**{f"{param}_id": int(value)})

        return queryset

    def perform_create(self, serializer):
        _require_perm(self.request.user, stock_constants.ADD_CLIENT_UPGRADE_RECORD)
        serializer.save()


class ClientUpgradeRecordDetailAPIView(WritePermissionRequiredMixin, generics.RetrieveUpdateAPIView):
    serializer_class = ClientUpgradeRecordSerializer
    permission_classes = (permissions.IsAuthenticated,)
    write_permissions = {
        "PUT": (stock_constants.CHANGE_CLIENT_UPGRADE_RECORD,),
        "PATCH": (stock_constants.CHANGE_CLIENT_UPGRADE_RECORD,),
    }

    def get_serializer_class(self):
        if self.request.method in ("PUT", "PATCH"):
            return ClientUpgradeRecordCorrectionSerializer
        return ClientUpgradeRecordSerializer

    def get_queryset(self):
        _require_perm(self.request.user, stock_constants.VIEW_CLIENT_UPGRADE_RECORD)
        return _upgrade_records()

    def perform_update(self, serializer):
        _require_perm(self.request.user, stock_constants.CHANGE_CLIENT_UPGRADE_RECORD)
        serializer.save()


class ClientUpgradeAssigneeListAPIView(APIView):
    """Users an upgrade can be assigned to: ids and display names only."""

    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        if not request.user.has_perm(stock_constants.ADD_CLIENT_UPGRADE_RECORD):
            _require_perm(request.user, stock_constants.CHANGE_CLIENT_UPGRADE_RECORD)
        rows = [{"id": user.pk, "name": user_display_name(user)} for user in assignable_users()]
        return Response(sorted(rows, key=lambda row: row["name"].casefold()))


def _query_date(params, name):
    """A YYYY-MM-DD query parameter as a date, None when absent; anything else
    raises ValidationError."""
    value = params.get(name, "").strip()
    if not value:
        return None
    if len(value) != 10 or value[4] != "-" or value[7] != "-":
        raise DRFValidationError({name: "Use a date as YYYY-MM-DD."})
    try:
        return date.fromisoformat(value)
    except ValueError as exc:
        raise DRFValidationError({name: "Use a date as YYYY-MM-DD."}) from exc


class ClientUpgradeWeekAPIView(APIView):
    """The "This week" board: `date` (any day, default today by the server)
    picks its Monday-to-Sunday week."""

    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        _require_perm(request.user, stock_constants.VIEW_CLIENT_UPGRADE_RECORD)
        today = timezone.localdate()
        day = _query_date(request.query_params, "date") or today
        start, end, overdue, upgrades = upgrade_week(day, today)
        context = {"request": request}
        return Response(
            {
                "today": today.isoformat(),
                "week_start": start.isoformat(),
                "week_end": end.isoformat(),
                "overdue": ClientUpgradeRecordSerializer(overdue, many=True, context=context).data,
                "upgrades": ClientUpgradeRecordSerializer(upgrades, many=True, context=context).data,
            }
        )


class ClientUpgradeReportAPIView(APIView):
    """The "Upgraded" report: `from` and `to` (inclusive, default the server's
    current month). Version, date and technician only; never a price."""

    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        _require_perm(request.user, stock_constants.VIEW_CLIENT_UPGRADE_RECORD)
        today = timezone.localdate()
        month_start = today.replace(day=1)
        next_month = (month_start + timedelta(days=32)).replace(day=1)
        date_from = _query_date(request.query_params, "from") or month_start
        date_to = _query_date(request.query_params, "to") or next_month - timedelta(days=1)
        if date_from > date_to:
            raise DRFValidationError({"to": "The end date cannot be before the start date."})
        rows = [
            {
                "id": row.pk,
                "upgrade_number": row.upgrade_number,
                "client": row.client_id,
                "client_name": row.client_name,
                "upgrade_date": row.upgrade_date.isoformat(),
                "from_version": row.from_version,
                "updater": row.updater_id,
                "updater_number": row.updater.number if row.updater else "",
                "assigned_to_name": user_display_name(row.assigned_to),
            }
            for row in upgraded_report(date_from, date_to)
        ]
        return Response({"from": date_from.isoformat(), "to": date_to.isoformat(), "rows": rows})


class ReportAPIView(APIView):
    """Office reports, `kind` = stock | low-stock | held-out | repairs |
    client-history (`client` id) | orders | movements | deliveries | receiving. The two dated
    ones take `from` and `to` (inclusive, default the current month). Counts
    only, never a price."""

    permission_classes = (permissions.IsAuthenticated,)
    kinds = {
        "stock": (stock_constants.VIEW_PRODUCT_UNIT, False),
        "low-stock": (stock_constants.VIEW_PRODUCT_UNIT, False),
        "held-out": (None, False),
        "repairs": (stock_constants.VIEW_REPAIR_RECORD, False),
        "orders": (stock_constants.VIEW_CLIENT_REQUEST, False),
        "receiving": (stock_constants.VIEW_RECEIVING_RECORD, True),
        "client-history": (stock_constants.VIEW_DELIVERY_RECORD, False),
        "movements": (stock_constants.VIEW_STOCK_MOVEMENT, True),
        "deliveries": (stock_constants.VIEW_DELIVERY_RECORD, True),
    }

    def get(self, request, kind):
        if kind not in self.kinds:
            raise Http404
        permission, dated = self.kinds[kind]
        if permission:
            _require_perm(request.user, permission)
        if kind == "client-history":
            _require_perm(request.user, stock_constants.VIEW_CLIENT)
            client_id = request.query_params.get("client", "").strip()
            if not client_id.isdigit():
                raise DRFValidationError({"client": "Choose a client."})
            client = get_object_or_404(Client, pk=int(client_id))
            return Response({"kind": kind, "client_name": client.name, "rows": client_history(client)})
        if kind == "held-out":
            # Rows are issue and reservation records: each needs its own view permission.
            can_issues = request.user.has_perm(stock_constants.VIEW_ISSUE_RECORD)
            can_reservations = request.user.has_perm(stock_constants.VIEW_RESERVATION_RECORD)
            if not (can_issues or can_reservations):
                raise PermissionDenied("You do not have permission to use this API.")
            return Response(
                {"kind": kind, "rows": held_out(issues=can_issues, reservations=can_reservations)}
            )
        plain = {"stock": stock_on_hand, "low-stock": low_stock, "repairs": open_repairs, "orders": orders_pipeline}
        if kind in plain:
            return Response({"kind": kind, "rows": plain[kind]()})
        today = timezone.localdate()
        month_start = today.replace(day=1)
        next_month = (month_start + timedelta(days=32)).replace(day=1)
        date_from = _query_date(request.query_params, "from") or month_start
        date_to = _query_date(request.query_params, "to") or next_month - timedelta(days=1)
        if date_from > date_to:
            raise DRFValidationError({"to": "The end date cannot be before the start date."})
        build = {
            "movements": movements_by_type,
            "deliveries": deliveries_by_client,
            "receiving": receiving_by_supplier,
        }[kind]
        return Response(
            {
                "kind": kind,
                "from": date_from.isoformat(),
                "to": date_to.isoformat(),
                "rows": build(date_from, date_to),
            }
        )


class ActivityLogAPIView(APIView):
    """The activity log: stock movements and record edits, newest first.
    `kind` (movement | edit), `from`, `to`, `user` (id), `q`, `offset`, `limit`
    (at most 100). Each source is limited to what the user may view."""

    permission_classes = (permissions.IsAuthenticated,)
    MAX_LIMIT = 100

    def get(self, request):
        if not can_view_activity(request.user):
            raise PermissionDenied("You do not have permission to use this API.")
        params = request.query_params
        kind = params.get("kind", "").strip()
        if kind not in ("", "movement", "edit"):
            raise DRFValidationError({"kind": "Use movement or edit."})
        date_from = _query_date(params, "from")
        date_to = _query_date(params, "to")
        if date_from and date_to and date_from > date_to:
            raise DRFValidationError({"to": "The end date cannot be before the start date."})
        numbers = {}
        for name, default in (("user", None), ("offset", 0), ("limit", 50)):
            raw = params.get(name, "").strip()
            if raw and not raw.isdigit():
                raise DRFValidationError({name: "Use a whole number."})
            numbers[name] = int(raw) if raw else default
        rows, has_more = activity_feed(
            request.user,
            kind=kind,
            date_from=date_from,
            date_to=date_to,
            user_id=numbers["user"],
            query=params.get("q", "").strip(),
            offset=numbers["offset"],
            limit=min(max(numbers["limit"], 1), self.MAX_LIMIT),
        )
        response = {"rows": rows, "has_more": has_more}
        if numbers["offset"] == 0:
            response["people"] = activity_people()
        return Response(response)


class ClientUpgradeCalendarAPIView(APIView):
    """"Add to calendar": an .ics file for one open upgrade with a planned date."""

    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request, pk):
        _require_perm(request.user, stock_constants.VIEW_CLIENT_UPGRADE_RECORD)
        upgrade = get_object_or_404(_upgrade_records(), pk=pk)
        if upgrade.status != ClientUpgradeRecord.STATUS_NEEDS_UPGRADE:
            return Response({"detail": "Only an open upgrade can be added to a calendar."}, status=400)
        if upgrade.upgrade_date is None:
            return Response({"detail": "Set a planned date first."}, status=400)
        record_url = request.build_absolute_uri(
            reverse("operations_client_upgrade_detail", kwargs={"pk": upgrade.pk})
        )
        response = HttpResponse(
            build_upgrade_event(upgrade, record_url),
            content_type="text/calendar; charset=utf-8",
        )
        response["Content-Disposition"] = f'attachment; filename="{upgrade.upgrade_number}.ics"'
        response["Cache-Control"] = "private, no-store"
        return response


class ClientUpgradeHistoryAPIView(APIView):
    """A client's upgrade records, newest first, and its current version."""

    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request, pk):
        _require_perm(request.user, stock_constants.VIEW_CLIENT)
        _require_perm(request.user, stock_constants.VIEW_CLIENT_UPGRADE_RECORD)
        client = get_object_or_404(Client, pk=pk)
        records = sorted(
            _upgrade_records().filter(client=client),
            key=lambda row: (row.upgrade_date or date.max, row.pk),
            reverse=True,
        )
        current = current_versions([client.pk]).get(client.pk)
        context = {"request": request}
        return Response(
            {
                "current_version": ClientUpgradeRecordSerializer(current, context=context).data
                if current
                else None,
                "upgrades": ClientUpgradeRecordSerializer(records, many=True, context=context).data,
            }
        )


class ClientUpgradeRecordCancelAPIView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, pk):
        _require_perm(request.user, stock_constants.CHANGE_CLIENT_UPGRADE_RECORD)
        upgrade = get_object_or_404(ClientUpgradeRecord, pk=pk)
        serializer = ClientUpgradeRecordCancelSerializer(
            data=request.data,
            context={"request": request, "upgrade": upgrade},
        )
        serializer.is_valid(raise_exception=True)
        upgrade = serializer.save()
        return Response(ClientUpgradeRecordSerializer(upgrade).data)


def _client_requests():
    return ClientRequest.objects.all().select_related(
        "client", "supplier", "handled_by", "created_by", "cancelled_by"
    )


class ClientRequestListCreateAPIView(WritePermissionRequiredMixin, generics.ListCreateAPIView):
    """Filters: q, client, open=1 (still being worked on), receivable=1 (Receive
    Stock can fill it)."""

    serializer_class = ClientRequestSerializer
    permission_classes = (permissions.IsAuthenticated,)
    write_permissions = {"POST": (stock_constants.ADD_CLIENT_REQUEST,)}

    def get_queryset(self):
        _require_perm(self.request.user, stock_constants.VIEW_CLIENT_REQUEST)
        queryset = _client_requests()
        params = self.request.query_params
        query = params.get("q", "").strip()
        if query:
            queryset = queryset.filter(
                Q(request_number__icontains=query)
                | Q(client__name__icontains=query)
                | Q(reference__icontains=query)
                | Q(quotation_number__icontains=query)
                | Q(po_number__icontains=query)
                | Q(supplier__name__icontains=query)
                | Q(lines__supplier__name__icontains=query)
            ).distinct()
        client = params.get("client", "").strip()
        if client:
            if not client.isdecimal() or len(client) > 18:
                return queryset.none()
            queryset = queryset.filter(client_id=int(client))
        if params.get("open") == "1":
            queryset = queryset.filter(status__in=ClientRequest.OPEN_STATUSES)
        if params.get("receivable") == "1":
            queryset = queryset.filter(pk__in=receivable_client_request_ids())
        return queryset

    def perform_create(self, serializer):
        _require_perm(self.request.user, stock_constants.ADD_CLIENT_REQUEST)
        serializer.save()


class ClientRequestDetailAPIView(WritePermissionRequiredMixin, generics.RetrieveUpdateAPIView):
    serializer_class = ClientRequestSerializer
    permission_classes = (permissions.IsAuthenticated,)
    write_permissions = {
        "PUT": (stock_constants.CHANGE_CLIENT_REQUEST,),
        "PATCH": (stock_constants.CHANGE_CLIENT_REQUEST,),
    }

    def get_serializer_class(self):
        if self.request.method in ("PUT", "PATCH"):
            return ClientRequestCorrectionSerializer
        return ClientRequestSerializer

    def get_queryset(self):
        _require_perm(self.request.user, stock_constants.VIEW_CLIENT_REQUEST)
        return _client_requests()

    def perform_update(self, serializer):
        _require_perm(self.request.user, stock_constants.CHANGE_CLIENT_REQUEST)
        serializer.save()


class ClientRequestActionAPIView(APIView):
    """POST one stage action; answers with the updated request."""

    permission_classes = (permissions.IsAuthenticated,)
    serializer_class = None
    required_permissions = (stock_constants.CHANGE_CLIENT_REQUEST,)

    def extra_permissions(self, client_request):
        return ()

    def post(self, request, pk):
        for permission in self.required_permissions:
            _require_perm(request.user, permission)
        client_request = get_object_or_404(ClientRequest, pk=pk)
        for permission in self.extra_permissions(client_request):
            _require_perm(request.user, permission)
        context = {"request": request, "client_request": client_request}
        serializer = self.serializer_class(data=request.data, context=context)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(
            ClientRequestSerializer(
                _client_requests().get(pk=pk), context={"request": request}
            ).data
        )


class ClientRequestUseReservationAPIView(ClientRequestActionAPIView):
    serializer_class = ClientRequestUseReservationSerializer
    required_permissions = (
        stock_constants.CHANGE_CLIENT_REQUEST,
        stock_constants.ADD_RESERVATION_RECORD,
        stock_constants.CHANGE_PRODUCT_UNIT,
    )


class ClientRequestAdvanceAPIView(ClientRequestActionAPIView):
    serializer_class = ClientRequestAdvanceSerializer


class ClientRequestStepBackAPIView(ClientRequestActionAPIView):
    serializer_class = ClientRequestStepBackSerializer
    required_permissions = (
        stock_constants.CHANGE_CLIENT_REQUEST,
        stock_constants.STEP_BACK_CLIENT_REQUEST,
    )


class ClientRequestCancelAPIView(ClientRequestActionAPIView):
    serializer_class = ClientRequestCancelSerializer

    def extra_permissions(self, client_request):
        # Releasing reservations changes them and their units.
        if client_request_active_reservations(client_request).exists():
            return (
                stock_constants.CHANGE_RESERVATION_RECORD,
                stock_constants.CHANGE_PRODUCT_UNIT,
            )
        return ()


class ClientRequestReserveAPIView(ClientRequestActionAPIView):
    serializer_class = ClientRequestReserveSerializer
    required_permissions = (
        stock_constants.CHANGE_CLIENT_REQUEST,
        stock_constants.ADD_RESERVATION_RECORD,
        stock_constants.CHANGE_PRODUCT_UNIT,
    )


class RecordHistoryAPIView(APIView):
    """Edit history of one record: GET ?type=delivery&id=4 -> newest edits first.
    The caller needs the view permission of the record's own type."""

    permission_classes = (permissions.IsAuthenticated,)
    view_permissions = {
        "receiving": stock_constants.VIEW_RECEIVING_RECORD,
        "delivery": stock_constants.VIEW_DELIVERY_RECORD,
        "reservation": stock_constants.VIEW_RESERVATION_RECORD,
        "issue": stock_constants.VIEW_ISSUE_RECORD,
        "repair": stock_constants.VIEW_REPAIR_RECORD,
        "client_return": stock_constants.VIEW_CLIENT_RETURN_RECORD,
        "client_request": stock_constants.VIEW_CLIENT_REQUEST,
        "client": stock_constants.VIEW_CLIENT,
        "client_upgrade": stock_constants.VIEW_CLIENT_UPGRADE_RECORD,
        "updater": stock_constants.VIEW_UPDATER,
        "product_unit": stock_constants.VIEW_PRODUCT_UNIT,
        "product_group": stock_constants.VIEW_PRODUCT_GROUP,
    }

    def get(self, request):
        record_type = request.query_params.get("type", "")
        permission = self.view_permissions.get(record_type)
        if permission is None:
            return Response({"detail": "Unknown record type."}, status=400)
        _require_perm(request.user, permission)
        try:
            record_id = int(request.query_params.get("id", ""))
        except (TypeError, ValueError):
            return Response({"detail": "A record id is required."}, status=400)

        changes = RecordChange.objects.filter(
            record_type=record_type, record_id=record_id
        ).select_related("changed_by")
        return Response(RecordChangeSerializer(changes, many=True).data)


def _signature_error_response(error):
    return Response({"detail": " ".join(error.messages)}, status=400)


def _require_signature_view(user, record_type):
    """Both the signature view permission and the record type's own view permission."""
    _require_perm(user, stock_constants.VIEW_RECORD_SIGNATURE)
    return _require_record_view(user, record_type)


def _require_record_view(user, record_type):
    entry = SIGNABLE_RECORDS.get(record_type)
    if entry is not None:
        _require_perm(user, entry.view_perm)
    return entry


class RecordSignatureListCreateAPIView(APIView):
    """GET ?type=delivery&id=4 -> signatures oldest first (metadata only).
    POST {type, id, image, signer_name, role_label} -> 201. Unlike the unit-mutating
    writes, it does not need CHANGE_PRODUCT_UNIT: it never touches a unit."""

    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        record_type = request.query_params.get("type", "")
        entry = _require_signature_view(request.user, record_type)
        if entry is None:
            return Response({"detail": "Unknown record type."}, status=400)
        try:
            record_id = int(request.query_params.get("id", ""))
        except (TypeError, ValueError):
            return Response({"detail": "A record id is required."}, status=400)
        signatures = RecordSignature.objects.filter(
            record_type=record_type, record_id=record_id
        ).select_related("captured_by").defer("image")
        return Response(RecordSignatureSerializer(signatures, many=True).data)

    def post(self, request):
        # Permissions first, so a caller without them never has the body parsed.
        _require_perm(request.user, stock_constants.ADD_RECORD_SIGNATURE)
        data = request.data if hasattr(request.data, "get") else {}
        record_type = data.get("type", "")
        if not isinstance(record_type, str):
            record_type = ""
        entry = _require_record_view(request.user, record_type)
        if entry is None:
            return Response({"detail": "This record type cannot be signed."}, status=400)
        try:
            record_id = int(data.get("id", ""))
        except (TypeError, ValueError):
            return Response({"detail": "A record id is required."}, status=400)
        names = {}
        for field in ("signer_name", "role_label"):
            value = data.get(field, "")
            if value is not None and not isinstance(value, str):
                return Response({"detail": f"{field} must be text."}, status=400)
            names[field] = value or ""
        try:
            signature = add_record_signature(
                record_type=record_type,
                record_id=record_id,
                image=data.get("image", ""),
                captured_by=request.user,
                **names,
            )
        except DjangoValidationError as error:
            return _signature_error_response(error)
        except LookupError as error:
            return Response({"detail": str(error)}, status=404)
        return Response(RecordSignatureSerializer(signature).data, status=201)


class RecordSignatureImageAPIView(APIView):
    """The signature PNG. Never cached: it is evidence tied to the viewer's permissions."""

    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request, pk):
        _require_perm(request.user, stock_constants.VIEW_RECORD_SIGNATURE)
        signature = get_object_or_404(RecordSignature, pk=pk)
        _require_signature_view(request.user, signature.record_type)
        response = HttpResponse(bytes(signature.image), content_type="image/png")
        response["Cache-Control"] = "private, no-store"
        return response


class ClientDuplicatesAPIView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        _require_perm(request.user, stock_constants.MERGE_CLIENT)
        return Response(find_duplicate_client_pairs())


class ClientDuplicatesOldAPIView(APIView):
    """Clients without a Client ID with the imported clients they may match."""

    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        _require_perm(request.user, stock_constants.MERGE_CLIENT)
        return Response(old_client_matches())


class ClientDuplicateDismissAPIView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request):
        _require_perm(request.user, stock_constants.MERGE_CLIENT)
        try:
            first, second = int(request.data.get("a")), int(request.data.get("b"))
        except (TypeError, ValueError):
            raise DRFValidationError({"detail": "Send the two client ids as a and b."})
        if first == second:
            raise DRFValidationError({"detail": "Choose two different clients."})
        low, high = sorted((first, second))
        if Client.objects.filter(pk__in=(low, high)).count() != 2:
            raise DRFValidationError({"detail": "Client not found."})
        ClientDuplicateDismissal.objects.get_or_create(
            client_a_id=low, client_b_id=high, defaults={"dismissed_by": request.user}
        )
        return Response({"dismissed": [low, high]})


class ClientTaskloggerSyncAPIView(APIView):
    """Update clients from Tasklogger: Client ID, name and status of existing ones, new companies added.
    The companies are read in the user's own browser (extension, bookmark or file) and sent in the body."""

    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request):
        _require_perm(request.user, stock_constants.SYNC_CLIENTS)
        try:
            companies = parse_companies(request.data.get("companies") if isinstance(request.data, dict) else None)
        except CompaniesFileError as error:
            raise DRFValidationError({"detail": str(error)})
        return Response(run_sync(companies, request.user))


class ClientMergeAPIView(APIView):
    """Merge the client in the URL into the one in `into`."""

    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, pk):
        _require_perm(request.user, stock_constants.MERGE_CLIENT)
        source = get_object_or_404(Client, pk=pk)
        try:
            target = get_object_or_404(Client, pk=int(request.data.get("into")))
        except (TypeError, ValueError):
            raise DRFValidationError({"detail": "Send the client to keep as into."})
        try:
            result = merge_clients(source, target, merged_by=request.user)
        except DjangoValidationError as error:
            raise DRFValidationError({"detail": " ".join(error.messages)})
        labels = {
            rel.related_model._meta.label: rel.related_model._meta.verbose_name_plural
            for rel in Client._meta.get_fields(include_hidden=True)
            if rel.auto_created and not rel.concrete
        }
        return Response(
            {
                "source_id": source.pk,
                "target_id": target.pk,
                "moved": [
                    {"label": str(labels.get(label, label)).capitalize(), "count": count}
                    for label, count in result["moved"].items()
                ],
                "filled": result["filled"],
                "flags_not_copied": result["flags_not_copied"],
            }
        )
