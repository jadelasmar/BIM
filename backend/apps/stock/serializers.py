from rest_framework import serializers
from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction

from . import constants as stock_constants
from .models import (
    Brand,
    Category,
    Client,
    ClientRequest,
    ClientRequestLine,
    ClientReturnItem,
    ClientReturnRecord,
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
    is_low_stock_level,
)
from .selectors import (
    client_request_attention,
    client_request_board_column,
    client_request_days_in_stage,
    client_request_stock,
    group_members,
    group_stock_totals,
    movement_party,
    upgrade_due_group,
)
from .serials import generate_receiving_serials, generate_unit_serial
from .services import (
    advance_client_request,
    cancel_client_request,
    client_request_progress_label,
    create_client_request,
    reserve_client_request_stock,
    client_request_client_reservations,
    use_client_reservation,
    step_back_client_request,
    update_client_request,
    cancel_client_upgrade_record,
    create_client_upgrade_record,
    create_updater,
    plan_client_upgrade_rollout,
    update_client_upgrade_record,
    update_client,
    update_updater,
    cancel_client_return_record,
    cancel_delivery_record,
    cancel_receiving_record,
    create_client_return_record,
    create_delivery_record,
    create_issue_record,
    create_receiving_record,
    create_removal_record,
    create_repair_record,
    create_reservation_record,
    log_group_membership_change,
    release_reservation_record,
    resolve_product_group,
    resolve_repair_record,
    return_issue_record,
    update_client_return_record_header,
    update_delivery_record_header,
    update_issue_record_header,
    update_product_group,
    update_product_unit_details,
    update_receiving_record_header,
    update_repair_record_header,
    update_reservation_record_header,
)


class CategorySerializer(serializers.ModelSerializer):
    class Meta:
        model = Category
        fields = ("id", "name")

    def validate_name(self, value):
        name = value.strip()
        if not name:
            raise serializers.ValidationError("Category name is required.")
        queryset = Category.objects.filter(name__iexact=name)
        if self.instance:
            queryset = queryset.exclude(pk=self.instance.pk)
        if queryset.exists():
            raise serializers.ValidationError("Category already exists.")
        return name


class BrandSerializer(serializers.ModelSerializer):
    class Meta:
        model = Brand
        fields = ("id", "brandname")

    def validate_brandname(self, value):
        name = value.strip()
        if not name:
            raise serializers.ValidationError("Brand name is required.")
        queryset = Brand.objects.filter(brandname__iexact=name)
        if self.instance:
            queryset = queryset.exclude(pk=self.instance.pk)
        if queryset.exists():
            raise serializers.ValidationError("Brand already exists.")
        return name


class SupplierSerializer(serializers.ModelSerializer):
    class Meta:
        model = Supplier
        fields = (
            "id",
            "name",
            "contact_person",
            "phone",
            "email",
            "notes",
            "crdate",
            "isactive",
        )
        read_only_fields = ("crdate",)

    def validate_name(self, value):
        name = value.strip()
        if not name:
            raise serializers.ValidationError("Supplier name is required.")
        queryset = Supplier.objects.filter(name__iexact=name)
        if self.instance:
            queryset = queryset.exclude(pk=self.instance.pk)
        if queryset.exists():
            raise serializers.ValidationError("Supplier already exists.")
        return name


class ClientSerializer(serializers.ModelSerializer):
    client_code = serializers.CharField(max_length=30, required=False, allow_blank=True)

    class Meta:
        model = Client
        # Uniqueness of client_code is checked in validate_client_code: the
        # automatic validator for a conditional constraint would make it required.
        validators = []
        fields = (
            "id",
            "name",
            "client_code",
            "group",
            "is_silverlight",
            "is_closed",
            "is_blacklisted",
            "contact_person",
            "phone",
            "email",
            "notes",
            "crdate",
            "isactive",
        )
        read_only_fields = ("crdate",)

    def validate_name(self, value):
        name = value.strip()
        if not name:
            raise serializers.ValidationError("Client name is required.")
        queryset = Client.objects.filter(name__iexact=name)
        if self.instance:
            queryset = queryset.exclude(pk=self.instance.pk)
        if queryset.exists():
            raise serializers.ValidationError("Client already exists.")
        return name

    def validate_client_code(self, value):
        code = value.strip()
        if code:
            queryset = Client.objects.filter(client_code__iexact=code)
            if self.instance:
                queryset = queryset.exclude(pk=self.instance.pk)
            other = queryset.first()
            if other:
                raise serializers.ValidationError(f"Client ID {code} already belongs to {other.name}.")
        return code

    def update(self, instance, validated_data):
        return update_client(
            instance,
            changed_by=getattr(self.context.get("request"), "user", None),
            **validated_data,
        )


class InternalPartySerializer(serializers.ModelSerializer):
    kind_label = serializers.CharField(source="get_kind_display", read_only=True)

    class Meta:
        model = InternalParty
        fields = ("id", "kind", "kind_label", "name")
        read_only_fields = fields


class EmployeeSerializer(serializers.ModelSerializer):
    """One employee on the Employees page: name, team and whether they still show in pickers."""

    from_tasklogger = serializers.SerializerMethodField()

    class Meta:
        model = InternalParty
        fields = ("id", "name", "department", "isactive", "from_tasklogger")
        read_only_fields = ("id", "from_tasklogger")

    def get_from_tasklogger(self, obj):
        return obj.tasklogger_id is not None

    def validate_name(self, value):
        value = " ".join(value.split())
        if not value:
            raise serializers.ValidationError("Enter a name.")
        clash = InternalParty.objects.filter(kind=InternalParty.KIND_EMPLOYEE, name__iexact=value)
        if self.instance is not None:
            clash = clash.exclude(pk=self.instance.pk)
        if clash.exists():
            raise serializers.ValidationError("There is already an employee with this name.")
        return value

    def create(self, validated_data):
        return InternalParty.objects.create(kind=InternalParty.KIND_EMPLOYEE, **validated_data)


def _party_payload(party_type, party):
    """Compact {type, id, name, kind?} used by detail/list views to render a
    party as a link (client/supplier) or a plain tagged name (internal)."""
    if party is None:
        return None
    payload = {"type": party_type, "id": party.pk, "name": party.name}
    if party_type == "internal":
        payload["kind"] = party.kind
        payload["kind_label"] = party.get_kind_display()
    return payload


class ProductSerializer(serializers.ModelSerializer):
    display_name = serializers.SerializerMethodField()
    category = serializers.PrimaryKeyRelatedField(
        queryset=Category.objects.all(),
        required=False,
    )
    category_name_input = serializers.CharField(
        required=False,
        write_only=True,
        allow_blank=True,
    )
    brand = serializers.PrimaryKeyRelatedField(
        queryset=Brand.objects.all(),
        required=False,
        write_only=True,
    )
    brand_name_input = serializers.CharField(
        required=False,
        write_only=True,
        allow_blank=True,
    )
    model = serializers.PrimaryKeyRelatedField(
        queryset=ProductModel.objects.all(),
        required=False,
    )
    model_name_input = serializers.CharField(
        required=False,
        write_only=True,
        allow_blank=True,
    )
    category_name = serializers.CharField(source="category.name", read_only=True)
    brand_id = serializers.IntegerField(source="model.brand_id", read_only=True)
    brand_name = serializers.CharField(source="model.brand.brandname", read_only=True)
    model_name = serializers.CharField(source="model.modelname", read_only=True)
    total_units = serializers.SerializerMethodField()
    available_units = serializers.SerializerMethodField()
    reserved_units = serializers.SerializerMethodField()
    issued_units = serializers.SerializerMethodField()
    sold_units = serializers.SerializerMethodField()
    repair_units = serializers.SerializerMethodField()
    removed_units = serializers.SerializerMethodField()
    is_low_stock = serializers.SerializerMethodField()
    is_out_of_stock = serializers.SerializerMethodField()
    stock_alert_tone = serializers.SerializerMethodField()
    group = serializers.PrimaryKeyRelatedField(
        queryset=ProductGroup.objects.filter(isactive=True),
        required=False,
        allow_null=True,
    )
    # Typed in the form's "Create group" option; the group is created together
    # with the product, in the same transaction (like Category and Brand).
    group_name_input = serializers.CharField(
        required=False,
        write_only=True,
        allow_blank=True,
    )
    group_low_stock_alert_input = serializers.IntegerField(
        required=False,
        write_only=True,
        allow_null=True,
        min_value=0,
    )
    group_name = serializers.SerializerMethodField()
    group_low_stock_alert = serializers.SerializerMethodField()
    # The Low Stock Alert this product is actually judged by: its group's when it
    # is in an active group, otherwise its own.
    effective_low_stock_alert = serializers.SerializerMethodField()
    # Merged counts across the whole group (null when ungrouped).
    group_stock = serializers.SerializerMethodField()

    class Meta:
        model = Product
        fields = (
            "id",
            "descript",
            "display_name",
            "category",
            "category_name",
            "category_name_input",
            "model",
            "model_name",
            "brand_id",
            "brand_name",
            "brand",
            "brand_name_input",
            "model_name_input",
            "sku",
            "barcode",
            "image",
            "reorder_stock_level",
            "last_cost",
            "last_sale_price",
            "group",
            "group_name",
            "group_name_input",
            "group_low_stock_alert_input",
            "group_low_stock_alert",
            "effective_low_stock_alert",
            "group_stock",
            "crdate",
            "isactive",
            "total_units",
            "available_units",
            "reserved_units",
            "issued_units",
            "sold_units",
            "repair_units",
            "removed_units",
            "is_low_stock",
            "is_out_of_stock",
            "stock_alert_tone",
        )
        read_only_fields = (
            "sku",
            "crdate",
            "total_units",
            "available_units",
            "reserved_units",
            "issued_units",
            "sold_units",
            "repair_units",
            "removed_units",
            "is_low_stock",
            "is_out_of_stock",
            "stock_alert_tone",
        )
        validators = []

    def get_display_name(self, obj):
        return str(obj)

    def validate(self, attrs):
        attrs = super().validate(attrs)
        category = attrs.get("category") or getattr(self.instance, "category", None)
        category_name = attrs.get("category_name_input", "").strip()
        model = attrs.get("model") or getattr(self.instance, "model", None)
        brand = attrs.get("brand")
        brand_name = attrs.get("brand_name_input", "").strip()
        model_name = attrs.get("model_name_input", "").strip()

        errors = {}
        request = self.context.get("request")
        if (
            attrs.get("group_name_input", "").strip()
            and not attrs.get("group")
            and request is not None
            and not request.user.has_perm(stock_constants.ADD_PRODUCT_GROUP)
        ):
            errors["group_name_input"] = "You do not have permission to create product groups."
        if not category and not category_name:
            errors["category"] = "Select or enter a Category."
        if not model and not ((brand or brand_name) and model_name):
            if not brand and not brand_name:
                errors["brand"] = "Brand is required to save a Model name."
            if not model_name:
                errors["model_name_input"] = "Enter a Model name."
        if errors:
            raise serializers.ValidationError(errors)

        return attrs

    def _save_with_model_name(self, attrs, save_func, previous_group=None):
        with transaction.atomic():
            request = self.context.get("request")
            changed_by = getattr(request, "user", None)
            group_name = attrs.pop("group_name_input", "").strip()
            group_alert = attrs.pop("group_low_stock_alert_input", None)
            if group_name and not attrs.get("group"):
                member_alert = attrs.get(
                    "reorder_stock_level",
                    getattr(self.instance, "reorder_stock_level", 0),
                )
                try:
                    attrs["group"] = resolve_product_group(
                        name_input=group_name,
                        low_stock_alert=group_alert,
                        member_alert=member_alert or 0,
                        changed_by=changed_by,
                    )
                except DjangoValidationError as exc:
                    raise serializers.ValidationError({"group_name_input": exc.messages}) from exc

            category_name = attrs.pop("category_name_input", "").strip()
            if not attrs.get("category") and category_name:
                attrs["category"], _created = Category.objects.get_or_create(name=category_name)

            brand = attrs.pop("brand", None)
            brand_name = attrs.pop("brand_name_input", "").strip()
            if not brand and brand_name:
                brand, _created = Brand.objects.get_or_create(brandname=brand_name)

            model_name = attrs.pop("model_name_input", "").strip()
            if not attrs.get("model") and brand and model_name:
                attrs["model"], _created = ProductModel.objects.get_or_create(
                    brand=brand,
                    modelname=model_name,
                )
            product = save_func(attrs)
            self._log_group_change(product, previous_group, changed_by)
            return product

    @staticmethod
    def _log_group_change(product, previous_group, changed_by):
        """Keep a product joining, leaving or switching groups in the groups' own
        edit histories."""
        current = product.group if product.group_id else None
        if (previous_group.pk if previous_group else None) == (current.pk if current else None):
            return
        if previous_group is not None:
            log_group_membership_change(previous_group, product, joined=False, changed_by=changed_by)
        if current is not None:
            log_group_membership_change(current, product, joined=True, changed_by=changed_by)

    def create(self, validated_data):
        return self._save_with_model_name(
            validated_data,
            lambda attrs: super(ProductSerializer, self).create(attrs),
        )

    def update(self, instance, validated_data):
        previous_group = instance.group if instance.group_id else None
        return self._save_with_model_name(
            validated_data,
            lambda attrs: super(ProductSerializer, self).update(instance, attrs),
            previous_group=previous_group,
        )

    def _count(self, obj, annotated_name, fallback_name):
        return getattr(obj, annotated_name, getattr(obj, fallback_name))

    def get_total_units(self, obj):
        return self._count(obj, "api_total_units", "total_units")

    def get_available_units(self, obj):
        return self._count(obj, "api_available_units", "available_units")

    def get_reserved_units(self, obj):
        return self._count(obj, "api_reserved_units", "reserved_units")

    def get_issued_units(self, obj):
        return self._count(obj, "api_issued_units", "issued_units")

    def get_sold_units(self, obj):
        return self._count(obj, "api_sold_units", "sold_units")

    def get_repair_units(self, obj):
        return self._count(obj, "api_repair_units", "repair_units")

    def get_removed_units(self, obj):
        return self._count(obj, "api_removed_units", "removed_units")

    def _merged_group_stock(self, obj):
        """Merged counts of obj's active group, or None. The per-group totals
        are computed once per request (shared through the serializer context)."""
        group = obj.effective_group
        if group is None:
            return None
        totals = self.context.get("_group_stock_totals")
        if totals is None:
            totals = group_stock_totals()
            self.context["_group_stock_totals"] = totals
        return totals.get(group.pk) or {
            "total": 0, "available": 0, "reserved": 0, "issued": 0,
            "repair": 0, "sold": 0, "removed": 0, "member_count": 0,
        }

    # Low/out of stock follow the whole group when there is one -- the merged
    # available count against the group's own alert level -- so a member is never
    # out of stock while another member has stock. Mirrors Product.is_low_stock.
    def get_is_low_stock(self, obj):
        merged = self._merged_group_stock(obj)
        if merged is not None:
            return is_low_stock_level(merged["available"], obj.group.low_stock_alert)
        return is_low_stock_level(self.get_available_units(obj), obj.reorder_stock_level)

    def get_is_out_of_stock(self, obj):
        merged = self._merged_group_stock(obj)
        if merged is not None:
            return merged["available"] == 0
        return self.get_available_units(obj) == 0

    def get_group_name(self, obj):
        group = obj.effective_group
        return group.name if group else ""

    def get_group_low_stock_alert(self, obj):
        group = obj.effective_group
        return group.low_stock_alert if group else None

    def get_effective_low_stock_alert(self, obj):
        group = obj.effective_group
        return group.low_stock_alert if group else obj.reorder_stock_level

    def get_group_stock(self, obj):
        merged = self._merged_group_stock(obj)
        if merged is None:
            return None
        return {
            "total_units": merged["total"],
            "available_units": merged["available"],
            "reserved_units": merged["reserved"],
            "issued_units": merged["issued"],
            "repair_units": merged["repair"],
            "sold_units": merged["sold"],
            "removed_units": merged["removed"],
            "member_count": merged["member_count"],
        }

    def get_stock_alert_tone(self, obj):
        if self.get_is_low_stock(obj):
            return "warning"
        return "normal"


class ProductGroupSerializer(serializers.ModelSerializer):
    """A group with its members and their merged stock. Edits (rename, alert
    level, deactivate) go through update_product_group() so they are logged."""

    stock = serializers.SerializerMethodField()
    members = serializers.SerializerMethodField()
    is_low_stock = serializers.SerializerMethodField()
    is_out_of_stock = serializers.SerializerMethodField()

    class Meta:
        model = ProductGroup
        fields = (
            "id",
            "name",
            "low_stock_alert",
            "crdate",
            "isactive",
            "stock",
            "members",
            "is_low_stock",
            "is_out_of_stock",
        )
        read_only_fields = ("crdate",)
        # Name uniqueness (case-insensitive) is checked in the service.
        extra_kwargs = {"name": {"validators": []}}

    def _lookups(self):
        lookups = self.context.get("_group_lookups")
        if lookups is None:
            instance = self.instance
            if instance is None:
                ids = []
            elif isinstance(instance, ProductGroup):
                ids = [instance.pk]
            else:
                ids = [group.pk for group in instance]
            lookups = {"stock": group_stock_totals(), "members": group_members(ids)}
            self.context["_group_lookups"] = lookups
        return lookups

    def get_stock(self, obj):
        if not obj.isactive:
            return None
        merged = self._lookups()["stock"].get(obj.pk) or {}
        return {
            "total_units": merged.get("total", 0),
            "available_units": merged.get("available", 0),
            "reserved_units": merged.get("reserved", 0),
            "issued_units": merged.get("issued", 0),
            "repair_units": merged.get("repair", 0),
        }

    def get_members(self, obj):
        return self._lookups()["members"].get(obj.pk, []) if obj.isactive else []

    def get_is_low_stock(self, obj):
        stock = self.get_stock(obj)
        return bool(stock) and is_low_stock_level(stock["available_units"], obj.low_stock_alert)

    def get_is_out_of_stock(self, obj):
        stock = self.get_stock(obj)
        return bool(stock) and stock["available_units"] == 0

    def validate_name(self, value):
        name = value.strip()
        if not name:
            raise serializers.ValidationError("Group name is required.")
        return name

    def update(self, instance, validated_data):
        try:
            return update_product_group(
                instance,
                name=validated_data.get("name"),
                low_stock_alert=validated_data.get("low_stock_alert"),
                isactive=validated_data.get("isactive"),
                changed_by=getattr(self.context.get("request"), "user", None),
            )
        except DjangoValidationError as exc:
            raise serializers.ValidationError(exc.messages) from exc


class ProductUnitSerializer(serializers.ModelSerializer):
    product_name = serializers.SerializerMethodField()
    product_sku = serializers.CharField(source="product.sku", read_only=True)
    product_barcode = serializers.CharField(source="product.barcode", read_only=True)
    category_id = serializers.IntegerField(source="product.category_id", read_only=True)
    category_name = serializers.CharField(source="product.category.name", read_only=True)
    brand_id = serializers.IntegerField(source="product.model.brand_id", read_only=True)
    brand_name = serializers.CharField(
        source="product.model.brand.brandname",
        read_only=True,
    )
    model_name = serializers.CharField(source="product.model.modelname", read_only=True)
    supplier_name = serializers.SerializerMethodField()
    status_label = serializers.SerializerMethodField()
    owner_client_name = serializers.CharField(
        source="owner_client.name", read_only=True, default=""
    )
    group = serializers.SerializerMethodField()
    group_name = serializers.SerializerMethodField()

    class Meta:
        model = ProductUnit
        fields = (
            "id",
            "product",
            "product_name",
            "product_sku",
            "product_barcode",
            "group",
            "group_name",
            "category_id",
            "category_name",
            "brand_id",
            "brand_name",
            "model_name",
            "serial_number",
            "serial_is_generated",
            "status",
            "status_label",
            "supplier",
            "supplier_name",
            "owner_client",
            "owner_client_name",
            "cost",
            "selling_price",
            "purchase_date",
            "sold_date",
            "notes",
            "crdate",
            "isactive",
        )
        read_only_fields = (
            "crdate",
            "sold_date",
            "owner_client",
            "owner_client_name",
            "serial_is_generated",
        )
        # A new unit may omit the serial: the backend then generates one and
        # flags the unit (see validate). Blank is still rejected on update.
        extra_kwargs = {"serial_number": {"required": False, "allow_blank": True}}

    def validate(self, attrs):
        attrs = super().validate(attrs)
        if self.instance is None:
            if not (attrs.get("serial_number") or "").strip():
                attrs["serial_number"] = generate_unit_serial(attrs["product"])
                attrs["serial_is_generated"] = True
        elif "serial_number" in attrs:
            if not attrs["serial_number"].strip():
                raise serializers.ValidationError(
                    {"serial_number": "This field may not be blank."}
                )
            # A person typing a serial makes it a real one.
            if attrs["serial_number"] != self.instance.serial_number:
                attrs["serial_is_generated"] = False
        return attrs

    def get_product_name(self, obj):
        return str(obj.product)

    def get_group(self, obj):
        group = obj.product.effective_group
        return group.pk if group else None

    def get_group_name(self, obj):
        group = obj.product.effective_group
        return group.name if group else ""

    def get_status_label(self, obj):
        return obj.status_label

    def get_supplier_name(self, obj):
        return obj.supplier.name if obj.supplier else None


class ProductUnitCorrectionSerializer(serializers.ModelSerializer):
    """Edits a unit's own details through update_product_unit_details(); the
    status is not editable here."""

    class Meta:
        model = ProductUnit
        fields = ("serial_number", "purchase_date", "supplier", "cost", "notes")
        extra_kwargs = {
            # Uniqueness is checked (with a readable message) in the service.
            "serial_number": {"required": False, "validators": []},
            "purchase_date": {"required": False},
            "supplier": {"required": False},
            "cost": {"required": False},
            "notes": {"required": False, "allow_blank": True},
        }

    def update(self, instance, validated_data):
        old_serial = instance.serial_number
        try:
            with transaction.atomic():
                unit = update_product_unit_details(
                    instance,
                    **validated_data,
                    changed_by=getattr(self.context.get("request"), "user", None),
                )
                # A person typing a serial makes it a real one.
                if unit.serial_is_generated and unit.serial_number != old_serial:
                    unit.serial_is_generated = False
                    unit.save(update_fields=("serial_is_generated",))
                return unit
        except DjangoValidationError as exc:
            raise serializers.ValidationError(exc.messages) from exc

    def to_representation(self, instance):
        return ProductUnitSerializer(instance, context=self.context).data


class StockMovementSerializer(serializers.ModelSerializer):
    movement_type_label = serializers.CharField(
        source="type_label",
        read_only=True,
    )
    product_name = serializers.SerializerMethodField()
    product_sku = serializers.CharField(source="product.sku", read_only=True)
    serial_number = serializers.CharField(
        source="product_unit.serial_number",
        read_only=True,
    )
    serial_is_generated = serializers.BooleanField(
        source="product_unit.serial_is_generated",
        read_only=True,
        default=False,
    )
    performed_by_name = serializers.SerializerMethodField()
    party = serializers.SerializerMethodField()
    receiving_number = serializers.SerializerMethodField()
    delivery_number = serializers.SerializerMethodField()
    reservation = serializers.IntegerField(source="reservation_record_id", read_only=True)
    reservation_number = serializers.SerializerMethodField()
    issue = serializers.IntegerField(source="issue_record_id", read_only=True)
    issue_number = serializers.SerializerMethodField()
    repair = serializers.IntegerField(source="repair_record_id", read_only=True)
    repair_number = serializers.SerializerMethodField()
    client_return = serializers.IntegerField(source="client_return_record_id", read_only=True)
    client_return_number = serializers.SerializerMethodField()
    removal = serializers.IntegerField(source="removal_record_id", read_only=True)
    removal_number = serializers.SerializerMethodField()

    class Meta:
        model = StockMovement
        fields = (
            "id",
            "product",
            "product_name",
            "product_sku",
            "product_unit",
            "serial_number",
            "serial_is_generated",
            "movement_type",
            "movement_type_label",
            "from_status",
            "to_status",
            "reason",
            "notes",
            "performed_by",
            "performed_by_name",
            "party",
            "movement_date",
            "receiving_record",
            "receiving_number",
            "delivery_record",
            "delivery_number",
            "reservation",
            "reservation_record",
            "reservation_number",
            "issue",
            "issue_record",
            "issue_number",
            "repair",
            "repair_record",
            "repair_number",
            "client_return",
            "client_return_record",
            "client_return_number",
            "removal",
            "removal_record",
            "removal_number",
            "reference",
            "crdate",
            "isactive",
        )
        read_only_fields = fields

    def get_product_name(self, obj):
        return str(obj.product)

    def get_performed_by_name(self, obj):
        return obj.performed_by.get_username() if obj.performed_by else ""

    def get_party(self, obj):
        found = movement_party(obj)
        if not found:
            return None
        party_type, party, name = found
        # The party row can be gone or never linked; the name snapshot remains.
        return _party_payload(party_type, party) or {"type": party_type, "id": None, "name": name}

    def get_receiving_number(self, obj):
        return obj.receiving_record.receiving_number if obj.receiving_record else ""

    def get_delivery_number(self, obj):
        return obj.delivery_record.delivery_number if obj.delivery_record else ""

    def get_reservation_number(self, obj):
        return obj.reservation_record.reservation_number if obj.reservation_record else ""

    def get_issue_number(self, obj):
        return obj.issue_record.issue_number if obj.issue_record else ""

    def get_repair_number(self, obj):
        return obj.repair_record.repair_number if obj.repair_record else ""

    def get_client_return_number(self, obj):
        return obj.client_return_record.return_number if obj.client_return_record else ""

    def get_removal_number(self, obj):
        return obj.removal_record.removal_number if obj.removal_record else ""


class DeliveryItemSerializer(serializers.ModelSerializer):
    product_name = serializers.SerializerMethodField()
    product_sku = serializers.CharField(source="product.sku", read_only=True)
    serial_number = serializers.CharField(
        source="product_unit.serial_number",
        read_only=True,
    )
    serial_is_generated = serializers.BooleanField(
        source="product_unit.serial_is_generated",
        read_only=True,
        default=False,
    )
    product_unit_status = serializers.CharField(
        source="product_unit.status",
        read_only=True,
    )
    product_unit_status_label = serializers.CharField(
        source="product_unit.status_label",
        read_only=True,
    )

    class Meta:
        model = DeliveryItem
        fields = (
            "id",
            "product",
            "product_name",
            "product_sku",
            "product_unit",
            "serial_number",
            "serial_is_generated",
            "product_unit_status",
            "product_unit_status_label",
            "sale_price",
            "notes",
            "crdate",
            "isactive",
        )
        read_only_fields = fields

    def get_product_name(self, obj):
        return str(obj.product)


class ReservationItemSerializer(serializers.ModelSerializer):
    product_name = serializers.SerializerMethodField()
    product_sku = serializers.CharField(source="product.sku", read_only=True)
    serial_number = serializers.CharField(
        source="product_unit.serial_number",
        read_only=True,
    )
    serial_is_generated = serializers.BooleanField(
        source="product_unit.serial_is_generated",
        read_only=True,
        default=False,
    )
    product_unit_status = serializers.CharField(
        source="product_unit.status",
        read_only=True,
    )
    product_unit_status_label = serializers.CharField(
        source="product_unit.status_label",
        read_only=True,
    )

    class Meta:
        model = ReservationItem
        fields = (
            "id",
            "product",
            "product_name",
            "product_sku",
            "product_unit",
            "serial_number",
            "serial_is_generated",
            "product_unit_status",
            "product_unit_status_label",
            "notes",
            "crdate",
            "isactive",
        )
        read_only_fields = fields

    def get_product_name(self, obj):
        return str(obj.product)


def _linked_client_requests(serializer, requests):
    """[{id, request_number, number}] for a record page's link back to its client
    requests; null without the view permission. Only a single record (a detail
    page or a create response) carries it, so lists do not query per row."""
    if serializer.parent is not None:
        return None
    user = getattr(serializer.context.get("request"), "user", None)
    if not (user and user.has_perm(stock_constants.VIEW_CLIENT_REQUEST)):
        return None
    return [
        {
            "id": client_request.pk,
            "request_number": client_request.request_number,
            # The invoice's number once recorded, else the one read from email.
            "number": client_request.invoice_number or client_request.quotation_number,
        }
        for client_request in requests.distinct().order_by("pk")
    ]


class ReservationRecordSerializer(serializers.ModelSerializer):
    items = ReservationItemSerializer(many=True, read_only=True)
    total_units = serializers.SerializerMethodField()
    unit_ids = serializers.ListField(
        child=serializers.IntegerField(),
        write_only=True,
        required=True,
        allow_empty=False,
    )
    reserved_for_type = serializers.ChoiceField(
        choices=ReservationRecord.RESERVED_FOR_TYPE_CHOICES,
    )
    reserved_for_client = serializers.PrimaryKeyRelatedField(
        queryset=Client.objects.filter(isactive=True),
        required=False,
        allow_null=True,
    )
    reserved_for_supplier = serializers.PrimaryKeyRelatedField(
        queryset=Supplier.objects.filter(isactive=True),
        required=False,
        allow_null=True,
    )
    reserved_for_internal = serializers.PrimaryKeyRelatedField(
        queryset=InternalParty.objects.filter(isactive=True),
        required=False,
        allow_null=True,
    )
    internal_name_input = serializers.CharField(
        required=False,
        write_only=True,
        allow_blank=True,
    )
    internal_kind_input = serializers.CharField(
        required=False,
        write_only=True,
        allow_blank=True,
    )
    client_name_input = serializers.CharField(
        required=False,
        write_only=True,
        allow_blank=True,
    )
    supplier_name_input = serializers.CharField(
        required=False,
        write_only=True,
        allow_blank=True,
    )
    reserved_for_party = serializers.SerializerMethodField()
    delivery = serializers.SerializerMethodField()
    assignment = serializers.SerializerMethodField()
    client_requests = serializers.SerializerMethodField()
    reserved_by_name = serializers.CharField(
        source="reserved_by.get_username",
        read_only=True,
    )
    released_by_name = serializers.CharField(
        source="released_by.get_username",
        read_only=True,
        default="",
    )

    class Meta:
        model = ReservationRecord
        fields = (
            "id",
            "reservation_number",
            "reserved_for",
            "reserved_for_type",
            "reserved_for_client",
            "reserved_for_supplier",
            "reserved_for_internal",
            "internal_name_input",
            "internal_kind_input",
            "client_name_input",
            "supplier_name_input",
            "reserved_for_party",
            "delivery",
            "assignment",
            "client_requests",
            "reason",
            "notes",
            "status",
            "reserved_by",
            "reserved_by_name",
            "reserved_at",
            "release_reason",
            "released_by",
            "released_by_name",
            "released_at",
            "total_units",
            "unit_ids",
            "items",
            "crdate",
            "isactive",
        )
        read_only_fields = (
            "reservation_number",
            "reserved_for",
            "reserved_for_party",
            "delivery",
            "assignment",
            "status",
            "reserved_by",
            "reserved_by_name",
            "reserved_at",
            "release_reason",
            "released_by",
            "released_by_name",
            "released_at",
            "total_units",
            "items",
            "crdate",
        )

    def get_total_units(self, obj):
        return obj.total_units

    def get_delivery(self, obj):
        # The delivery this reservation was turned into, if any (newest first
        # in case an earlier one was cancelled).
        deliveries = sorted(obj.deliveries.all(), key=lambda row: row.pk, reverse=True)
        if not deliveries:
            return None
        latest = deliveries[0]
        return {
            "id": latest.pk,
            "delivery_number": latest.delivery_number,
            "status": latest.status,
        }

    def get_assignment(self, obj):
        # The assignment this reservation was turned into, if any.
        issues = sorted(obj.issues.all(), key=lambda row: row.pk, reverse=True)
        if not issues:
            return None
        latest = issues[0]
        return {
            "id": latest.pk,
            "issue_number": latest.issue_number,
            "status": latest.status,
        }

    def get_client_requests(self, obj):
        return _linked_client_requests(
            self, ClientRequest.objects.filter(lines__reservation_items__reservation=obj)
        )

    def get_reserved_for_party(self, obj):
        party = _party_payload(
            obj.reserved_for_type,
            {
                ReservationRecord.TYPE_CLIENT: obj.reserved_for_client,
                ReservationRecord.TYPE_SUPPLIER: obj.reserved_for_supplier,
                ReservationRecord.TYPE_INTERNAL: obj.reserved_for_internal,
            }.get(obj.reserved_for_type),
        )
        # The party row can be gone (SET_NULL) or never linked; fall back to
        # the name snapshot so the record still shows who it was for.
        return party or {"type": obj.reserved_for_type, "id": None, "name": obj.reserved_for}

    def create(self, validated_data):
        unit_ids = validated_data.pop("unit_ids")
        request = self.context.get("request")
        try:
            return create_reservation_record(
                unit_ids=unit_ids,
                reserved_by=request.user if request else None,
                **validated_data,
            )
        except DjangoValidationError as exc:
            raise serializers.ValidationError(exc.messages) from exc


class ReservationReleaseSerializer(serializers.Serializer):
    release_reason = serializers.CharField(required=True, allow_blank=False)

    def save(self, **kwargs):
        reservation = self.context["reservation"]
        request = self.context.get("request")
        try:
            return release_reservation_record(
                reservation,
                released_by=request.user if request else None,
                release_reason=self.validated_data["release_reason"],
                cancel=self.context.get("cancel", False),
            )
        except DjangoValidationError as exc:
            raise serializers.ValidationError(exc.messages) from exc


class ReservationRecordCorrectionSerializer(serializers.ModelSerializer):
    reserved_for_type = serializers.ChoiceField(
        choices=ReservationRecord.RESERVED_FOR_TYPE_CHOICES,
        required=False,
    )
    reserved_for_client = serializers.PrimaryKeyRelatedField(
        queryset=Client.objects.filter(isactive=True),
        required=False,
        allow_null=True,
    )
    reserved_for_supplier = serializers.PrimaryKeyRelatedField(
        queryset=Supplier.objects.filter(isactive=True),
        required=False,
        allow_null=True,
    )
    reserved_for_internal = serializers.PrimaryKeyRelatedField(
        queryset=InternalParty.objects.filter(isactive=True),
        required=False,
        allow_null=True,
    )
    internal_name_input = serializers.CharField(required=False, allow_blank=True)
    internal_kind_input = serializers.CharField(required=False, allow_blank=True)
    client_name_input = serializers.CharField(required=False, allow_blank=True)
    supplier_name_input = serializers.CharField(required=False, allow_blank=True)

    class Meta:
        model = ReservationRecord
        fields = (
            "reserved_for_type",
            "reserved_for_client",
            "reserved_for_supplier",
            "reserved_for_internal",
            "internal_name_input",
            "internal_kind_input",
            "client_name_input",
            "supplier_name_input",
            "reason",
            "notes",
        )
        extra_kwargs = {
            "reason": {"required": False, "allow_blank": True},
            "notes": {"required": False, "allow_blank": True},
        }

    def update(self, instance, validated_data):
        try:
            return update_reservation_record_header(
                instance,
                changed_by=getattr(self.context.get("request"), "user", None),
                **validated_data,
            )
        except DjangoValidationError as exc:
            raise serializers.ValidationError(exc.messages) from exc

    def to_representation(self, instance):
        return ReservationRecordSerializer(instance, context=self.context).data


class IssueItemSerializer(serializers.ModelSerializer):
    product_name = serializers.SerializerMethodField()
    product_sku = serializers.CharField(source="product.sku", read_only=True)
    serial_number = serializers.CharField(
        source="product_unit.serial_number",
        read_only=True,
    )
    serial_is_generated = serializers.BooleanField(
        source="product_unit.serial_is_generated",
        read_only=True,
        default=False,
    )
    product_unit_status = serializers.CharField(
        source="product_unit.status",
        read_only=True,
    )
    product_unit_status_label = serializers.CharField(
        source="product_unit.status_label",
        read_only=True,
    )

    class Meta:
        model = IssueItem
        fields = (
            "id",
            "product",
            "product_name",
            "product_sku",
            "product_unit",
            "serial_number",
            "serial_is_generated",
            "product_unit_status",
            "product_unit_status_label",
            "notes",
            "crdate",
            "isactive",
        )
        read_only_fields = fields

    def get_product_name(self, obj):
        return str(obj.product)


class IssueRecordSerializer(serializers.ModelSerializer):
    items = IssueItemSerializer(many=True, read_only=True)
    total_units = serializers.SerializerMethodField()
    unit_ids = serializers.ListField(
        child=serializers.IntegerField(),
        write_only=True,
        required=True,
        allow_empty=False,
    )
    assigned_to = serializers.PrimaryKeyRelatedField(
        queryset=InternalParty.objects.filter(isactive=True),
        required=False,
        allow_null=True,
    )
    assigned_to_name_input = serializers.CharField(
        required=False,
        write_only=True,
        allow_blank=True,
    )
    assigned_to_kind_input = serializers.CharField(
        required=False,
        write_only=True,
        allow_blank=True,
    )
    assigned_to_party = serializers.SerializerMethodField()
    from_reservation = serializers.PrimaryKeyRelatedField(
        queryset=ReservationRecord.objects.all(),
        required=False,
        allow_null=True,
    )
    from_reservation_number = serializers.CharField(
        source="from_reservation.reservation_number",
        read_only=True,
        default="",
    )
    is_overdue = serializers.BooleanField(read_only=True)
    issued_by_name = serializers.CharField(
        source="issued_by.get_username",
        read_only=True,
    )
    returned_by_name = serializers.CharField(
        source="returned_by.get_username",
        read_only=True,
        default="",
    )

    class Meta:
        model = IssueRecord
        fields = (
            "id",
            "issue_number",
            "issued_to",
            "assigned_to",
            "assigned_to_name_input",
            "assigned_to_kind_input",
            "assigned_to_party",
            "from_reservation",
            "from_reservation_number",
            "reason",
            "issue_date",
            "expected_return_date",
            "is_overdue",
            "returned_date",
            "notes",
            "status",
            "issued_by",
            "issued_by_name",
            "returned_by",
            "returned_by_name",
            "return_reason",
            "returned_at",
            "total_units",
            "unit_ids",
            "items",
            "crdate",
            "isactive",
        )
        read_only_fields = (
            "issue_number",
            "issued_to",
            "assigned_to_party",
            "is_overdue",
            "returned_date",
            "status",
            "issued_by",
            "issued_by_name",
            "returned_by",
            "returned_by_name",
            "return_reason",
            "returned_at",
            "total_units",
            "items",
            "crdate",
        )

    def get_total_units(self, obj):
        return obj.total_units

    def get_assigned_to_party(self, obj):
        party = _party_payload("internal", obj.assigned_to)
        return party or {"type": "internal", "id": None, "name": obj.issued_to}

    def create(self, validated_data):
        unit_ids = validated_data.pop("unit_ids")
        request = self.context.get("request")
        try:
            return create_issue_record(
                unit_ids=unit_ids,
                issued_by=request.user if request else None,
                **validated_data,
            )
        except DjangoValidationError as exc:
            raise serializers.ValidationError(exc.messages) from exc


class IssueReturnSerializer(serializers.Serializer):
    return_reason = serializers.CharField(required=True, allow_blank=False)
    returned_date = serializers.DateField(required=False)

    def save(self, **kwargs):
        issue = self.context["issue"]
        request = self.context.get("request")
        try:
            return return_issue_record(
                issue,
                returned_by=request.user if request else None,
                return_reason=self.validated_data["return_reason"],
                returned_date=self.validated_data.get("returned_date"),
            )
        except DjangoValidationError as exc:
            raise serializers.ValidationError(exc.messages) from exc


class IssueRecordCorrectionSerializer(serializers.ModelSerializer):
    assigned_to = serializers.PrimaryKeyRelatedField(
        queryset=InternalParty.objects.filter(isactive=True),
        required=False,
        allow_null=True,
    )
    assigned_to_name_input = serializers.CharField(required=False, allow_blank=True)
    assigned_to_kind_input = serializers.CharField(required=False, allow_blank=True)

    class Meta:
        model = IssueRecord
        fields = (
            "assigned_to",
            "assigned_to_name_input",
            "assigned_to_kind_input",
            "reason",
            "issue_date",
            "expected_return_date",
            "notes",
        )
        extra_kwargs = {
            "reason": {"required": False, "allow_blank": True},
            "issue_date": {"required": False},
            "expected_return_date": {"required": False, "allow_null": True},
            "notes": {"required": False, "allow_blank": True},
        }

    def update(self, instance, validated_data):
        try:
            return update_issue_record_header(
                instance,
                changed_by=getattr(self.context.get("request"), "user", None),
                **validated_data,
            )
        except DjangoValidationError as exc:
            raise serializers.ValidationError(exc.messages) from exc

    def to_representation(self, instance):
        return IssueRecordSerializer(instance, context=self.context).data


class RepairItemSerializer(serializers.ModelSerializer):
    is_client_owned = serializers.SerializerMethodField()
    product_name = serializers.SerializerMethodField()
    product_sku = serializers.CharField(source="product.sku", read_only=True)
    serial_number = serializers.CharField(
        source="product_unit.serial_number",
        read_only=True,
    )
    serial_is_generated = serializers.BooleanField(
        source="product_unit.serial_is_generated",
        read_only=True,
        default=False,
    )
    product_unit_status = serializers.CharField(
        source="product_unit.status",
        read_only=True,
    )
    product_unit_status_label = serializers.CharField(
        source="product_unit.status_label",
        read_only=True,
    )

    class Meta:
        model = RepairItem
        fields = (
            "id",
            "product",
            "product_name",
            "product_sku",
            "product_unit",
            "serial_number",
            "serial_is_generated",
            "product_unit_status",
            "product_unit_status_label",
            "is_client_owned",
            "notes",
            "resolution_notes",
            "crdate",
            "isactive",
        )
        read_only_fields = fields

    def get_is_client_owned(self, obj):
        return bool(obj.product_unit_id and obj.product_unit.owner_client_id)

    def get_product_name(self, obj):
        return str(obj.product)


class ClientItemInputSerializer(serializers.Serializer):
    """One item a client brought in that is not in the system yet."""

    product = serializers.PrimaryKeyRelatedField(queryset=Product.objects.filter(isactive=True))
    serial_number = serializers.CharField(max_length=150)


class RepairRecordSerializer(serializers.ModelSerializer):
    items = RepairItemSerializer(many=True, read_only=True)
    total_units = serializers.SerializerMethodField()
    unit_ids = serializers.ListField(
        child=serializers.IntegerField(),
        write_only=True,
        required=False,
        allow_empty=True,
        default=list,
    )
    client_items = ClientItemInputSerializer(many=True, write_only=True, required=False)
    source_client_name_input = serializers.CharField(
        required=False,
        write_only=True,
        allow_blank=True,
    )
    vendor = serializers.PrimaryKeyRelatedField(
        queryset=Supplier.objects.filter(isactive=True),
        required=False,
        allow_null=True,
    )
    vendor_name_input = serializers.CharField(
        required=False,
        write_only=True,
        allow_blank=True,
    )
    vendor_name = serializers.CharField(source="vendor.name", read_only=True, default="")
    source = serializers.ChoiceField(
        choices=RepairRecord.SOURCE_CHOICES,
        required=False,
        default=RepairRecord.SOURCE_INTERNAL_STOCK,
    )
    source_label = serializers.CharField(source="get_source_display", read_only=True)
    source_client = serializers.PrimaryKeyRelatedField(
        queryset=Client.objects.filter(isactive=True),
        required=False,
        allow_null=True,
    )
    source_internal = serializers.PrimaryKeyRelatedField(
        queryset=InternalParty.objects.filter(isactive=True),
        required=False,
        allow_null=True,
    )
    source_internal_name_input = serializers.CharField(
        required=False,
        write_only=True,
        allow_blank=True,
    )
    source_internal_kind_input = serializers.CharField(
        required=False,
        write_only=True,
        allow_blank=True,
    )
    source_party = serializers.SerializerMethodField()
    return_delivery_id = serializers.SerializerMethodField()
    return_delivery_number = serializers.SerializerMethodField()
    client_return_id = serializers.IntegerField(read_only=True)
    sent_by_name = serializers.CharField(
        source="sent_by.get_username",
        read_only=True,
    )
    resolved_by_name = serializers.CharField(
        source="resolved_by.get_username",
        read_only=True,
        default="",
    )
    client_return_number = serializers.CharField(
        source="client_return.return_number",
        read_only=True,
        default="",
    )

    class Meta:
        model = RepairRecord
        fields = (
            "id",
            "repair_number",
            "repair_reason",
            "vendor",
            "vendor_name_input",
            "vendor_name",
            "source",
            "source_label",
            "source_client",
            "source_internal",
            "source_internal_name_input",
            "source_internal_kind_input",
            "source_party",
            "return_delivery_id",
            "return_delivery_number",
            "client_return_id",
            "repair_date",
            "resolved_date",
            "resolution",
            "resolution_notes",
            "notes",
            "status",
            "sent_by",
            "sent_by_name",
            "resolved_by",
            "resolved_by_name",
            "resolved_at",
            "client_return",
            "client_return_number",
            "total_units",
            "unit_ids",
            "client_items",
            "source_client_name_input",
            "items",
            "crdate",
            "isactive",
        )
        read_only_fields = (
            "repair_number",
            "vendor_name",
            "source_label",
            "source_party",
            "return_delivery_id",
            "return_delivery_number",
            "client_return_id",
            "resolved_date",
            "resolution",
            "resolution_notes",
            "status",
            "sent_by",
            "sent_by_name",
            "resolved_by",
            "resolved_by_name",
            "resolved_at",
            "client_return",
            "client_return_number",
            "total_units",
            "items",
            "crdate",
        )

    def get_total_units(self, obj):
        return obj.total_units

    def _return_delivery(self, obj):
        return obj.return_deliveries.filter(is_warranty_return=True).order_by("-pk").first()

    def get_return_delivery_id(self, obj):
        delivery = self._return_delivery(obj)
        return delivery.pk if delivery else None

    def get_return_delivery_number(self, obj):
        delivery = self._return_delivery(obj)
        return delivery.delivery_number if delivery else ""

    def get_source_party(self, obj):
        if obj.source in (RepairRecord.SOURCE_CLIENT_RETURN, RepairRecord.SOURCE_CLIENT_ITEM):
            return _party_payload("client", obj.source_client)
        if obj.source == RepairRecord.SOURCE_INTERNAL_PARTY:
            return _party_payload("internal", obj.source_internal)
        return None

    def create(self, validated_data):
        unit_ids = validated_data.pop("unit_ids", [])
        request = self.context.get("request")
        try:
            return create_repair_record(
                unit_ids=unit_ids,
                sent_by=request.user if request else None,
                **validated_data,
            )
        except DjangoValidationError as exc:
            raise serializers.ValidationError(exc.messages) from exc


class RepairRecordCorrectionSerializer(serializers.ModelSerializer):
    vendor = serializers.PrimaryKeyRelatedField(
        queryset=Supplier.objects.filter(isactive=True),
        required=False,
        allow_null=False,
    )
    vendor_name_input = serializers.CharField(required=False, allow_blank=True)

    class Meta:
        model = RepairRecord
        fields = (
            "repair_reason",
            "vendor",
            "vendor_name_input",
            "repair_date",
            "notes",
        )
        extra_kwargs = {
            "repair_reason": {"required": False, "allow_blank": False},
            "repair_date": {"required": False},
            "notes": {"required": False, "allow_blank": True},
        }

    def update(self, instance, validated_data):
        try:
            return update_repair_record_header(
                instance,
                changed_by=getattr(self.context.get("request"), "user", None),
                **validated_data,
            )
        except DjangoValidationError as exc:
            raise serializers.ValidationError(exc.messages) from exc

    def to_representation(self, instance):
        return RepairRecordSerializer(instance, context=self.context).data


class RepairResolveSerializer(serializers.Serializer):
    resolution = serializers.ChoiceField(
        choices=(
            ProductUnit.STATUS_AVAILABLE,
            ProductUnit.STATUS_INACTIVE,
            ProductUnit.STATUS_SOLD,
        )
    )
    resolution_notes = serializers.CharField(required=True, allow_blank=False)
    resolved_date = serializers.DateField(required=False)

    def save(self, **kwargs):
        repair = self.context["repair"]
        request = self.context.get("request")
        try:
            return resolve_repair_record(
                repair,
                resolved_by=request.user if request else None,
                resolution=self.validated_data["resolution"],
                resolution_notes=self.validated_data["resolution_notes"],
                resolved_date=self.validated_data.get("resolved_date"),
            )
        except DjangoValidationError as exc:
            raise serializers.ValidationError(exc.messages) from exc


class RemovalItemSerializer(serializers.ModelSerializer):
    product_name = serializers.SerializerMethodField()
    product_sku = serializers.CharField(source="product.sku", read_only=True)
    serial_number = serializers.CharField(
        source="product_unit.serial_number",
        read_only=True,
    )
    serial_is_generated = serializers.BooleanField(
        source="product_unit.serial_is_generated",
        read_only=True,
        default=False,
    )
    product_unit_status = serializers.CharField(
        source="product_unit.status",
        read_only=True,
    )
    product_unit_status_label = serializers.CharField(
        source="product_unit.status_label",
        read_only=True,
    )

    class Meta:
        model = RemovalItem
        fields = (
            "id",
            "product",
            "product_name",
            "product_sku",
            "product_unit",
            "serial_number",
            "serial_is_generated",
            "product_unit_status",
            "product_unit_status_label",
            "notes",
            "crdate",
            "isactive",
        )
        read_only_fields = fields

    def get_product_name(self, obj):
        return str(obj.product)


class RemovalRecordSerializer(serializers.ModelSerializer):
    items = RemovalItemSerializer(many=True, read_only=True)
    total_units = serializers.SerializerMethodField()
    unit_ids = serializers.ListField(
        child=serializers.IntegerField(),
        write_only=True,
        required=True,
        allow_empty=False,
    )
    reason_label = serializers.CharField(source="get_reason_display", read_only=True)
    removed_by_name = serializers.CharField(
        source="removed_by.get_username",
        read_only=True,
        default="",
    )

    class Meta:
        model = RemovalRecord
        fields = (
            "id",
            "removal_number",
            "reason",
            "reason_label",
            "removal_date",
            "notes",
            "removed_by",
            "removed_by_name",
            "total_units",
            "unit_ids",
            "items",
            "crdate",
            "isactive",
        )
        read_only_fields = (
            "removal_number",
            "reason_label",
            "removed_by",
            "removed_by_name",
            "total_units",
            "items",
            "crdate",
        )

    def get_total_units(self, obj):
        return obj.total_units

    def create(self, validated_data):
        unit_ids = validated_data.pop("unit_ids")
        request = self.context.get("request")
        try:
            return create_removal_record(
                unit_ids=unit_ids,
                removed_by=request.user if request else None,
                **validated_data,
            )
        except DjangoValidationError as exc:
            raise serializers.ValidationError(exc.messages) from exc


class ClientReturnItemSerializer(serializers.ModelSerializer):
    delivery = serializers.IntegerField(source="delivery_item.delivery_id", read_only=True)
    delivery_number = serializers.CharField(
        source="delivery_item.delivery.delivery_number",
        read_only=True,
    )
    product_name = serializers.SerializerMethodField()
    product_sku = serializers.CharField(source="product.sku", read_only=True)
    serial_number = serializers.CharField(
        source="product_unit.serial_number",
        read_only=True,
    )
    serial_is_generated = serializers.BooleanField(
        source="product_unit.serial_is_generated",
        read_only=True,
        default=False,
    )
    product_unit_status = serializers.CharField(
        source="product_unit.status",
        read_only=True,
    )
    product_unit_status_label = serializers.CharField(
        source="product_unit.status_label",
        read_only=True,
    )

    class Meta:
        model = ClientReturnItem
        fields = (
            "id",
            "delivery_item",
            "delivery",
            "delivery_number",
            "product",
            "product_name",
            "product_sku",
            "product_unit",
            "serial_number",
            "serial_is_generated",
            "product_unit_status",
            "product_unit_status_label",
            "notes",
            "crdate",
            "isactive",
        )
        read_only_fields = fields

    def get_product_name(self, obj):
        return str(obj.product)


class ClientReturnRecordSerializer(serializers.ModelSerializer):
    items = ClientReturnItemSerializer(many=True, read_only=True)
    total_units = serializers.SerializerMethodField()
    unit_ids = serializers.ListField(
        child=serializers.IntegerField(),
        write_only=True,
        required=True,
        allow_empty=False,
    )
    delivery_number = serializers.CharField(
        source="delivery.delivery_number",
        read_only=True,
        default="",
    )
    # The client comes from the units' latest delivery. A client sent here is
    # only cross-checked against it by the service (mismatch is rejected).
    client = serializers.PrimaryKeyRelatedField(
        queryset=Client.objects.filter(isactive=True),
        required=False,
        allow_null=True,
        write_only=True,
    )
    client_id = serializers.IntegerField(read_only=True)
    client_name = serializers.CharField(source="client.name", read_only=True, default="")
    repair_vendor = serializers.PrimaryKeyRelatedField(
        queryset=Supplier.objects.filter(isactive=True),
        required=False,
        allow_null=True,
        write_only=True,
    )
    repair_vendor_name_input = serializers.CharField(
        required=False,
        write_only=True,
        allow_blank=True,
    )
    received_by_name = serializers.CharField(
        source="received_by.get_username",
        read_only=True,
        default="",
    )
    cancelled_by_name = serializers.CharField(
        source="cancelled_by.get_username",
        read_only=True,
        default="",
    )
    repair_record_id = serializers.SerializerMethodField()
    repair_record_number = serializers.SerializerMethodField()
    repair_vendor_id = serializers.SerializerMethodField()
    repair_vendor_name = serializers.SerializerMethodField()

    class Meta:
        model = ClientReturnRecord
        fields = (
            "id",
            "return_number",
            "delivery",
            "delivery_number",
            "client",
            "client_id",
            "client_name",
            "customer_name",
            "received_from",
            "return_date",
            "reason",
            "resolution",
            "repair_vendor",
            "repair_vendor_name_input",
            "notes",
            "status",
            "cancel_reason",
            "cancelled_at",
            "cancelled_by",
            "cancelled_by_name",
            "received_by",
            "received_by_name",
            "repair_record_id",
            "repair_record_number",
            "repair_vendor_id",
            "repair_vendor_name",
            "total_units",
            "unit_ids",
            "items",
            "crdate",
            "isactive",
        )
        read_only_fields = (
            "return_number",
            "delivery_number",
            "client_id",
            "client_name",
            "customer_name",
            "status",
            "cancel_reason",
            "cancelled_at",
            "cancelled_by",
            "cancelled_by_name",
            "received_by",
            "received_by_name",
            "repair_record_id",
            "repair_record_number",
            "repair_vendor_id",
            "repair_vendor_name",
            "total_units",
            "items",
            "crdate",
        )

    def get_total_units(self, obj):
        return obj.total_units

    def validate(self, attrs):
        if (
            attrs.get("resolution") == ClientReturnRecord.RESOLUTION_REPAIR
            and not attrs.get("repair_vendor")
            and not (attrs.get("repair_vendor_name_input") or "").strip()
        ):
            raise serializers.ValidationError(
                {"repair_vendor": "Choose the supplier for units going to repair."}
            )
        return attrs

    def get_repair_vendor_id(self, obj):
        repair = self._latest_repair(obj)
        return repair.vendor_id if repair else None

    def get_repair_vendor_name(self, obj):
        repair = self._latest_repair(obj)
        return repair.vendor.name if repair and repair.vendor_id else ""

    def _latest_repair(self, obj):
        return obj.repair_records.order_by("-crdate").first()

    def get_repair_record_id(self, obj):
        repair = self._latest_repair(obj)
        return repair.id if repair else None

    def get_repair_record_number(self, obj):
        repair = self._latest_repair(obj)
        return repair.repair_number if repair else ""

    def create(self, validated_data):
        unit_ids = validated_data.pop("unit_ids")
        request = self.context.get("request")
        try:
            return create_client_return_record(
                unit_ids=unit_ids,
                received_by=request.user if request else None,
                **validated_data,
            )
        except DjangoValidationError as exc:
            raise serializers.ValidationError(exc.messages) from exc


class ClientReturnRecordCorrectionSerializer(serializers.ModelSerializer):
    class Meta:
        model = ClientReturnRecord
        fields = (
            "received_from",
            "return_date",
            "reason",
            "notes",
        )
        extra_kwargs = {
            "received_from": {"required": False, "allow_blank": True},
            "return_date": {"required": False},
            "reason": {"required": False, "allow_blank": True},
            "notes": {"required": False, "allow_blank": True},
        }

    def update(self, instance, validated_data):
        try:
            return update_client_return_record_header(
                instance,
                changed_by=getattr(self.context.get("request"), "user", None),
                **validated_data,
            )
        except DjangoValidationError as exc:
            raise serializers.ValidationError(exc.messages) from exc

    def to_representation(self, instance):
        return ClientReturnRecordSerializer(instance, context=self.context).data


class ClientReturnRecordCancelSerializer(serializers.Serializer):
    cancel_reason = serializers.CharField(required=True, allow_blank=False)

    def save(self, **kwargs):
        client_return = self.context["client_return"]
        request = self.context.get("request")
        try:
            return cancel_client_return_record(
                client_return,
                cancelled_by=request.user if request else None,
                cancel_reason=self.validated_data["cancel_reason"],
            )
        except DjangoValidationError as exc:
            raise serializers.ValidationError(exc.messages) from exc


class DeliveryRecordSerializer(serializers.ModelSerializer):
    items = DeliveryItemSerializer(many=True, read_only=True)
    total_units = serializers.SerializerMethodField()
    unit_ids = serializers.ListField(
        child=serializers.IntegerField(),
        write_only=True,
        required=True,
        allow_empty=False,
    )
    created_by_name = serializers.CharField(
        source="created_by.get_username",
        read_only=True,
    )
    client = serializers.PrimaryKeyRelatedField(
        queryset=Client.objects.filter(isactive=True),
        required=False,
        allow_null=True,
    )
    client_name = serializers.CharField(source="client.name", read_only=True, default="")
    client_name_input = serializers.CharField(
        required=False,
        write_only=True,
        allow_blank=True,
    )
    unit_sale_prices = serializers.DictField(
        required=False,
        write_only=True,
        default=dict,
    )
    from_repair_number = serializers.CharField(
        source="from_repair.repair_number",
        read_only=True,
        default="",
    )
    from_reservation = serializers.PrimaryKeyRelatedField(
        queryset=ReservationRecord.objects.all(),
        required=False,
        allow_null=True,
    )
    from_reservation_number = serializers.CharField(
        source="from_reservation.reservation_number",
        read_only=True,
        default="",
    )
    client_requests = serializers.SerializerMethodField()

    class Meta:
        model = DeliveryRecord
        fields = (
            "id",
            "delivery_number",
            "is_warranty_return",
            "from_repair",
            "from_repair_number",
            "from_reservation",
            "from_reservation_number",
            "client_requests",
            "client",
            "client_name",
            "client_name_input",
            "customer_name",
            "receiver_name",
            "invoice_number",
            "delivery_date",
            "notes",
            "status",
            "cancel_reason",
            "cancelled_at",
            "cancelled_by",
            "created_by",
            "created_by_name",
            "total_units",
            "unit_ids",
            "unit_sale_prices",
            "items",
            "crdate",
            "isactive",
        )
        read_only_fields = (
            "delivery_number",
            "is_warranty_return",
            "from_repair",
            "from_repair_number",
            "from_reservation_number",
            "client_name",
            "cancel_reason",
            "cancelled_at",
            "cancelled_by",
            "created_by",
            "created_by_name",
            "total_units",
            "items",
            "crdate",
        )
        extra_kwargs = {
            "customer_name": {"required": False, "allow_blank": True},
            "receiver_name": {"required": False, "allow_blank": True},
        }

    def get_total_units(self, obj):
        return obj.total_units

    def get_client_requests(self, obj):
        # A delivery counts for a request only when made from the request's
        # reservation to the request's own client.
        requests = ClientRequest.objects.none()
        if obj.from_reservation_id is not None:
            requests = ClientRequest.objects.filter(
                lines__reservation_items__reservation_id=obj.from_reservation_id,
                client_id=obj.client_id,
            )
        return _linked_client_requests(self, requests)

    def validate_unit_ids(self, value):
        unique_ids = list(dict.fromkeys(value))
        units = ProductUnit.objects.filter(pk__in=unique_ids, isactive=True)
        units_by_id = {unit.pk: unit for unit in units}
        missing_ids = [unit_id for unit_id in unique_ids if unit_id not in units_by_id]

        if missing_ids:
            raise serializers.ValidationError("One or more stock units were not found.")

        return unique_ids

    def validate(self, attrs):
        # Units delivered from a reservation are reserved, not available; the
        # service validates that case against the reservation's own lines.
        if not attrs.get("from_reservation"):
            unavailable_units = ProductUnit.objects.filter(
                pk__in=attrs.get("unit_ids", []),
            ).exclude(status=ProductUnit.STATUS_AVAILABLE)
            if unavailable_units.exists():
                raise serializers.ValidationError(
                    {"unit_ids": "Only available stock units can be delivered."}
                )
        return attrs

    def create(self, validated_data):
        unit_ids = validated_data.pop("unit_ids")
        request = self.context.get("request")
        try:
            return create_delivery_record(
                unit_ids=unit_ids,
                created_by=request.user if request else None,
                **validated_data,
            )
        except DjangoValidationError as exc:
            raise serializers.ValidationError(exc.messages) from exc


class DeliveryItemCorrectionSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    notes = serializers.CharField(required=False, allow_blank=True)


class DeliveryRecordCorrectionSerializer(serializers.ModelSerializer):
    items = DeliveryItemCorrectionSerializer(many=True, required=False)
    client = serializers.PrimaryKeyRelatedField(
        queryset=Client.objects.filter(isactive=True),
        required=False,
        allow_null=True,
    )
    client_name_input = serializers.CharField(
        required=False, write_only=True, allow_blank=True
    )

    class Meta:
        model = DeliveryRecord
        fields = (
            "client",
            "client_name_input",
            "customer_name",
            "receiver_name",
            "invoice_number",
            "delivery_date",
            "notes",
            "items",
        )
        extra_kwargs = {
            "customer_name": {"required": False, "allow_blank": False},
            "receiver_name": {"required": False, "allow_blank": True},
            "invoice_number": {"required": False, "allow_blank": True},
            "delivery_date": {"required": False},
            "notes": {"required": False, "allow_blank": True},
        }

    def update(self, instance, validated_data):
        item_updates = validated_data.pop("items", [])
        try:
            return update_delivery_record_header(
                instance,
                client=validated_data.get("client"),
                client_name_input=validated_data.get("client_name_input", ""),
                customer_name=validated_data.get("customer_name")
                if "customer_name" in validated_data
                else instance.customer_name,
                receiver_name=validated_data.get("receiver_name")
                if "receiver_name" in validated_data
                else instance.receiver_name,
                invoice_number=validated_data.get("invoice_number")
                if "invoice_number" in validated_data
                else instance.invoice_number,
                delivery_date=validated_data.get("delivery_date")
                if "delivery_date" in validated_data
                else instance.delivery_date,
                notes=validated_data.get("notes")
                if "notes" in validated_data
                else instance.notes,
                items=item_updates,
                changed_by=getattr(self.context.get("request"), "user", None),
            )
        except DjangoValidationError as exc:
            raise serializers.ValidationError(exc.messages) from exc

    def to_representation(self, instance):
        return DeliveryRecordSerializer(instance, context=self.context).data


class DeliveryRecordCancelSerializer(serializers.Serializer):
    cancel_reason = serializers.CharField(required=True, allow_blank=False)

    def save(self, **kwargs):
        delivery = self.context["delivery"]
        request = self.context.get("request")
        try:
            return cancel_delivery_record(
                delivery,
                cancelled_by=request.user if request else None,
                cancel_reason=self.validated_data["cancel_reason"],
            )
        except DjangoValidationError as exc:
            raise serializers.ValidationError(exc.messages) from exc


class ReceivingItemSerializer(serializers.ModelSerializer):
    product_name = serializers.SerializerMethodField()
    product_sku = serializers.CharField(source="product.sku", read_only=True)
    product_unit_serial_number = serializers.CharField(
        source="product_unit.serial_number",
        read_only=True,
    )
    serial_is_generated = serializers.BooleanField(
        source="product_unit.serial_is_generated",
        read_only=True,
        default=False,
    )

    class Meta:
        model = ReceivingItem
        fields = (
            "id",
            "product",
            "product_name",
            "product_sku",
            "product_unit",
            "product_unit_serial_number",
            "quantity",
            "serial_number",
            "serial_is_generated",
            "cost",
            "notes",
            "crdate",
            "isactive",
        )
        read_only_fields = fields

    def get_product_name(self, obj):
        return str(obj.product)


class ReceivingItemInputSerializer(serializers.Serializer):
    product = serializers.PrimaryKeyRelatedField(queryset=Product.objects.all())
    product_unit = serializers.PrimaryKeyRelatedField(
        queryset=ProductUnit.objects.filter(isactive=True),
        required=False,
        allow_null=True,
    )
    quantity = serializers.IntegerField(min_value=1, default=1)
    serial_numbers = serializers.ListField(
        child=serializers.CharField(allow_blank=False, trim_whitespace=True),
        required=False,
        allow_empty=False,
    )
    cost = serializers.DecimalField(max_digits=10, decimal_places=2, required=False)
    notes = serializers.CharField(required=False, allow_blank=True)
    # Only matters when the receipt names a client to reserve for; lets one
    # receipt mix client stock and stock that stays available.
    reserve = serializers.BooleanField(required=False, default=True)
    # The client request line these units fill; they are reserved for that
    # request's client.
    request_line = serializers.PrimaryKeyRelatedField(
        queryset=ClientRequestLine.objects.filter(isactive=True),
        required=False,
        allow_null=True,
    )
    # How many of the quantity have no typed serial. The backend makes a serial
    # for each and flags those units serial_is_generated; serial_numbers then
    # holds only the typed/scanned ones.
    auto_serial_count = serializers.IntegerField(min_value=0, required=False, default=0)

    def validate(self, attrs):
        attrs = super().validate(attrs)
        serial_numbers = attrs.get("serial_numbers") or []
        product_unit = attrs.get("product_unit")
        quantity = attrs.get("quantity", 1)
        auto_serial_count = attrs.get("auto_serial_count", 0)

        if product_unit and (serial_numbers or auto_serial_count):
            raise serializers.ValidationError(
                "Use either product_unit or serial_numbers, not both."
            )
        if product_unit:
            attrs["product"] = product_unit.product
            attrs["quantity"] = 1
        if auto_serial_count:
            if len(serial_numbers) + auto_serial_count != quantity:
                raise serializers.ValidationError(
                    "Serial number count plus auto-generated count must match quantity."
                )
        elif serial_numbers and len(serial_numbers) != quantity:
            raise serializers.ValidationError(
                "Serial number count must match quantity."
            )
        if len(serial_numbers) != len(set(serial_numbers)):
            raise serializers.ValidationError("Serial numbers must be unique.")

        return attrs


class ReceivingRecordSerializer(serializers.ModelSerializer):
    items = ReceivingItemSerializer(many=True, read_only=True)
    item_inputs = ReceivingItemInputSerializer(
        many=True,
        write_only=True,
        required=True,
        allow_empty=False,
    )
    total_quantity = serializers.SerializerMethodField()
    supplier_name = serializers.CharField(source="supplier.name", read_only=True)
    supplier_name_input = serializers.CharField(
        required=False,
        write_only=True,
        allow_blank=True,
    )
    created_by_name = serializers.CharField(
        source="created_by.get_username",
        read_only=True,
    )
    idempotency_key = serializers.CharField(
        required=False,
        write_only=True,
        allow_blank=True,
        max_length=64,
    )
    reserve_for_client = serializers.PrimaryKeyRelatedField(
        queryset=Client.objects.filter(isactive=True),
        required=False,
        allow_null=True,
        write_only=True,
    )
    reserve_client_name_input = serializers.CharField(
        required=False,
        write_only=True,
        allow_blank=True,
    )
    reserve_for_internal = serializers.PrimaryKeyRelatedField(
        queryset=InternalParty.objects.filter(isactive=True),
        required=False,
        allow_null=True,
        write_only=True,
    )
    reserve_internal_name_input = serializers.CharField(
        required=False, write_only=True, allow_blank=True
    )
    reserve_internal_kind_input = serializers.CharField(
        required=False, write_only=True, allow_blank=True
    )
    assign_to = serializers.PrimaryKeyRelatedField(
        queryset=InternalParty.objects.filter(isactive=True),
        required=False,
        allow_null=True,
        write_only=True,
    )
    assign_to_name_input = serializers.CharField(
        required=False, write_only=True, allow_blank=True
    )
    assign_to_kind_input = serializers.CharField(
        required=False, write_only=True, allow_blank=True
    )
    reservation = serializers.SerializerMethodField()
    assignment = serializers.SerializerMethodField()
    request_reservations = serializers.SerializerMethodField()
    client_requests = serializers.SerializerMethodField()

    class Meta:
        model = ReceivingRecord
        fields = (
            "id",
            "receiving_number",
            "supplier",
            "supplier_name",
            "supplier_name_input",
            "po_number",
            "supplier_invoice_number",
            "received_date",
            "notes",
            "status",
            "cancel_reason",
            "cancelled_at",
            "cancelled_by",
            "created_by",
            "created_by_name",
            "total_quantity",
            "item_inputs",
            "idempotency_key",
            "reserve_for_client",
            "reserve_client_name_input",
            "reserve_for_internal",
            "reserve_internal_name_input",
            "reserve_internal_kind_input",
            "assign_to",
            "assign_to_name_input",
            "assign_to_kind_input",
            "reservation",
            "assignment",
            "request_reservations",
            "client_requests",
            "items",
            "crdate",
            "isactive",
        )
        read_only_fields = (
            "receiving_number",
            "status",
            "cancel_reason",
            "cancelled_at",
            "cancelled_by",
            "created_by",
            "created_by_name",
            "total_quantity",
            "items",
            "crdate",
        )
        extra_kwargs = {
            "customer_name": {"required": False, "allow_blank": True},
        }

    def get_total_quantity(self, obj):
        return obj.total_quantity

    def get_reservation(self, obj):
        # Only set on the response to the create call that also reserved the stock.
        reservation = getattr(obj, "created_reservation", None)
        if reservation is None:
            return None
        return {
            "id": reservation.pk,
            "reservation_number": reservation.reservation_number,
            "reserved_for": reservation.reserved_for,
        }

    def get_request_reservations(self, obj):
        # Only set on the response to the create call that filled client requests.
        return [
            {
                "request_id": client_request.pk,
                "request_number": client_request.request_number,
                "client_name": client_request.client.name,
                "reservation_id": reservation.pk,
                "reservation_number": reservation.reservation_number,
            }
            for client_request, reservation in getattr(obj, "request_reservations", [])
        ]

    def get_client_requests(self, obj):
        return _linked_client_requests(
            self,
            ClientRequest.objects.filter(
                lines__receiving_items__receiving=obj, lines__receiving_items__isactive=True
            ),
        )

    def get_assignment(self, obj):
        # Only set on the response to the create call that also assigned the stock.
        issue = getattr(obj, "created_assignment", None)
        if issue is None:
            return None
        return {
            "id": issue.pk,
            "issue_number": issue.issue_number,
            "issued_to": issue.issued_to,
        }

    def create(self, validated_data):
        item_inputs = validated_data.pop("item_inputs")
        request = self.context.get("request")
        # Lines with no typed serial get one made here, and exactly those units
        # are flagged serial_is_generated in the same transaction that creates
        # them, so the flag cannot drift from the serial.
        generated = []
        for line_number, item in enumerate(item_inputs, start=1):
            auto_count = item.pop("auto_serial_count", 0)
            if auto_count:
                typed = list(item.get("serial_numbers") or [])
                made = generate_receiving_serials(
                    item["product"], line_number, len(typed) + 1, auto_count
                )
                item["serial_numbers"] = typed + made
                generated.extend(made)
        try:
            with transaction.atomic():
                record = create_receiving_record(
                    items=item_inputs,
                    created_by=request.user if request else None,
                    **validated_data,
                )
                if generated:
                    ProductUnit.objects.filter(serial_number__in=generated).update(
                        serial_is_generated=True
                    )
                return record
        except DjangoValidationError as exc:
            raise serializers.ValidationError(exc.messages) from exc


class ReceivingItemCorrectionSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    cost = serializers.DecimalField(max_digits=10, decimal_places=2, required=False)
    notes = serializers.CharField(required=False, allow_blank=True)


class ReceivingRecordCorrectionSerializer(serializers.ModelSerializer):
    items = ReceivingItemCorrectionSerializer(many=True, required=False)

    class Meta:
        model = ReceivingRecord
        fields = (
            "supplier",
            "po_number",
            "supplier_invoice_number",
            "received_date",
            "notes",
            "items",
        )
        extra_kwargs = {
            "supplier": {"required": False, "allow_null": True},
            "po_number": {"required": False, "allow_blank": True},
            "supplier_invoice_number": {"required": False, "allow_blank": True},
            "received_date": {"required": False},
            "notes": {"required": False, "allow_blank": True},
        }

    def update(self, instance, validated_data):
        item_updates = validated_data.pop("items", [])
        try:
            return update_receiving_record_header(
                instance,
                supplier=validated_data.get("supplier")
                if "supplier" in validated_data
                else instance.supplier,
                po_number=validated_data.get("po_number")
                if "po_number" in validated_data
                else instance.po_number,
                supplier_invoice_number=validated_data.get("supplier_invoice_number")
                if "supplier_invoice_number" in validated_data
                else instance.supplier_invoice_number,
                received_date=validated_data.get("received_date")
                if "received_date" in validated_data
                else instance.received_date,
                notes=validated_data.get("notes")
                if "notes" in validated_data
                else instance.notes,
                items=item_updates,
                changed_by=getattr(self.context.get("request"), "user", None),
            )
        except DjangoValidationError as exc:
            raise serializers.ValidationError(exc.messages) from exc

    def to_representation(self, instance):
        return ReceivingRecordSerializer(instance, context=self.context).data


class ReceivingRecordCancelSerializer(serializers.Serializer):
    cancel_reason = serializers.CharField(required=True, allow_blank=False)

    def save(self, **kwargs):
        receiving = self.context["receiving"]
        request = self.context.get("request")
        try:
            return cancel_receiving_record(
                receiving,
                cancelled_by=request.user if request else None,
                cancel_reason=self.validated_data["cancel_reason"],
            )
        except DjangoValidationError as exc:
            raise serializers.ValidationError(exc.messages) from exc


def user_display_name(user):
    return (user.get_full_name().strip() or user.get_username()) if user else ""


class UpdaterSerializer(serializers.ModelSerializer):
    """The counts come from selectors.updaters_with_counts() and are null for a
    user who may not view upgrade records."""

    # No UniqueValidator: Updater.clean() checks duplicates ignoring case.
    number = serializers.CharField(max_length=50)
    created_by_name = serializers.CharField(
        source="created_by.get_username",
        read_only=True,
        default="",
    )
    overdue_count = serializers.SerializerMethodField()
    planned_count = serializers.SerializerMethodField()
    upgraded_count = serializers.SerializerMethodField()

    class Meta:
        model = Updater
        fields = (
            "id",
            "number",
            "release_date",
            "notes",
            "isactive",
            "created_by_name",
            "crdate",
            "overdue_count",
            "planned_count",
            "upgraded_count",
        )
        read_only_fields = ("created_by_name", "crdate")
        extra_kwargs = {
            "release_date": {"required": False, "allow_null": True},
            "notes": {"required": False, "allow_blank": True},
            "isactive": {"required": False},
        }

    def _count(self, obj, name):
        request = self.context.get("request")
        if not request or not request.user.has_perm(stock_constants.VIEW_CLIENT_UPGRADE_RECORD):
            return None
        return getattr(obj, name, 0)

    def get_overdue_count(self, obj):
        return self._count(obj, "overdue_count")

    def get_planned_count(self, obj):
        return self._count(obj, "planned_count")

    def get_upgraded_count(self, obj):
        return self._count(obj, "upgraded_count")

    def create(self, validated_data):
        request = self.context.get("request")
        # A new updater is always active.
        validated_data.pop("isactive", None)
        try:
            return create_updater(
                created_by=request.user if request else None,
                **validated_data,
            )
        except DjangoValidationError as exc:
            raise serializers.ValidationError(exc.messages) from exc

    def update(self, instance, validated_data):
        try:
            return update_updater(
                instance,
                changed_by=getattr(self.context.get("request"), "user", None),
                **validated_data,
            )
        except DjangoValidationError as exc:
            raise serializers.ValidationError(exc.messages) from exc


class ClientUpgradeRecordSerializer(serializers.ModelSerializer):
    client = serializers.PrimaryKeyRelatedField(
        queryset=Client.objects.filter(isactive=True),
        required=False,
        allow_null=True,
    )
    updater = serializers.PrimaryKeyRelatedField(
        queryset=Updater.objects.all(),
        required=False,
        allow_null=True,
    )
    updater_number = serializers.CharField(
        source="updater.number",
        read_only=True,
        default="",
    )
    assigned_to = serializers.PrimaryKeyRelatedField(
        queryset=get_user_model().objects.all(),
        required=False,
        allow_null=True,
    )
    assigned_to_name = serializers.SerializerMethodField()
    assigned_to_me = serializers.SerializerMethodField()
    due_group = serializers.SerializerMethodField()
    client_name_input = serializers.CharField(
        required=False,
        write_only=True,
        allow_blank=True,
    )
    created_by_name = serializers.CharField(
        source="created_by.get_username",
        read_only=True,
        default="",
    )
    cancelled_by_name = serializers.CharField(
        source="cancelled_by.get_username",
        read_only=True,
        default="",
    )
    status = serializers.ChoiceField(
        choices=(
            (ClientUpgradeRecord.STATUS_NEEDS_UPGRADE, "Needs Upgrade"),
            (ClientUpgradeRecord.STATUS_UPGRADED, "Upgraded"),
        ),
        required=False,
    )
    status_label = serializers.CharField(source="get_status_display", read_only=True)

    class Meta:
        model = ClientUpgradeRecord
        fields = (
            "id",
            "upgrade_number",
            "client",
            "client_name",
            "client_name_input",
            "upgrade_date",
            "upgrade_time",
            "updater",
            "updater_number",
            "assigned_to",
            "assigned_to_name",
            "assigned_to_me",
            "due_group",
            "notes",
            "status",
            "status_label",
            "cancel_reason",
            "cancelled_at",
            "cancelled_by",
            "cancelled_by_name",
            "created_by",
            "created_by_name",
            "crdate",
            "isactive",
        )
        read_only_fields = (
            "upgrade_number",
            "client_name",
            "status_label",
            "cancel_reason",
            "cancelled_at",
            "cancelled_by",
            "cancelled_by_name",
            "created_by",
            "created_by_name",
            "crdate",
        )
        extra_kwargs = {
            "notes": {"required": False, "allow_blank": True},
            "upgrade_date": {"required": False, "allow_null": True},
            "upgrade_time": {"required": False, "allow_null": True},
        }

    def get_assigned_to_name(self, obj):
        return user_display_name(obj.assigned_to)

    def get_assigned_to_me(self, obj):
        user = getattr(self.context.get("request"), "user", None)
        return bool(user and obj.assigned_to_id == user.pk)

    def get_due_group(self, obj):
        return upgrade_due_group(obj.status, obj.upgrade_date)

    def create(self, validated_data):
        request = self.context.get("request")
        try:
            return create_client_upgrade_record(
                created_by=request.user if request else None,
                **validated_data,
            )
        except DjangoValidationError as exc:
            raise serializers.ValidationError(exc.messages) from exc


class ClientUpgradeRecordCorrectionSerializer(serializers.ModelSerializer):
    client = serializers.PrimaryKeyRelatedField(
        queryset=Client.objects.filter(isactive=True),
        required=False,
        allow_null=True,
    )
    client_name_input = serializers.CharField(required=False, allow_blank=True)
    status = serializers.ChoiceField(
        choices=(
            (ClientUpgradeRecord.STATUS_NEEDS_UPGRADE, "Needs Upgrade"),
            (ClientUpgradeRecord.STATUS_UPGRADED, "Upgraded"),
        ),
        required=False,
    )
    updater = serializers.PrimaryKeyRelatedField(
        queryset=Updater.objects.all(),
        required=False,
        allow_null=True,
    )
    assigned_to = serializers.PrimaryKeyRelatedField(
        queryset=get_user_model().objects.all(),
        required=False,
        allow_null=True,
    )

    class Meta:
        model = ClientUpgradeRecord
        fields = (
            "client",
            "client_name_input",
            "status",
            "upgrade_date",
            "upgrade_time",
            "updater",
            "assigned_to",
            "notes",
        )
        extra_kwargs = {
            "upgrade_date": {"required": False, "allow_null": True},
            "upgrade_time": {"required": False, "allow_null": True},
            "notes": {"required": False, "allow_blank": True},
        }

    def update(self, instance, validated_data):
        # An explicit null clears the planned date (e.g. back to "needs upgrade").
        if "upgrade_date" in validated_data and validated_data["upgrade_date"] is None:
            validated_data.pop("upgrade_date")
            validated_data["clear_upgrade_date"] = True
        try:
            return update_client_upgrade_record(
                instance,
                changed_by=getattr(self.context.get("request"), "user", None),
                **validated_data,
            )
        except DjangoValidationError as exc:
            raise serializers.ValidationError(exc.messages) from exc

    def to_representation(self, instance):
        return ClientUpgradeRecordSerializer(instance, context=self.context).data


class RolloutEntrySerializer(serializers.Serializer):
    client = serializers.PrimaryKeyRelatedField(queryset=Client.objects.all())
    upgrade_date = serializers.DateField(required=False, allow_null=True, default=None)


class UpgradeRolloutSerializer(serializers.Serializer):
    entries = RolloutEntrySerializer(many=True, allow_empty=False)

    def save(self, **kwargs):
        request = self.context.get("request")
        try:
            return plan_client_upgrade_rollout(
                self.context["updater"],
                self.validated_data["entries"],
                created_by=request.user if request else None,
            )
        except DjangoValidationError as exc:
            raise serializers.ValidationError(exc.messages) from exc


class ClientUpgradeRecordCancelSerializer(serializers.Serializer):
    cancel_reason = serializers.CharField(required=True, allow_blank=False)

    def save(self, **kwargs):
        upgrade = self.context["upgrade"]
        request = self.context.get("request")
        try:
            return cancel_client_upgrade_record(
                upgrade,
                cancelled_by=request.user if request else None,
                cancel_reason=self.validated_data["cancel_reason"],
            )
        except DjangoValidationError as exc:
            raise serializers.ValidationError(exc.messages) from exc


class ClientRequestLineInputSerializer(serializers.Serializer):
    product = serializers.PrimaryKeyRelatedField(queryset=Product.objects.all())
    quantity = serializers.IntegerField(min_value=1)


class ClientRequestLineSupplierSerializer(serializers.Serializer):
    """The supplier of one request line, picked or typed (created on save)."""

    line = serializers.PrimaryKeyRelatedField(queryset=ClientRequestLine.objects.all())
    supplier = serializers.PrimaryKeyRelatedField(
        queryset=Supplier.objects.filter(isactive=True), required=False, allow_null=True
    )
    supplier_name_input = serializers.CharField(required=False, allow_blank=True)


def _source_emails(records):
    """{request id: {"sender", "subject"}} of the newest quotation email each
    request was created from, in one query. Imported lazily: the quotes app
    depends on stock, not the other way round."""
    from apps.quotes.models import IncomingQuotation

    found = {}
    rows = (
        IncomingQuotation.objects.filter(client_request__in=[record.pk for record in records])
        .order_by("-created_at", "-pk")
        .values_list("client_request_id", "sender", "subject")
    )
    for request_id, sender, subject in rows:
        found.setdefault(request_id, {"sender": sender, "subject": subject})
    return found


class ClientRequestListSerializer(serializers.ListSerializer):
    """Loads the stock side of every listed request at once."""

    def to_representation(self, data):
        records = list(data)
        self.child.stock = client_request_stock(records)
        self.child.source_emails = _source_emails(records)
        return super().to_representation(records)


class ClientRequestSerializer(serializers.ModelSerializer):
    """A request with each line's availability and progress and the records
    linked to it. A linked record list is null without that record's view
    permission."""

    client = serializers.PrimaryKeyRelatedField(
        queryset=Client.objects.filter(isactive=True),
        required=False,
        allow_null=True,
    )
    client_name = serializers.CharField(source="client.name", read_only=True)
    # For the Orders board's message drafts (email / WhatsApp to the client).
    client_phone = serializers.CharField(source="client.phone", read_only=True, default="")
    client_email = serializers.CharField(source="client.email", read_only=True, default="")
    client_name_input = serializers.CharField(required=False, write_only=True, allow_blank=True)
    line_inputs = ClientRequestLineInputSerializer(
        many=True, write_only=True, required=True, allow_empty=False
    )
    handled_by = serializers.PrimaryKeyRelatedField(
        queryset=get_user_model().objects.all(),
        required=False,
        allow_null=True,
    )
    status_label = serializers.CharField(source="get_status_display", read_only=True)
    supplier_name = serializers.CharField(source="supplier.name", read_only=True, default="")
    suppliers = serializers.SerializerMethodField()
    waiting_suppliers = serializers.SerializerMethodField()
    created_by_name = serializers.SerializerMethodField()
    cancelled_by_name = serializers.SerializerMethodField()
    attention = serializers.SerializerMethodField()
    board_column = serializers.SerializerMethodField()
    client_reservations = serializers.SerializerMethodField()
    days_in_stage = serializers.SerializerMethodField()
    lines = serializers.SerializerMethodField()
    total_quantity = serializers.SerializerMethodField()
    units = serializers.SerializerMethodField()
    reservations = serializers.SerializerMethodField()
    receivings = serializers.SerializerMethodField()
    deliveries = serializers.SerializerMethodField()
    source_email = serializers.SerializerMethodField()

    class Meta:
        model = ClientRequest
        list_serializer_class = ClientRequestListSerializer
        fields = (
            "id",
            "request_number",
            "request_date",
            "client",
            "client_name",
            "client_phone",
            "client_email",
            "client_name_input",
            "reference",
            "quotation_number",
            "handled_by",
            "status",
            "status_label",
            "po_sent_date",
            "po_approved_date",
            "po_number",
            "order_date",
            "supplier",
            "supplier_name",
            "suppliers",
            "waiting_suppliers",
            "expected_date",
            "received_date",
            "filled_from_stock",
            "accounting_sent_date",
            "invoice_number",
            "invoice_date",
            "delivered_date",
            "cancel_reason",
            "cancelled_at",
            "cancelled_by_name",
            "notes",
            "created_by_name",
            "crdate",
            "attention",
            "board_column",
            "days_in_stage",
            "total_quantity",
            "line_inputs",
            "lines",
            "units",
            "reservations",
            "receivings",
            "deliveries",
            "source_email",
            "client_reservations",
        )
        read_only_fields = (
            "request_number",
            "status",
            "po_sent_date",
            "po_approved_date",
            "po_number",
            "order_date",
            "supplier",
            "expected_date",
            "received_date",
            "filled_from_stock",
            "accounting_sent_date",
            "invoice_number",
            "invoice_date",
            "delivered_date",
            "cancel_reason",
            "cancelled_at",
            "crdate",
        )
        extra_kwargs = {
            "request_date": {"required": False},
            "reference": {"required": False, "allow_blank": True},
            "quotation_number": {"required": False, "allow_blank": True},
            "notes": {"required": False, "allow_blank": True},
        }

    def _stock(self, obj):
        stock = getattr(self, "stock", None)
        if stock is None or obj.pk not in stock["requests"]:
            stock = self.stock = client_request_stock([obj])
        return stock

    def get_source_email(self, obj):
        # Set by the list serializer for a whole page; one query otherwise.
        emails = getattr(self, "source_emails", None)
        if emails is None:
            emails = _source_emails([obj])
        return emails.get(obj.pk)

    def _can_view(self, permission):
        user = getattr(self.context.get("request"), "user", None)
        return bool(user and user.has_perm(permission))

    def get_created_by_name(self, obj):
        return user_display_name(obj.created_by)

    def get_cancelled_by_name(self, obj):
        return user_display_name(obj.cancelled_by)

    def get_attention(self, obj):
        return client_request_attention(obj)

    def get_board_column(self, obj):
        return client_request_board_column(obj.status)

    def get_days_in_stage(self, obj):
        return client_request_days_in_stage(obj)

    def get_units(self, obj):
        # Serials held for the client: the board's accounting list and delivery.
        if not self._can_view(stock_constants.VIEW_RESERVATION_RECORD):
            return None
        return self._stock(obj)["held_units"].get(obj.pk, [])

    def get_lines(self, obj):
        stock = self._stock(obj)
        rows = []
        for line in stock["lines"].get(obj.pk, []):
            progress = stock["progress"][line.pk]
            supplier = line.effective_supplier
            suggested = stock["suggested_suppliers"].get(line.product_id)
            rows.append(
                {
                    "id": line.pk,
                    "product": line.product_id,
                    "product_name": str(line.product),
                    "product_sku": line.product.sku,
                    "quantity": line.quantity,
                    "supplier": supplier.pk if supplier else None,
                    "supplier_name": supplier.name if supplier else "",
                    "suggested_supplier": suggested.pk if suggested else None,
                    "suggested_supplier_name": suggested.name if suggested else "",
                    "available_units": stock["available"].get(line.product_id, 0),
                    "filled_count": progress["filled"],
                    "reserved_count": progress["held"],
                    "delivered_count": progress["delivered"],
                    "received_count": progress["received"],
                    "outstanding": max(line.quantity - progress["filled"], 0),
                    "progress": client_request_progress_label(line.quantity, progress),
                }
            )
        return rows

    def get_suppliers(self, obj):
        """The distinct suppliers of the lines, in line order (empty before ordering)."""
        found = {}
        for line in self._stock(obj)["lines"].get(obj.pk, []):
            supplier = line.effective_supplier
            if supplier is not None:
                found.setdefault(supplier.pk, {"id": supplier.pk, "name": supplier.name})
        return list(found.values())

    def get_waiting_suppliers(self, obj):
        """Names of the suppliers that still have lines to deliver."""
        stock = self._stock(obj)
        names = []
        for line in stock["lines"].get(obj.pk, []):
            supplier = line.effective_supplier
            outstanding = line.quantity - stock["progress"][line.pk]["filled"]
            if supplier is not None and outstanding > 0 and supplier.name not in names:
                names.append(supplier.name)
        return names

    def get_total_quantity(self, obj):
        return sum(line.quantity for line in self._stock(obj)["lines"].get(obj.pk, []))

    def _linked(self, obj, kind, permission, number_field, date_field):
        if not self._can_view(permission):
            return None
        return [
            {
                "id": record.pk,
                number_field: getattr(record, number_field),
                "date": getattr(record, date_field),
                "status": record.status,
                "status_label": record.get_status_display(),
                "units": len(unit_ids),
            }
            for record, unit_ids in self._stock(obj)[kind].get(obj.pk, {}).values()
        ]

    def get_reservations(self, obj):
        return self._linked(
            obj,
            "reservations",
            stock_constants.VIEW_RESERVATION_RECORD,
            "reservation_number",
            "reserved_at",
        )

    def get_client_reservations(self, obj):
        """Reservations made by hand for this client that the request could take
        over; only on a single record, so lists do not query per row."""
        if self.parent is not None:
            return None
        user = getattr(self.context.get("request"), "user", None)
        if not (user and user.has_perm(stock_constants.VIEW_RESERVATION_RECORD)):
            return None
        return [
            {
                "id": reservation.pk,
                "number": reservation.reservation_number,
                "usable": usable,
                "units": [
                    {
                        "product": str(item.product),
                        "serial": "" if item.product_unit.serial_is_generated else item.product_unit.serial_number,
                    }
                    for item in reservation.items.filter(isactive=True).select_related("product", "product_unit")
                ],
            }
            for reservation, usable in client_request_client_reservations(obj)
        ]

    def get_receivings(self, obj):
        return self._linked(
            obj,
            "receivings",
            stock_constants.VIEW_RECEIVING_RECORD,
            "receiving_number",
            "received_date",
        )

    def get_deliveries(self, obj):
        return self._linked(
            obj,
            "deliveries",
            stock_constants.VIEW_DELIVERY_RECORD,
            "delivery_number",
            "delivery_date",
        )

    def create(self, validated_data):
        lines = validated_data.pop("line_inputs")
        request = self.context.get("request")
        try:
            return create_client_request(
                lines=lines,
                created_by=request.user if request else None,
                **validated_data,
            )
        except DjangoValidationError as exc:
            raise serializers.ValidationError(exc.messages) from exc


class ClientRequestCorrectionSerializer(serializers.Serializer):
    """Header, line and reached-stage edits; absent fields are unchanged."""

    client = serializers.PrimaryKeyRelatedField(
        queryset=Client.objects.filter(isactive=True), required=False
    )
    client_name_input = serializers.CharField(required=False, allow_blank=True)
    request_date = serializers.DateField(required=False)
    reference = serializers.CharField(required=False, allow_blank=True, max_length=200)
    quotation_number = serializers.CharField(required=False, allow_blank=True, max_length=100)
    handled_by = serializers.PrimaryKeyRelatedField(
        queryset=get_user_model().objects.all(), required=False, allow_null=True
    )
    notes = serializers.CharField(required=False, allow_blank=True)
    line_inputs = ClientRequestLineInputSerializer(many=True, required=False, allow_empty=False)
    po_sent_date = serializers.DateField(required=False)
    po_approved_date = serializers.DateField(required=False)
    po_number = serializers.CharField(required=False, allow_blank=True, max_length=100)
    order_date = serializers.DateField(required=False)
    supplier = serializers.PrimaryKeyRelatedField(
        queryset=Supplier.objects.all(), required=False
    )
    supplier_name_input = serializers.CharField(required=False, allow_blank=True)
    line_suppliers = ClientRequestLineSupplierSerializer(many=True, required=False)
    expected_date = serializers.DateField(required=False)
    accounting_sent_date = serializers.DateField(required=False)
    invoice_number = serializers.CharField(required=False, allow_blank=True, max_length=100)
    invoice_date = serializers.DateField(required=False)

    def update(self, instance, validated_data):
        lines = validated_data.pop("line_inputs", None)
        try:
            return update_client_request(
                instance,
                lines=lines,
                changed_by=getattr(self.context.get("request"), "user", None),
                **validated_data,
            )
        except DjangoValidationError as exc:
            raise serializers.ValidationError(exc.messages) from exc

    def to_representation(self, instance):
        return ClientRequestSerializer(instance, context=self.context).data


class _ClientRequestActionSerializer(serializers.Serializer):
    """One stage action on the request in context["client_request"]."""

    def _run(self, service, **kwargs):
        try:
            return service(self.context["client_request"], **kwargs)
        except DjangoValidationError as exc:
            raise serializers.ValidationError(exc.messages) from exc

    def _user(self):
        return self.context["request"].user


class ClientRequestAdvanceSerializer(_ClientRequestActionSerializer):
    to_stage = serializers.CharField()
    po_sent_date = serializers.DateField(required=False, allow_null=True)
    po_approved_date = serializers.DateField(required=False, allow_null=True)
    po_number = serializers.CharField(required=False, allow_blank=True, max_length=100)
    order_date = serializers.DateField(required=False, allow_null=True)
    supplier = serializers.PrimaryKeyRelatedField(
        queryset=Supplier.objects.filter(isactive=True), required=False, allow_null=True
    )
    supplier_name_input = serializers.CharField(required=False, allow_blank=True)
    # Typed in Ask for PO: kept on the product as its latest sale price,
    # never on the request.
    line_prices = serializers.ListField(child=serializers.DictField(), required=False)
    line_suppliers = ClientRequestLineSupplierSerializer(many=True, required=False)
    expected_date = serializers.DateField(required=False, allow_null=True)
    accounting_sent_date = serializers.DateField(required=False, allow_null=True)
    invoice_number = serializers.CharField(required=False, allow_blank=True, max_length=100)
    invoice_date = serializers.DateField(required=False, allow_null=True)

    def save(self, **kwargs):
        return self._run(advance_client_request, changed_by=self._user(), **self.validated_data)


class ClientRequestStepBackSerializer(_ClientRequestActionSerializer):
    reason = serializers.CharField(required=True, allow_blank=False)

    def save(self, **kwargs):
        return self._run(
            step_back_client_request,
            reason=self.validated_data["reason"],
            changed_by=self._user(),
        )


class ClientRequestCancelSerializer(_ClientRequestActionSerializer):
    cancel_reason = serializers.CharField(required=True, allow_blank=False)

    def save(self, **kwargs):
        return self._run(
            cancel_client_request,
            cancel_reason=self.validated_data["cancel_reason"],
            cancelled_by=self._user(),
        )


class ClientRequestReserveLineSerializer(serializers.Serializer):
    line = serializers.PrimaryKeyRelatedField(queryset=ClientRequestLine.objects.all())
    unit_ids = serializers.ListField(child=serializers.IntegerField(), allow_empty=False)


class ClientRequestUseReservationSerializer(_ClientRequestActionSerializer):
    reservation = serializers.PrimaryKeyRelatedField(queryset=ReservationRecord.objects.all())

    def save(self, **kwargs):
        self._run(use_client_reservation, reservation=self.validated_data["reservation"], used_by=self._user())
        return self.context["client_request"]


class ClientRequestReserveSerializer(_ClientRequestActionSerializer):
    lines = ClientRequestReserveLineSerializer(many=True, allow_empty=False)

    def save(self, **kwargs):
        self._run(
            reserve_client_request_stock,
            selections=self.validated_data["lines"],
            reserved_by=self._user(),
        )
        return self.context["client_request"]


class RecordChangeSerializer(serializers.ModelSerializer):
    changed_by_name = serializers.SerializerMethodField()

    class Meta:
        model = RecordChange
        fields = (
            "id",
            "record_type",
            "record_id",
            "record_number",
            "field_label",
            "old_value",
            "new_value",
            "changed_by_name",
            "changed_at",
        )
        read_only_fields = fields

    def get_changed_by_name(self, obj):
        return obj.changed_by.get_username() if obj.changed_by_id else ""


class RecordSignatureSerializer(serializers.ModelSerializer):
    """Signature metadata only. The image is served by its own endpoint."""

    captured_by = serializers.SerializerMethodField()
    image_url = serializers.SerializerMethodField()

    class Meta:
        model = RecordSignature
        fields = (
            "id",
            "record_type",
            "record_id",
            "record_number",
            "signer_name",
            "role_label",
            "signed_at",
            "captured_by",
            "image_url",
        )
        read_only_fields = fields

    def get_captured_by(self, obj):
        return obj.captured_by.get_username() if obj.captured_by_id else ""

    def get_image_url(self, obj):
        return f"/api/stock/signatures/{obj.pk}/image/"
