from django.contrib import admin
from django import forms
from django.db.models import Count, Q
from django.utils import timezone
from .models import (
    Brand,
    Category,
    Client,
    ClientReturnItem,
    ClientReturnRecord,
    ClientRequest,
    ClientRequestLine,
    ClientUpgradeRecord,
    RecordChange,
    RecordSignature,
    DeliveryItem,
    DeliveryRecord,
    InternalParty,
    IssueItem,
    IssueRecord,
    Product,
    ProductGroup,
    ProductModel,
    ProductUnit,
    ReceivingItem,
    ReceivingRecord,
    RemovalItem,
    RemovalRecord,
    RepairItem,
    RepairRecord,
    ReservationItem,
    ReservationRecord,
    StockMovement,
    Supplier,
    Updater,
)


# Category is created before Product.
admin.site.register(Category)


# Brand is created before ProductModel.
admin.site.register(Brand)


# ProductModel belongs to Brand.
admin.site.register(ProductModel)


# ProductGroup merges the stock view and alerts of interchangeable products.
# Edits made in the app are logged; use the Groups page for day-to-day changes.
@admin.register(ProductGroup)
class ProductGroupAdmin(admin.ModelAdmin):
    list_display = ("name", "low_stock_alert", "member_count", "isactive", "crdate")
    list_filter = ("isactive",)
    search_fields = ("name",)
    ordering = ("name",)

    @admin.display(description="Members")
    def member_count(self, obj):
        return obj.products.filter(isactive=True).count()


# Product admin manages the reusable product definition, not physical stock units.
@admin.register(Product)
class ProductAdmin(admin.ModelAdmin):
    list_display = (
        "descript",
        "sku",
        "barcode",
        "total_quantity",
        "available_quantity",
        "reserved_quantity",
        "issued_quantity",
        "sold_quantity",
        "repair_quantity",
        "removed_quantity",
        "reorder_stock_level",
        "stock_alert",
        "category",
        "brand",
        "model",
        "isactive",
        "crdate",
    )
    search_fields = ("descript", "sku", "barcode")
    list_filter = ("category", "model__brand", "group", "isactive")
    list_select_related = ("category", "model__brand", "group")
    readonly_fields = ("sku", "crdate")
    ordering = ("descript", "sku")

    fields = (
        "descript",
        "category",
        "model",
        "sku",
        "barcode",
        "reorder_stock_level",
        "group",
        "image",
        "crdate",
        "isactive",
    )

    def get_queryset(self, request):
        queryset = super().get_queryset(request)
        return queryset.annotate(
            # Total Stock excludes sold (and inactive-status) units -- they've
            # permanently left inventory. See ProductUnit.IN_STOCK_STATUSES.
            total_unit_count=Count(
                "units",
                filter=Q(units__isactive=True, units__status__in=ProductUnit.IN_STOCK_STATUSES),
            ),
            available_unit_count=Count(
                "units",
                filter=Q(
                    units__status=ProductUnit.STATUS_AVAILABLE,
                    units__isactive=True,
                ),
            ),
            reserved_unit_count=Count(
                "units",
                filter=Q(
                    units__status=ProductUnit.STATUS_RESERVED,
                    units__isactive=True,
                ),
            ),
            issued_unit_count=Count(
                "units",
                filter=Q(
                    units__status=ProductUnit.STATUS_ISSUED,
                    units__isactive=True,
                ),
            ),
            sold_unit_count=Count(
                "units",
                filter=Q(
                    units__status=ProductUnit.STATUS_SOLD,
                    units__isactive=True, units__owner_client__isnull=True,
                ),
            ),
            repair_unit_count=Count(
                "units",
                filter=Q(
                    units__status=ProductUnit.STATUS_REPAIR,
                    units__isactive=True,
                ),
            ),
            removed_unit_count=Count(
                "units",
                filter=Q(
                    units__status=ProductUnit.STATUS_REMOVED,
                    units__isactive=True,
                ),
            ),
        )

    def stock_quantity(self, obj, annotation_name, property_name):
        if hasattr(obj, annotation_name):
            return getattr(obj, annotation_name)

        return getattr(obj, property_name)

    @admin.display(description="Total Qty", ordering="total_unit_count")
    def total_quantity(self, obj):
        return self.stock_quantity(obj, "total_unit_count", "total_units")

    @admin.display(description="Available Qty", ordering="available_unit_count")
    def available_quantity(self, obj):
        return self.stock_quantity(obj, "available_unit_count", "available_units")

    @admin.display(description="Reserved Qty", ordering="reserved_unit_count")
    def reserved_quantity(self, obj):
        return self.stock_quantity(obj, "reserved_unit_count", "reserved_units")

    @admin.display(description="Issued Qty", ordering="issued_unit_count")
    def issued_quantity(self, obj):
        return self.stock_quantity(obj, "issued_unit_count", "issued_units")

    @admin.display(description="Sold Qty", ordering="sold_unit_count")
    def sold_quantity(self, obj):
        return self.stock_quantity(obj, "sold_unit_count", "sold_units")

    @admin.display(description="Repair Qty", ordering="repair_unit_count")
    def repair_quantity(self, obj):
        return self.stock_quantity(obj, "repair_unit_count", "repair_units")

    @admin.display(description="Removed Qty", ordering="removed_unit_count")
    def removed_quantity(self, obj):
        return self.stock_quantity(obj, "removed_unit_count", "removed_units")

    @admin.display(description="Stock Alert")
    def stock_alert(self, obj):
        if obj.is_low_stock:
            return "Low"
        return "-"

    @admin.display(description="Brand", ordering="model__brand__brandname")
    def brand(self, obj):
        return obj.model.brand


# Supplier is used when adding purchased ProductUnit records.
@admin.register(Supplier)
class SupplierAdmin(admin.ModelAdmin):
    list_display = ("name", "contact_person", "phone", "email", "isactive")
    list_filter = ("isactive",)
    search_fields = ("name", "contact_person", "phone", "email")
    readonly_fields = ("crdate",)
    ordering = ("name",)


@admin.register(Client)
class ClientAdmin(admin.ModelAdmin):
    list_display = (
        "name", "client_code", "group", "contact_person", "phone", "email",
        "is_silverlight", "is_closed", "is_blacklisted", "isactive",
    )
    list_filter = ("isactive", "is_closed", "is_silverlight", "is_blacklisted")
    search_fields = ("name", "client_code", "group", "contact_person", "phone", "email")
    readonly_fields = ("crdate",)
    ordering = ("name",)


@admin.register(InternalParty)
class InternalPartyAdmin(admin.ModelAdmin):
    list_display = ("name", "kind", "isactive")
    list_filter = ("kind", "isactive")
    search_fields = ("name",)
    readonly_fields = ("crdate",)
    ordering = ("kind", "name")


# ProductUnitPurchaseForm sets useful defaults when buying stock.
class ProductUnitPurchaseForm(forms.ModelForm):
    class Meta:
        model = ProductUnit
        fields = "__all__"

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        if not self.instance.pk:
            self.fields["status"].initial = ProductUnit.STATUS_AVAILABLE
            self.fields["purchase_date"].initial = timezone.localdate()


# ProductUnit admin manages each physical stock item.
@admin.register(ProductUnit)
class ProductUnitAdmin(admin.ModelAdmin):
    form = ProductUnitPurchaseForm
    actions = ("mark_as_sold",)
    list_display = (
        "product",
        "serial_number",
        "status",
        "supplier",
        "cost",
        "selling_price",
        "purchase_date",
        "sold_date",
        "isactive",
    )
    list_filter = (
        "status",
        "product__category",
        "product__model__brand",
        "supplier",
        "isactive",
        "purchase_date",
        "sold_date",
    )
    search_fields = (
        "serial_number",
        "product__descript",
        "product__sku",
        "product__barcode",
    )
    list_select_related = (
        "product",
        "product__category",
        "product__model__brand",
        "supplier",
    )
    readonly_fields = ("crdate",)
    autocomplete_fields = ("product", "supplier")
    fieldsets = (
        (
            "Stock item",
            {
                "fields": (
                    "product",
                    "serial_number",
                    "status",
                    "isactive",
                )
            },
        ),
        (
            "Purchase",
            {
                "fields": (
                    "supplier",
                    "cost",
                    "purchase_date",
                )
            },
        ),
        (
            "Sale",
            {
                "fields": (
                    "selling_price",
                    "sold_date",
                )
            },
        ),
        (
            "Notes",
            {
                "fields": (
                    "notes",
                    "crdate",
                )
            },
        ),
    )

    @admin.action(description="Mark selected units as sold")
    def mark_as_sold(self, request, queryset):
        queryset.update(
            status=ProductUnit.STATUS_SOLD,
            sold_date=timezone.localdate(),
        )

    def save_model(self, request, obj, form, change):
        # A serial typed in the admin is a real one, even if the old one was
        # auto-generated.
        if change and form is not None and "serial_number" in form.changed_data:
            obj.serial_is_generated = False
        super().save_model(request, obj, form, change)


@admin.register(StockMovement)
class StockMovementAdmin(admin.ModelAdmin):
    list_display = (
        "movement_date",
        "movement_type",
        "product",
        "product_unit",
        "from_status",
        "to_status",
        "reference",
        "performed_by",
        "isactive",
    )
    list_filter = ("movement_type", "from_status", "to_status", "movement_date", "isactive")
    search_fields = (
        "reference",
        "reason",
        "notes",
        "product__descript",
        "product__sku",
        "product_unit__serial_number",
        "receiving_record__receiving_number",
        "delivery_record__delivery_number",
        "reservation_record__reservation_number",
        "issue_record__issue_number",
        "repair_record__repair_number",
        "client_return_record__return_number",
    )
    list_select_related = (
        "product",
        "product_unit",
        "performed_by",
        "receiving_record",
        "delivery_record",
        "reservation_record",
        "issue_record",
        "repair_record",
        "client_return_record",
    )
    readonly_fields = (
        "product_unit",
        "product",
        "movement_type",
        "from_status",
        "to_status",
        "reason",
        "notes",
        "performed_by",
        "movement_date",
        "receiving_record",
        "delivery_record",
        "reservation_record",
        "issue_record",
        "repair_record",
        "client_return_record",
        "reference",
        "crdate",
        "isactive",
    )
    ordering = ("-movement_date", "-crdate")

    def has_add_permission(self, request):
        return False


class ReservationItemInline(admin.TabularInline):
    model = ReservationItem
    extra = 0
    autocomplete_fields = ("product_unit",)
    readonly_fields = ("product", "crdate")
    fields = ("product_unit", "product", "notes", "isactive", "crdate")


@admin.register(ReservationRecord)
class ReservationRecordAdmin(admin.ModelAdmin):
    inlines = (ReservationItemInline,)
    list_display = (
        "reservation_number",
        "reserved_for",
        "status",
        "unit_count",
        "reserved_by",
        "released_by",
        "isactive",
        "crdate",
    )
    search_fields = (
        "reservation_number",
        "reserved_for",
        "reason",
        "items__product_unit__serial_number",
        "items__product__descript",
        "items__product__sku",
    )
    list_filter = ("status", "isactive")
    readonly_fields = (
        "reservation_number",
        "reserved_at",
        "released_at",
        "crdate",
    )
    autocomplete_fields = ("reserved_by", "released_by")
    ordering = ("-reserved_at", "-reservation_number")

    fieldsets = (
        (
            "Reservation record",
            {
                "fields": (
                    "reservation_number",
                    "reserved_for",
                    "reserved_for_type",
                    "reserved_for_client",
                    "reserved_for_supplier",
                    "reserved_for_internal",
                    "reason",
                    "status",
                    "reserved_by",
                    "reserved_at",
                    "isactive",
                )
            },
        ),
        (
            "Notes",
            {
                "fields": (
                    "notes",
                    "crdate",
                )
            },
        ),
        (
            "Release",
            {
                "fields": (
                    "release_reason",
                    "released_at",
                    "released_by",
                )
            },
        ),
    )

    @admin.display(description="Units")
    def unit_count(self, obj):
        return obj.total_units


class IssueItemInline(admin.TabularInline):
    model = IssueItem
    extra = 0
    autocomplete_fields = ("product_unit",)
    readonly_fields = ("product", "crdate")
    fields = ("product_unit", "product", "notes", "isactive", "crdate")


@admin.register(IssueRecord)
class IssueRecordAdmin(admin.ModelAdmin):
    inlines = (IssueItemInline,)
    list_display = (
        "issue_number",
        "issued_to",
        "status",
        "issue_date",
        "returned_date",
        "unit_count",
        "issued_by",
        "returned_by",
        "isactive",
        "crdate",
    )
    search_fields = (
        "issue_number",
        "issued_to",
        "reason",
        "items__product_unit__serial_number",
        "items__product__descript",
        "items__product__sku",
    )
    list_filter = ("status", "issue_date", "isactive")
    readonly_fields = (
        "issue_number",
        "from_reservation",
        "returned_at",
        "crdate",
    )
    autocomplete_fields = ("issued_by", "returned_by")
    ordering = ("-issue_date", "-issue_number")

    fieldsets = (
        (
            "Issue record",
            {
                "fields": (
                    "issue_number",
                    "issued_to",
                    "assigned_to",
                    "from_reservation",
                    "reason",
                    "issue_date",
                    "expected_return_date",
                    "status",
                    "issued_by",
                    "isactive",
                )
            },
        ),
        (
            "Return",
            {
                "fields": (
                    "returned_date",
                    "return_reason",
                    "returned_by",
                    "returned_at",
                )
            },
        ),
        (
            "Notes",
            {
                "fields": (
                    "notes",
                    "crdate",
                )
            },
        ),
    )

    @admin.display(description="Units")
    def unit_count(self, obj):
        return obj.total_units


class RepairItemInline(admin.TabularInline):
    model = RepairItem
    extra = 0
    autocomplete_fields = ("product_unit",)
    readonly_fields = ("product", "crdate")
    fields = (
        "product_unit",
        "product",
        "notes",
        "resolution_notes",
        "isactive",
        "crdate",
    )


@admin.register(RepairRecord)
class RepairRecordAdmin(admin.ModelAdmin):
    inlines = (RepairItemInline,)
    list_display = (
        "repair_number",
        "repair_reason",
        "vendor",
        "source",
        "repair_date",
        "status",
        "resolution",
        "unit_count",
        "sent_by",
        "resolved_by",
        "isactive",
        "crdate",
    )
    search_fields = (
        "repair_number",
        "repair_reason",
        "vendor__name",
        "items__product_unit__serial_number",
        "items__product__descript",
        "items__product__sku",
    )
    list_filter = (
        "status",
        "resolution",
        "repair_date",
        "isactive",
    )
    readonly_fields = (
        "repair_number",
        "resolved_at",
        "crdate",
    )
    autocomplete_fields = ("sent_by", "resolved_by")
    ordering = ("-repair_date", "-repair_number")

    fieldsets = (
        (
            "Repair record",
            {
                "fields": (
                    "repair_number",
                    "repair_reason",
                    "vendor",
                    "source",
                    "source_client",
                    "source_internal",
                    "repair_date",
                    "status",
                    "sent_by",
                    "isactive",
                )
            },
        ),
        (
            "Resolution",
            {
                "fields": (
                    "resolved_date",
                    "resolution",
                    "resolution_notes",
                    "resolved_by",
                    "resolved_at",
                )
            },
        ),
        (
            "Notes",
            {
                "fields": (
                    "notes",
                    "crdate",
                )
            },
        ),
    )

    @admin.display(description="Units")
    def unit_count(self, obj):
        return obj.total_units


class RemovalItemInline(admin.TabularInline):
    model = RemovalItem
    extra = 0
    autocomplete_fields = ("product_unit",)
    readonly_fields = ("product", "crdate")
    fields = (
        "product_unit",
        "product",
        "notes",
        "isactive",
        "crdate",
    )


@admin.register(RemovalRecord)
class RemovalRecordAdmin(admin.ModelAdmin):
    inlines = (RemovalItemInline,)
    list_display = (
        "removal_number",
        "reason",
        "removal_date",
        "unit_count",
        "removed_by",
        "isactive",
        "crdate",
    )
    search_fields = (
        "removal_number",
        "notes",
        "items__product_unit__serial_number",
        "items__product__descript",
        "items__product__sku",
    )
    list_filter = (
        "reason",
        "removal_date",
        "isactive",
    )
    readonly_fields = (
        "removal_number",
        "crdate",
    )
    autocomplete_fields = ("removed_by",)
    ordering = ("-removal_date", "-removal_number")

    fieldsets = (
        (
            "Removal record",
            {
                "fields": (
                    "removal_number",
                    "reason",
                    "removal_date",
                    "removed_by",
                    "isactive",
                )
            },
        ),
        (
            "Notes",
            {
                "fields": (
                    "notes",
                    "crdate",
                )
            },
        ),
    )

    @admin.display(description="Units")
    def unit_count(self, obj):
        return obj.total_units


class ClientReturnItemInline(admin.TabularInline):
    model = ClientReturnItem
    extra = 0
    autocomplete_fields = ("product_unit",)
    readonly_fields = ("product", "crdate")
    fields = ("delivery_item", "product_unit", "product", "notes", "isactive", "crdate")


@admin.register(ClientReturnRecord)
class ClientReturnRecordAdmin(admin.ModelAdmin):
    inlines = (ClientReturnItemInline,)
    list_display = (
        "return_number",
        "customer_name",
        "received_from",
        "return_date",
        "resolution",
        "unit_count",
        "delivery",
        "received_by",
        "isactive",
        "crdate",
    )
    search_fields = (
        "return_number",
        "customer_name",
        "received_from",
        "reason",
        "delivery__delivery_number",
        "items__product_unit__serial_number",
        "items__product__descript",
        "items__product__sku",
    )
    list_filter = ("resolution", "return_date", "isactive")
    readonly_fields = ("return_number", "crdate")
    autocomplete_fields = ("delivery", "received_by")
    ordering = ("-return_date", "-return_number")

    fieldsets = (
        (
            "Client return record",
            {
                "fields": (
                    "return_number",
                    "delivery",
                    "customer_name",
                    "received_from",
                    "return_date",
                    "reason",
                    "resolution",
                    "received_by",
                    "isactive",
                )
            },
        ),
        (
            "Notes",
            {
                "fields": (
                    "notes",
                    "crdate",
                )
            },
        ),
    )

    @admin.display(description="Units")
    def unit_count(self, obj):
        return obj.total_units


class DeliveryItemInline(admin.TabularInline):
    model = DeliveryItem
    extra = 0
    autocomplete_fields = ("product_unit",)
    readonly_fields = ("product", "crdate")
    fields = ("product_unit", "product", "sale_price", "notes", "isactive", "crdate")


@admin.register(DeliveryRecord)
class DeliveryRecordAdmin(admin.ModelAdmin):
    inlines = (DeliveryItemInline,)
    list_display = (
        "delivery_number",
        "customer_name",
        "receiver_name",
        "delivery_date",
        "status",
        "unit_count",
        "created_by",
        "isactive",
        "crdate",
    )
    search_fields = (
        "delivery_number",
        "customer_name",
        "receiver_name",
        "items__product_unit__serial_number",
        "items__product__descript",
        "items__product__sku",
    )
    list_filter = ("status", "delivery_date", "isactive")
    readonly_fields = ("delivery_number", "is_warranty_return", "from_repair", "cancelled_at", "crdate")
    autocomplete_fields = ("created_by", "cancelled_by")
    ordering = ("-delivery_date", "-delivery_number")

    fieldsets = (
        (
            "Delivery record",
            {
                "fields": (
                    "delivery_number",
                    "client",
                    "customer_name",
                    "receiver_name",
                    "delivery_date",
                    "is_warranty_return",
                    "from_repair",
                    "status",
                    "created_by",
                    "isactive",
                )
            },
        ),
        (
            "Notes",
            {
                "fields": (
                    "notes",
                    "crdate",
                )
            },
        ),
        (
            "Cancellation",
            {
                "fields": (
                    "cancel_reason",
                    "cancelled_at",
                    "cancelled_by",
                )
            },
        ),
    )

    @admin.display(description="Units")
    def unit_count(self, obj):
        return obj.total_units


class ReceivingItemInline(admin.TabularInline):
    model = ReceivingItem
    extra = 0
    autocomplete_fields = ("product", "product_unit")
    readonly_fields = ("crdate",)
    fields = (
        "product",
        "product_unit",
        "quantity",
        "serial_number",
        "cost",
        "notes",
        "isactive",
        "crdate",
    )


@admin.register(ReceivingRecord)
class ReceivingRecordAdmin(admin.ModelAdmin):
    inlines = (ReceivingItemInline,)
    list_display = (
        "receiving_number",
        "supplier",
        "received_date",
        "status",
        "total_quantity",
        "created_by",
        "isactive",
        "crdate",
    )
    search_fields = (
        "receiving_number",
        "supplier__name",
        "items__product__descript",
        "items__serial_number",
        "items__product_unit__serial_number",
    )
    list_filter = ("status", "supplier", "received_date", "isactive")
    readonly_fields = ("receiving_number", "cancelled_at", "crdate")
    autocomplete_fields = ("supplier", "created_by", "cancelled_by")
    ordering = ("-received_date", "-receiving_number")

    fieldsets = (
        (
            "Receiving record",
            {
                "fields": (
                    "receiving_number",
                    "supplier",
                    "received_date",
                    "status",
                    "created_by",
                    "isactive",
                )
            },
        ),
        (
            "Cancellation",
            {
                "fields": (
                    "cancel_reason",
                    "cancelled_at",
                    "cancelled_by",
                )
            },
        ),
        (
            "Notes",
            {
                "fields": (
                    "notes",
                    "crdate",
                )
            },
        ),
    )


@admin.register(Updater)
class UpdaterAdmin(admin.ModelAdmin):
    """Updaters are never deleted; retire one by clearing Is active."""

    list_display = ("number", "release_date", "isactive", "created_by", "crdate")
    search_fields = ("number", "notes")
    list_filter = ("isactive", "release_date")
    readonly_fields = ("crdate",)
    autocomplete_fields = ("created_by",)
    ordering = ("-number",)

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(ClientUpgradeRecord)
class ClientUpgradeRecordAdmin(admin.ModelAdmin):
    list_display = (
        "upgrade_number",
        "client_name",
        "status",
        "updater",
        "upgrade_date",
        "upgrade_time",
        "assigned_to",
        "created_by",
    )
    list_select_related = ("updater", "assigned_to", "created_by")
    search_fields = (
        "upgrade_number",
        "client_name",
        "updater__number",
        "notes",
    )
    list_filter = ("status", "upgrade_date")
    readonly_fields = ("upgrade_number", "crdate")
    autocomplete_fields = ("updater", "assigned_to", "created_by", "cancelled_by")
    ordering = ("-upgrade_date", "-upgrade_number")

    def has_delete_permission(self, request, obj=None):
        return False


class ClientRequestLineInline(admin.TabularInline):
    model = ClientRequestLine
    extra = 0
    fields = ("product", "quantity", "isactive", "crdate")
    readonly_fields = fields
    can_delete = False

    def has_add_permission(self, request, obj=None):
        return False


@admin.register(ClientRequest)
class ClientRequestAdmin(admin.ModelAdmin):
    """Read-only: stages follow rules and stock records, so requests are worked in
    the app. Never deleted."""

    inlines = (ClientRequestLineInline,)
    list_display = (
        "request_number",
        "client",
        "status",
        "request_date",
        "reference",
        "po_number",
        "handled_by",
    )
    list_select_related = ("client", "handled_by")
    search_fields = ("request_number", "client__name", "reference", "po_number")
    list_filter = ("status", "request_date")
    ordering = ("-request_date", "-request_number")

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(RecordChange)
class RecordChangeAdmin(admin.ModelAdmin):
    """Read-only: the edit history is a log and is never changed by hand."""

    list_display = ("changed_at", "record_number", "field_label", "old_value", "new_value", "changed_by")
    list_filter = ("record_type", "changed_at")
    search_fields = ("record_number", "field_label", "old_value", "new_value")
    ordering = ("-changed_at", "-id")

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(RecordSignature)
class RecordSignatureAdmin(admin.ModelAdmin):
    """Read-only: signatures are append-only evidence and never edited by hand."""

    list_display = ("signed_at", "record_number", "record_type", "signer_name", "role_label", "captured_by")
    list_filter = ("record_type", "signed_at")
    search_fields = ("record_number", "signer_name")
    exclude = ("image",)
    ordering = ("-signed_at", "-id")

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False
