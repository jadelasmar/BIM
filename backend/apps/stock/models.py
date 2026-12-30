from django.core.exceptions import ValidationError
from django.db import models
from django.conf import settings
from django.db.models.functions import Lower
from django.utils import timezone


# Category groups products into a clear product family.
# Create this before Product.
# Example: Barcode Printer.
class Category(models.Model):
    name = models.CharField(max_length=100)

    class Meta:
        verbose_name_plural = "Categories"

    def __str__(self):
        return self.name


# Brand stores the manufacturer or brand name for product models.
# Create this before ProductModel.
# Example: Zebra, Canon, HP.
class Brand(models.Model):
    brandname = models.CharField(max_length=100, unique=True)

    def __str__(self):
        return self.brandname


# ProductModel stores the model name under a specific Brand.
# Create this after Brand.
# Example: Brand = Zebra, ProductModel = GK888T.
class ProductModel(models.Model):
    brand = models.ForeignKey(Brand, on_delete=models.PROTECT, related_name="models")
    modelname = models.CharField(max_length=100)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["brand", "modelname"],
                name="unique_model_per_brand",
            )
        ]

    def __str__(self):
        return f"{self.brand} - {self.modelname}"


# ProductGroup ties together interchangeable products (e.g. two cash drawer
# models) so their stock is counted and alerted on as one. It changes only how
# stock is counted and shown: units, receiving and every workflow stay on the
# real Product. Once a product is in an active group, the group's
# low_stock_alert replaces the members' own Low Stock Alert.
class ProductGroup(models.Model):
    name = models.CharField(max_length=150, unique=True)
    low_stock_alert = models.PositiveIntegerField(default=0)
    crdate = models.DateTimeField(default=timezone.now)
    isactive = models.BooleanField(default=True)

    class Meta:
        ordering = ("name",)

    def __str__(self):
        return self.name

    @property
    def available_units(self):
        return ProductUnit.objects.filter(
            product__group=self,
            product__isactive=True,
            isactive=True,
            status=ProductUnit.STATUS_AVAILABLE,
        ).count()

    @property
    def is_out_of_stock(self):
        return self.available_units == 0

    @property
    def is_low_stock(self):
        return is_low_stock_level(self.available_units, self.low_stock_alert)


def is_low_stock_level(available, threshold):
    """Low = an alert level is set, there is stock, and it is at or below it.
    Zero available is "out of stock", never "low"."""
    return threshold > 0 and 0 < available <= threshold


# Product is the reusable product definition.
# Create this after Category, Brand, and ProductModel exist.
# It is not one physical stock item; physical stock is stored in ProductUnit.
class Product(models.Model):
    descript = models.CharField(max_length=200)

    category = models.ForeignKey(Category, on_delete=models.PROTECT)
    model = models.ForeignKey(ProductModel, on_delete=models.PROTECT)
    # At most one group. Only an active group counts (see effective_group).
    group = models.ForeignKey(
        ProductGroup,
        on_delete=models.PROTECT,
        blank=True,
        null=True,
        related_name="products",
    )

    sku = models.CharField(max_length=100, unique=True, blank=True, editable=False)
    barcode = models.CharField(max_length=100, blank=True, null=True)

    image = models.ImageField(upload_to="products_images/", blank=True, null=True)
    reorder_stock_level = models.PositiveIntegerField(default=0)
    # The newest amounts entered anywhere, so the product answers "what did it
    # cost, what did we sell it for" by itself. Can be corrected by hand.
    last_cost = models.DecimalField(max_digits=10, decimal_places=2, blank=True, null=True)
    last_sale_price = models.DecimalField(max_digits=10, decimal_places=2, blank=True, null=True)

    crdate = models.DateTimeField(auto_now_add=True)
    isactive = models.BooleanField(default=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["category", "model"],
                name="unique_product_category_model",
            )
        ]

    def save(self, *args, **kwargs):
        # SKU is generated from Category, Brand, and Model.
        # Example: Laser + Canon + L100 becomes LAS-CAN-L100.
        category_code = self.category.name[:3].upper() if self.category else "PRD"
        brand_code = self.model.brand.brandname[:3].upper() if self.model else "GEN"
        model_code = (
            self.model.modelname.replace(" ", "").upper() if self.model else "XXX"
        )

        self.sku = f"{category_code}-{brand_code}-{model_code}"

        super().save(*args, **kwargs)

    def __str__(self):
        return self.descript

    def active_unit_count(self, status=None):
        units = self.units.filter(isactive=True)
        if status:
            units = units.filter(status=status)
        if status == ProductUnit.STATUS_SOLD:
            # A client's own item handed back after repair was never sold by us.
            units = units.filter(owner_client__isnull=True)

        return units.count()

    @property
    def total_units(self):
        return self.units.filter(
            isactive=True,
            status__in=ProductUnit.IN_STOCK_STATUSES,
        ).count()

    @property
    def available_units(self):
        return self.active_unit_count(ProductUnit.STATUS_AVAILABLE)

    @property
    def reserved_units(self):
        return self.active_unit_count(ProductUnit.STATUS_RESERVED)

    @property
    def issued_units(self):
        return self.active_unit_count(ProductUnit.STATUS_ISSUED)

    @property
    def sold_units(self):
        return self.active_unit_count(ProductUnit.STATUS_SOLD)

    @property
    def repair_units(self):
        return self.active_unit_count(ProductUnit.STATUS_REPAIR)

    @property
    def removed_units(self):
        return self.active_unit_count(ProductUnit.STATUS_REMOVED)

    @property
    def effective_group(self):
        """The group whose merged stock this product is judged by, or None."""
        if self.group_id and self.group.isactive:
            return self.group
        return None

    # Low and out of stock are judged on the whole group when there is one:
    # the group's merged available count against the group's own alert level
    # (members' own levels are ignored), so a member is never "out of stock"
    # while its group has stock.
    @property
    def is_out_of_stock(self):
        group = self.effective_group
        if group is not None:
            return group.is_out_of_stock
        return self.available_units == 0

    @property
    def is_low_stock(self):
        group = self.effective_group
        if group is not None:
            return group.is_low_stock
        return is_low_stock_level(self.available_units, self.reorder_stock_level)

    @property
    def stock_alert_tone(self):
        if self.is_low_stock:
            return "warning"
        return "normal"


# Supplier stores the company or person that stock units are bought from.
class Supplier(models.Model):
    name = models.CharField(max_length=150, unique=True)
    contact_person = models.CharField(max_length=150, blank=True)
    phone = models.CharField(max_length=60, blank=True)
    email = models.EmailField(blank=True)
    notes = models.TextField(blank=True)
    crdate = models.DateTimeField(default=timezone.now)
    isactive = models.BooleanField(default=True)

    class Meta:
        ordering = ("name",)

    def __str__(self):
        return self.name


class Client(models.Model):
    name = models.CharField(max_length=150, unique=True)
    # "Client ID": the company's code outside this system. Optional, unique when set.
    client_code = models.CharField("Client ID", max_length=30, blank=True, default="")
    # The company or chain this client belongs to: outlets of one company share it.
    group = models.CharField("Group", max_length=150, blank=True, default="")
    contact_person = models.CharField(max_length=150, blank=True)
    phone = models.CharField(max_length=60, blank=True)
    email = models.EmailField(blank=True)
    notes = models.TextField(blank=True)
    crdate = models.DateTimeField(default=timezone.now)
    isactive = models.BooleanField(default=True)
    # Markers, independent of isactive. A closed company is no longer a client
    # but stays pickable (it can still return or repair units).
    is_silverlight = models.BooleanField("Silverlight", default=False)
    is_closed = models.BooleanField("Closed", default=False)
    is_blacklisted = models.BooleanField("Blacklisted", default=False)
    # Bookkeeping for the Tasklogger sync (not editable by users): the company's
    # own id there, and the business name last seen, to tell when it changed.
    tasklogger_id = models.PositiveIntegerField(blank=True, null=True, unique=True, editable=False)
    tasklogger_name = models.CharField(max_length=200, blank=True, default="", editable=False)

    class Meta:
        ordering = ("name",)
        permissions = [
            ("merge_client", "Can merge duplicate clients"),
            ("sync_clients", "Can update clients from Tasklogger"),
        ]
        constraints = [
            models.UniqueConstraint(
                Lower("client_code"),
                condition=~models.Q(client_code=""),
                name="unique_client_code_when_set",
            )
        ]

    def __str__(self):
        return self.name


class ClientDuplicateDismissal(models.Model):
    """A pair of clients the owner said are NOT the same company, so the
    duplicate finder stops listing it. Stored as an ordered pair
    (client_a_id < client_b_id). Configuration, not a record: no history,
    search or dashboard entry."""

    client_a = models.ForeignKey(Client, on_delete=models.CASCADE, related_name="+")
    client_b = models.ForeignKey(Client, on_delete=models.CASCADE, related_name="+")
    dismissed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, blank=True, null=True, related_name="+"
    )
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["client_a", "client_b"], name="unique_client_duplicate_dismissal"),
            models.CheckConstraint(
                condition=models.Q(client_a__lt=models.F("client_b")), name="client_duplicate_dismissal_ordered"
            ),
        ]

    def __str__(self):
        return f"{self.client_a_id} / {self.client_b_id}"


# InternalParty is an employee or department inside the company. It is the
# "internal" counterpart to Client/Supplier for reservations, temporary
# assignments, and repair sources. Employees are listed on the Employees page
# (/employees/) and can still be created inline from the party pickers.
class InternalParty(models.Model):
    KIND_EMPLOYEE = "employee"
    KIND_DEPARTMENT = "department"

    KIND_CHOICES = [
        (KIND_EMPLOYEE, "Employee"),
        (KIND_DEPARTMENT, "Department"),
    ]

    kind = models.CharField(max_length=20, choices=KIND_CHOICES)
    name = models.CharField(max_length=150)
    # Employees only: the team (from Tasklogger or typed in) and Tasklogger's own
    # user id, which the import uses to recognise the same person next time.
    department = models.CharField(max_length=100, blank=True, default="")
    tasklogger_id = models.PositiveIntegerField(blank=True, null=True, unique=True, editable=False)
    crdate = models.DateTimeField(default=timezone.now)
    isactive = models.BooleanField(default=True)

    class Meta:
        ordering = ("kind", "name")
        verbose_name_plural = "Internal parties"
        constraints = [
            models.UniqueConstraint(
                fields=["kind", "name"],
                name="unique_internal_party_kind_name",
            )
        ]

    def __str__(self):
        return f"{self.name} ({self.get_kind_display()})"


# ProductUnit is one real physical stock item.
# It tracks serial number, purchase info, selling info, and stock status.
def remember_latest_amount(row, field, product_field, save_kwargs, save):
    """Save a unit or delivery line and copy its amount to the product when the
    amount is new or was just changed. Zero means "not entered"."""
    amount = getattr(row, field)
    changed = row._state.adding
    update_fields = save_kwargs.get("update_fields")
    if not changed and (update_fields is None or field in update_fields):
        stored = type(row).objects.filter(pk=row.pk).values_list(field, flat=True).first()
        changed = stored is None or float(stored) != float(amount or 0)
    save()
    if changed and amount and float(amount) > 0:
        Product.objects.filter(pk=row.product_id).update(**{product_field: amount})


class ProductUnit(models.Model):
    STATUS_AVAILABLE = "available"
    STATUS_RESERVED = "reserved"
    STATUS_ISSUED = "issued"
    STATUS_SOLD = "sold"
    STATUS_REPAIR = "repair"
    STATUS_INACTIVE = "inactive"
    STATUS_REMOVED = "removed"

    STATUS_CHOICES = [
        (STATUS_AVAILABLE, "Available"),
        (STATUS_RESERVED, "Reserved"),
        (STATUS_ISSUED, "Issued"),
        (STATUS_SOLD, "Sold"),
        (STATUS_REPAIR, "Repair"),
        (STATUS_INACTIVE, "Inactive"),
        (STATUS_REMOVED, "Removed"),
    ]

    # "Total Stock" for a product is everything still in inventory: available,
    # reserved, issued, or in repair. Sold (and decommissioned/inactive-status)
    # units have permanently left inventory and must never count toward it.
    IN_STOCK_STATUSES = (STATUS_AVAILABLE, STATUS_RESERVED, STATUS_ISSUED, STATUS_REPAIR)

    product = models.ForeignKey(Product, on_delete=models.PROTECT, related_name="units")

    serial_number = models.CharField(max_length=150, unique=True)
    # True when nobody typed or scanned a serial and the system made one up
    # (see apps/stock/serials.py). Such "generic" units are picked by quantity
    # in the workflow pickers and grouped on record pages. Set only where the
    # serial is generated; never client-writable.
    serial_is_generated = models.BooleanField(default=False)

    status = models.CharField(
        max_length=20,
        choices=STATUS_CHOICES,
        default=STATUS_AVAILABLE,
    )

    supplier = models.ForeignKey(
        Supplier, on_delete=models.SET_NULL, blank=True, null=True
    )
    # Set when the unit belongs to a client: they handed it to us for repair and we
    # never bought or sold it. It counts as stock (in Repair) while we hold it and
    # leaves stock when it is returned to the client; it is never counted as one we
    # sold, and it cannot be removed from inventory.
    owner_client = models.ForeignKey(
        Client,
        on_delete=models.SET_NULL,
        blank=True,
        null=True,
        related_name="owned_units",
    )

    cost = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    selling_price = models.DecimalField(max_digits=10, decimal_places=2, default=0)

    purchase_date = models.DateField(blank=True, null=True)
    sold_date = models.DateField(blank=True, null=True)
    notes = models.TextField(blank=True)

    crdate = models.DateTimeField(auto_now_add=True)
    isactive = models.BooleanField(default=True)

    def sync_status_dates(self):
        if self.status == self.STATUS_SOLD and not self.sold_date:
            self.sold_date = timezone.localdate()
        elif self.status in (
            self.STATUS_AVAILABLE,
            self.STATUS_RESERVED,
            self.STATUS_ISSUED,
            self.STATUS_REPAIR,
            self.STATUS_INACTIVE,
        ):
            self.sold_date = None

    def save(self, *args, **kwargs):
        self.sync_status_dates()
        remember_latest_amount(self, "cost", "last_cost", kwargs, lambda: super(ProductUnit, self).save(*args, **kwargs))

    @property
    def status_label(self):
        """The status as shown in the app: a unit held by an assignment with no
        expected return date reads "Assigned" instead of "Issued". Lists
        prefetch issue_items__issue so this adds no query per unit."""
        if self.status == self.STATUS_ISSUED:
            for item in self.issue_items.all():
                if item.isactive:
                    if item.issue.expected_return_date is None:
                        return "Assigned"
                    break
        return self.get_status_display()

    def __str__(self):
        return f"{self.product} - {self.serial_number}"


class ReceivingRecord(models.Model):
    STATUS_RECORDED = "recorded"
    STATUS_CANCELLED = "cancelled"

    STATUS_CHOICES = [
        (STATUS_RECORDED, "Recorded"),
        (STATUS_CANCELLED, "Cancelled"),
    ]

    receiving_number = models.CharField(
        max_length=32,
        unique=True,
        blank=True,
        editable=False,
    )
    supplier = models.ForeignKey(
        Supplier,
        on_delete=models.SET_NULL,
        blank=True,
        null=True,
    )
    po_number = models.CharField(max_length=100, blank=True)
    supplier_invoice_number = models.CharField(max_length=100, blank=True)
    received_date = models.DateField(default=timezone.localdate)
    notes = models.TextField(blank=True)
    status = models.CharField(
        max_length=20,
        choices=STATUS_CHOICES,
        default=STATUS_RECORDED,
    )
    cancel_reason = models.TextField(blank=True)
    cancelled_at = models.DateTimeField(blank=True, null=True)
    cancelled_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        blank=True,
        null=True,
        related_name="cancelled_stock_receiving_records",
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        blank=True,
        null=True,
        related_name="stock_receiving_records",
    )
    # Client-generated, one-per-form-load token (see the frontend's
    # StockEntryPage). Lets create_receiving_record() detect a retried/
    # double-submitted request and return the original record instead of
    # creating a duplicate -- see services.create_receiving_record().
    idempotency_key = models.CharField(max_length=64, blank=True, db_index=True)
    crdate = models.DateTimeField(auto_now_add=True)
    isactive = models.BooleanField(default=True)

    class Meta:
        ordering = ("-received_date", "-receiving_number")
        constraints = [
            models.UniqueConstraint(
                fields=("idempotency_key",),
                condition=models.Q(idempotency_key__gt=""),
                name="unique_receivingrecord_idempotency_key",
            ),
        ]

    def save(self, *args, **kwargs):
        if not self.receiving_number:
            year = (self.received_date or timezone.localdate()).year
            prefix = f"RCV-{year}-"
            latest = (
                ReceivingRecord.objects.filter(receiving_number__startswith=prefix)
                .order_by("-receiving_number")
                .first()
            )
            next_number = 1
            if latest:
                try:
                    next_number = int(latest.receiving_number.rsplit("-", 1)[1]) + 1
                except (IndexError, ValueError):
                    next_number = latest.pk + 1
            self.receiving_number = f"{prefix}{next_number:04d}"
        super().save(*args, **kwargs)

    @property
    def total_quantity(self):
        return sum(item.quantity for item in self.items.filter(isactive=True))

    def __str__(self):
        return self.receiving_number or "Receiving"


class ReceivingItem(models.Model):
    receiving = models.ForeignKey(
        ReceivingRecord,
        on_delete=models.CASCADE,
        related_name="items",
    )
    product = models.ForeignKey(Product, on_delete=models.PROTECT)
    product_unit = models.OneToOneField(
        ProductUnit,
        on_delete=models.PROTECT,
        blank=True,
        null=True,
        related_name="receiving_item",
    )
    quantity = models.PositiveIntegerField(default=1)
    serial_number = models.CharField(max_length=150, blank=True)
    cost = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    # The client request line this received unit was bought for, if any.
    request_line = models.ForeignKey(
        "ClientRequestLine",
        on_delete=models.PROTECT,
        blank=True,
        null=True,
        related_name="receiving_items",
    )
    notes = models.TextField(blank=True)
    crdate = models.DateTimeField(auto_now_add=True)
    isactive = models.BooleanField(default=True)

    class Meta:
        ordering = ("product__descript", "serial_number", "pk")

    def save(self, *args, **kwargs):
        if self.product_unit_id:
            self.product = self.product_unit.product
            self.serial_number = self.product_unit.serial_number
            self.quantity = 1
        super().save(*args, **kwargs)

    def __str__(self):
        reference = self.serial_number or f"{self.quantity} units"
        return f"{self.receiving} - {self.product} - {reference}"


class DeliveryRecord(models.Model):
    STATUS_DRAFT = "draft"
    STATUS_COMPLETED = "completed"
    STATUS_CANCELLED = "cancelled"

    STATUS_CHOICES = [
        (STATUS_DRAFT, "Draft"),
        (STATUS_COMPLETED, "Completed"),
        (STATUS_CANCELLED, "Cancelled"),
    ]

    delivery_number = models.CharField(
        max_length=32,
        unique=True,
        blank=True,
        editable=False,
    )
    client = models.ForeignKey(
        Client,
        on_delete=models.SET_NULL,
        blank=True,
        null=True,
        related_name="deliveries",
    )
    customer_name = models.CharField(max_length=150)
    receiver_name = models.CharField(max_length=150, blank=True)
    invoice_number = models.CharField(max_length=100, blank=True)
    delivery_date = models.DateField(default=timezone.localdate)
    notes = models.TextField(blank=True)
    status = models.CharField(
        max_length=20,
        choices=STATUS_CHOICES,
        default=STATUS_COMPLETED,
    )
    # A warranty return sends a repaired unit back to its original client at no
    # charge. It is a zero-value delivery, not a sale, so it is flagged and kept
    # out of delivery counts/totals.
    is_warranty_return = models.BooleanField(default=False)
    from_repair = models.ForeignKey(
        "RepairRecord",
        on_delete=models.SET_NULL,
        blank=True,
        null=True,
        related_name="return_deliveries",
    )
    # Set when the delivery was created straight from a reservation: the
    # reserved units go reserved -> sold and the reservation closes as delivered.
    from_reservation = models.ForeignKey(
        "ReservationRecord",
        on_delete=models.SET_NULL,
        blank=True,
        null=True,
        related_name="deliveries",
    )
    cancel_reason = models.TextField(blank=True)
    cancelled_at = models.DateTimeField(blank=True, null=True)
    cancelled_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        blank=True,
        null=True,
        related_name="cancelled_stock_delivery_records",
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        blank=True,
        null=True,
        related_name="stock_delivery_records",
    )
    crdate = models.DateTimeField(auto_now_add=True)
    isactive = models.BooleanField(default=True)

    class Meta:
        ordering = ("-delivery_date", "-delivery_number")

    def save(self, *args, **kwargs):
        if not self.delivery_number:
            year = (self.delivery_date or timezone.localdate()).year
            prefix = f"DLV-{year}-"
            latest = (
                DeliveryRecord.objects.filter(delivery_number__startswith=prefix)
                .order_by("-delivery_number")
                .first()
            )
            next_number = 1
            if latest:
                try:
                    next_number = int(latest.delivery_number.rsplit("-", 1)[1]) + 1
                except (IndexError, ValueError):
                    next_number = latest.pk + 1
            self.delivery_number = f"{prefix}{next_number:04d}"
        super().save(*args, **kwargs)

    @property
    def total_units(self):
        return self.items.filter(isactive=True).count()

    def __str__(self):
        return self.delivery_number or "Delivery"


class DeliveryItem(models.Model):
    delivery = models.ForeignKey(
        DeliveryRecord,
        on_delete=models.CASCADE,
        related_name="items",
    )
    # A unit can have several delivery lines over its life (e.g. the original
    # sale, then a warranty return after repair). The newest line is the
    # unit's current one; see services._latest_delivery_item_for_unit().
    product_unit = models.ForeignKey(
        ProductUnit,
        on_delete=models.PROTECT,
        related_name="delivery_items",
    )
    product = models.ForeignKey(Product, on_delete=models.PROTECT)
    sale_price = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    notes = models.TextField(blank=True)
    crdate = models.DateTimeField(auto_now_add=True)
    isactive = models.BooleanField(default=True)

    class Meta:
        ordering = ("product__descript", "product_unit__serial_number")

    def save(self, *args, **kwargs):
        if self.product_unit_id and not self.product_id:
            self.product = self.product_unit.product
        remember_latest_amount(
            self, "sale_price", "last_sale_price", kwargs, lambda: super(DeliveryItem, self).save(*args, **kwargs)
        )

    def __str__(self):
        return f"{self.delivery} - {self.product_unit.serial_number}"


class ReservationRecord(models.Model):
    STATUS_ACTIVE = "active"
    STATUS_RELEASED = "released"
    STATUS_CANCELLED = "cancelled"
    STATUS_DELIVERED = "delivered"

    STATUS_CHOICES = [
        (STATUS_ACTIVE, "Active"),
        (STATUS_RELEASED, "Released"),
        (STATUS_CANCELLED, "Cancelled"),
        (STATUS_DELIVERED, "Delivered"),
    ]

    TYPE_CLIENT = "client"
    TYPE_SUPPLIER = "supplier"
    TYPE_INTERNAL = "internal"

    RESERVED_FOR_TYPE_CHOICES = [
        (TYPE_CLIENT, "Client"),
        (TYPE_SUPPLIER, "Supplier"),
        (TYPE_INTERNAL, "Internal"),
    ]

    reservation_number = models.CharField(
        max_length=32,
        unique=True,
        blank=True,
        editable=False,
    )
    # reserved_for is a name snapshot written by the service from whichever
    # party FK is set, the same way DeliveryRecord.customer_name mirrors
    # DeliveryRecord.client. Search and Recent Activity read it directly.
    reserved_for = models.CharField(max_length=150)
    reserved_for_type = models.CharField(
        max_length=20,
        choices=RESERVED_FOR_TYPE_CHOICES,
        default=TYPE_CLIENT,
    )
    reserved_for_client = models.ForeignKey(
        Client,
        on_delete=models.SET_NULL,
        blank=True,
        null=True,
        related_name="reservations",
    )
    reserved_for_supplier = models.ForeignKey(
        Supplier,
        on_delete=models.SET_NULL,
        blank=True,
        null=True,
        related_name="reservations",
    )
    reserved_for_internal = models.ForeignKey(
        InternalParty,
        on_delete=models.SET_NULL,
        blank=True,
        null=True,
        related_name="reservations",
    )
    reason = models.CharField(max_length=150, blank=True)
    notes = models.TextField(blank=True)
    status = models.CharField(
        max_length=20,
        choices=STATUS_CHOICES,
        default=STATUS_ACTIVE,
    )
    reserved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        blank=True,
        null=True,
        related_name="stock_reservation_records",
    )
    reserved_at = models.DateTimeField(default=timezone.now)
    release_reason = models.TextField(blank=True)
    released_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        blank=True,
        null=True,
        related_name="released_stock_reservation_records",
    )
    released_at = models.DateTimeField(blank=True, null=True)
    crdate = models.DateTimeField(auto_now_add=True)
    isactive = models.BooleanField(default=True)

    class Meta:
        ordering = ("-reserved_at", "-reservation_number")

    def save(self, *args, **kwargs):
        if not self.reservation_number:
            year = (self.reserved_at or timezone.now()).year
            prefix = f"RSV-{year}-"
            latest = (
                ReservationRecord.objects.filter(reservation_number__startswith=prefix)
                .order_by("-reservation_number")
                .first()
            )
            next_number = 1
            if latest:
                try:
                    next_number = int(latest.reservation_number.rsplit("-", 1)[1]) + 1
                except (IndexError, ValueError):
                    next_number = latest.pk + 1
            self.reservation_number = f"{prefix}{next_number:04d}"
        super().save(*args, **kwargs)

    @property
    def total_units(self):
        return self.items.filter(isactive=True).count()

    def __str__(self):
        return self.reservation_number or "Reservation"


class ReservationItem(models.Model):
    reservation = models.ForeignKey(
        ReservationRecord,
        on_delete=models.CASCADE,
        related_name="items",
    )
    product_unit = models.ForeignKey(
        ProductUnit,
        on_delete=models.PROTECT,
        related_name="reservation_items",
    )
    product = models.ForeignKey(Product, on_delete=models.PROTECT)
    # The client request line this unit is held for, if any.
    request_line = models.ForeignKey(
        "ClientRequestLine",
        on_delete=models.PROTECT,
        blank=True,
        null=True,
        related_name="reservation_items",
    )
    notes = models.TextField(blank=True)
    crdate = models.DateTimeField(auto_now_add=True)
    isactive = models.BooleanField(default=True)

    class Meta:
        ordering = ("product__descript", "product_unit__serial_number")

    def save(self, *args, **kwargs):
        if self.product_unit_id and not self.product_id:
            self.product = self.product_unit.product
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.reservation} - {self.product_unit.serial_number}"


class IssueRecord(models.Model):
    STATUS_ACTIVE = "active"
    STATUS_RETURNED = "returned"
    STATUS_CANCELLED = "cancelled"

    STATUS_CHOICES = [
        (STATUS_ACTIVE, "Active"),
        (STATUS_RETURNED, "Returned"),
        (STATUS_CANCELLED, "Cancelled"),
    ]

    issue_number = models.CharField(
        max_length=32,
        unique=True,
        blank=True,
        editable=False,
    )
    # issued_to is a name snapshot written by the service from assigned_to.
    issued_to = models.CharField(max_length=150)
    assigned_to = models.ForeignKey(
        InternalParty,
        on_delete=models.SET_NULL,
        blank=True,
        null=True,
        related_name="issues",
    )
    reason = models.CharField(max_length=150, blank=True)
    issue_date = models.DateField(default=timezone.localdate)
    expected_return_date = models.DateField(blank=True, null=True)
    returned_date = models.DateField(blank=True, null=True)
    notes = models.TextField(blank=True)
    status = models.CharField(
        max_length=20,
        choices=STATUS_CHOICES,
        default=STATUS_ACTIVE,
    )
    issued_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        blank=True,
        null=True,
        related_name="stock_issue_records",
    )
    returned_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        blank=True,
        null=True,
        related_name="returned_stock_issue_records",
    )
    return_reason = models.TextField(blank=True)
    returned_at = models.DateTimeField(blank=True, null=True)
    # Set when the assignment was created straight from an employee's reservation:
    # the reservation is released and its units assigned in one step.
    from_reservation = models.ForeignKey(
        "ReservationRecord",
        on_delete=models.SET_NULL,
        blank=True,
        null=True,
        related_name="issues",
    )
    crdate = models.DateTimeField(auto_now_add=True)
    isactive = models.BooleanField(default=True)

    class Meta:
        ordering = ("-issue_date", "-issue_number")

    def save(self, *args, **kwargs):
        if not self.issue_number:
            year = (self.issue_date or timezone.localdate()).year
            prefix = f"ISS-{year}-"
            latest = (
                IssueRecord.objects.filter(issue_number__startswith=prefix)
                .order_by("-issue_number")
                .first()
            )
            next_number = 1
            if latest:
                try:
                    next_number = int(latest.issue_number.rsplit("-", 1)[1]) + 1
                except (IndexError, ValueError):
                    next_number = latest.pk + 1
            self.issue_number = f"{prefix}{next_number:04d}"
        super().save(*args, **kwargs)

    @property
    def total_units(self):
        return self.items.filter(isactive=True).count()

    @property
    def is_overdue(self):
        return bool(
            self.status == self.STATUS_ACTIVE
            and self.expected_return_date
            and self.expected_return_date < timezone.localdate()
        )

    def __str__(self):
        return self.issue_number or "Issue"


class IssueItem(models.Model):
    issue = models.ForeignKey(
        IssueRecord,
        on_delete=models.CASCADE,
        related_name="items",
    )
    product_unit = models.ForeignKey(
        ProductUnit,
        on_delete=models.PROTECT,
        related_name="issue_items",
    )
    product = models.ForeignKey(Product, on_delete=models.PROTECT)
    notes = models.TextField(blank=True)
    crdate = models.DateTimeField(auto_now_add=True)
    isactive = models.BooleanField(default=True)

    class Meta:
        ordering = ("product__descript", "product_unit__serial_number")

    def save(self, *args, **kwargs):
        if self.product_unit_id and not self.product_id:
            self.product = self.product_unit.product
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.issue} - {self.product_unit.serial_number}"


class RepairRecord(models.Model):
    STATUS_ACTIVE = "active"
    STATUS_RESOLVED = "resolved"
    STATUS_CANCELLED = "cancelled"

    STATUS_CHOICES = [
        (STATUS_ACTIVE, "Active"),
        (STATUS_RESOLVED, "Resolved"),
        (STATUS_CANCELLED, "Cancelled"),
    ]

    RESOLUTION_AVAILABLE = ProductUnit.STATUS_AVAILABLE
    RESOLUTION_INACTIVE = ProductUnit.STATUS_INACTIVE
    RESOLUTION_SOLD = ProductUnit.STATUS_SOLD

    RESOLUTION_CHOICES = [
        (RESOLUTION_AVAILABLE, "Available"),
        (RESOLUTION_INACTIVE, "Inactive"),
        (RESOLUTION_SOLD, "Returned to Client"),
    ]

    SOURCE_INTERNAL_STOCK = "internal_stock"
    SOURCE_CLIENT_RETURN = "client_return"
    SOURCE_INTERNAL_PARTY = "internal_party"
    SOURCE_CLIENT_ITEM = "client_item"

    SOURCE_CHOICES = [
        (SOURCE_INTERNAL_STOCK, "Internal stock"),
        (SOURCE_CLIENT_RETURN, "Client return (warranty)"),
        (SOURCE_INTERNAL_PARTY, "Employee"),
        (SOURCE_CLIENT_ITEM, "Client's item (not in system)"),
    ]

    client_return = models.ForeignKey(
        "ClientReturnRecord",
        on_delete=models.SET_NULL,
        blank=True,
        null=True,
        related_name="repair_records",
    )
    repair_number = models.CharField(
        max_length=32,
        unique=True,
        blank=True,
        editable=False,
    )
    repair_reason = models.CharField(max_length=150)
    # Nullable only because repairs created automatically by a Client Return
    # have no vendor yet; the manual create flow always requires one.
    vendor = models.ForeignKey(
        Supplier,
        on_delete=models.SET_NULL,
        blank=True,
        null=True,
        related_name="repairs",
    )
    # source is a label only: it records where the unit came from, it does not
    # change which units can be picked (those still move Available -> Repair).
    source = models.CharField(
        max_length=20,
        choices=SOURCE_CHOICES,
        default=SOURCE_INTERNAL_STOCK,
    )
    source_client = models.ForeignKey(
        Client,
        on_delete=models.SET_NULL,
        blank=True,
        null=True,
        related_name="repairs_sourced",
    )
    source_internal = models.ForeignKey(
        InternalParty,
        on_delete=models.SET_NULL,
        blank=True,
        null=True,
        related_name="repairs_sourced",
    )
    repair_date = models.DateField(default=timezone.localdate)
    resolved_date = models.DateField(blank=True, null=True)
    resolution = models.CharField(
        max_length=20,
        choices=RESOLUTION_CHOICES,
        blank=True,
    )
    resolution_notes = models.TextField(blank=True)
    notes = models.TextField(blank=True)
    status = models.CharField(
        max_length=20,
        choices=STATUS_CHOICES,
        default=STATUS_ACTIVE,
    )
    sent_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        blank=True,
        null=True,
        related_name="stock_repair_records",
    )
    resolved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        blank=True,
        null=True,
        related_name="resolved_stock_repair_records",
    )
    resolved_at = models.DateTimeField(blank=True, null=True)
    crdate = models.DateTimeField(auto_now_add=True)
    isactive = models.BooleanField(default=True)

    class Meta:
        ordering = ("-repair_date", "-repair_number")

    def save(self, *args, **kwargs):
        if not self.repair_number:
            year = (self.repair_date or timezone.localdate()).year
            prefix = f"RPR-{year}-"
            latest = (
                RepairRecord.objects.filter(repair_number__startswith=prefix)
                .order_by("-repair_number")
                .first()
            )
            next_number = 1
            if latest:
                try:
                    next_number = int(latest.repair_number.rsplit("-", 1)[1]) + 1
                except (IndexError, ValueError):
                    next_number = latest.pk + 1
            self.repair_number = f"{prefix}{next_number:04d}"
        super().save(*args, **kwargs)

    @property
    def total_units(self):
        return self.items.filter(isactive=True).count()

    def __str__(self):
        return self.repair_number or "Repair"


class RepairItem(models.Model):
    repair = models.ForeignKey(
        RepairRecord,
        on_delete=models.CASCADE,
        related_name="items",
    )
    product_unit = models.ForeignKey(
        ProductUnit,
        on_delete=models.PROTECT,
        related_name="repair_items",
    )
    product = models.ForeignKey(Product, on_delete=models.PROTECT)
    notes = models.TextField(blank=True)
    resolution_notes = models.TextField(blank=True)
    crdate = models.DateTimeField(auto_now_add=True)
    isactive = models.BooleanField(default=True)

    class Meta:
        ordering = ("product__descript", "product_unit__serial_number")

    def save(self, *args, **kwargs):
        if self.product_unit_id and not self.product_id:
            self.product = self.product_unit.product
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.repair} - {self.product_unit.serial_number}"


class ClientReturnRecord(models.Model):
    STATUS_RECORDED = "recorded"
    STATUS_CANCELLED = "cancelled"

    STATUS_CHOICES = [
        (STATUS_RECORDED, "Recorded"),
        (STATUS_CANCELLED, "Cancelled"),
    ]

    RESOLUTION_AVAILABLE = ProductUnit.STATUS_AVAILABLE
    RESOLUTION_REPAIR = ProductUnit.STATUS_REPAIR

    RESOLUTION_CHOICES = [
        (RESOLUTION_AVAILABLE, "Available"),
        (RESOLUTION_REPAIR, "Repair"),
    ]

    return_number = models.CharField(
        max_length=32,
        unique=True,
        blank=True,
        editable=False,
    )
    delivery = models.ForeignKey(
        DeliveryRecord,
        on_delete=models.SET_NULL,
        blank=True,
        null=True,
        related_name="client_returns",
    )
    client = models.ForeignKey(
        Client,
        on_delete=models.SET_NULL,
        blank=True,
        null=True,
        related_name="client_returns",
    )
    customer_name = models.CharField(max_length=150)
    received_from = models.CharField(max_length=150, blank=True)
    return_date = models.DateField(default=timezone.localdate)
    reason = models.CharField(max_length=150, blank=True)
    resolution = models.CharField(max_length=20, choices=RESOLUTION_CHOICES)
    notes = models.TextField(blank=True)
    received_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        blank=True,
        null=True,
        related_name="stock_client_return_records",
    )
    status = models.CharField(
        max_length=20,
        choices=STATUS_CHOICES,
        default=STATUS_RECORDED,
    )
    cancel_reason = models.TextField(blank=True)
    cancelled_at = models.DateTimeField(blank=True, null=True)
    cancelled_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        blank=True,
        null=True,
        related_name="cancelled_client_return_records",
    )
    crdate = models.DateTimeField(auto_now_add=True)
    isactive = models.BooleanField(default=True)

    class Meta:
        ordering = ("-return_date", "-return_number")

    def save(self, *args, **kwargs):
        if not self.return_number:
            year = (self.return_date or timezone.localdate()).year
            prefix = f"RET-{year}-"
            latest = (
                ClientReturnRecord.objects.filter(return_number__startswith=prefix)
                .order_by("-return_number")
                .first()
            )
            next_number = 1
            if latest:
                try:
                    next_number = int(latest.return_number.rsplit("-", 1)[1]) + 1
                except (IndexError, ValueError):
                    next_number = latest.pk + 1
            self.return_number = f"{prefix}{next_number:04d}"
        super().save(*args, **kwargs)

    @property
    def total_units(self):
        return self.items.filter(isactive=True).count()

    def __str__(self):
        return self.return_number or "Client Return"


class ClientReturnItem(models.Model):
    client_return = models.ForeignKey(
        ClientReturnRecord,
        on_delete=models.CASCADE,
        related_name="items",
    )
    delivery_item = models.ForeignKey(
        DeliveryItem,
        on_delete=models.PROTECT,
        related_name="client_return_items",
    )
    product_unit = models.ForeignKey(
        ProductUnit,
        on_delete=models.PROTECT,
        related_name="client_return_items",
    )
    product = models.ForeignKey(Product, on_delete=models.PROTECT)
    notes = models.TextField(blank=True)
    crdate = models.DateTimeField(auto_now_add=True)
    isactive = models.BooleanField(default=True)

    class Meta:
        ordering = ("product__descript", "product_unit__serial_number")

    def save(self, *args, **kwargs):
        if self.delivery_item_id:
            self.product_unit = self.delivery_item.product_unit
            self.product = self.delivery_item.product
        elif self.product_unit_id and not self.product_id:
            self.product = self.product_unit.product
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.client_return} - {self.product_unit.serial_number}"


# RemovalRecord permanently takes a unit out of inventory for a reason no
# other workflow owns (damaged beyond repair, lost, stolen, written off).
# Unlike the other six workflow records, this transition is terminal -- there
# is no cancel/release/return/resolve action, matching how Sold units only
# come back through their own separate workflow (Client Return).
class RemovalRecord(models.Model):
    REASON_DAMAGED = "damaged"
    REASON_LOST = "lost"
    REASON_STOLEN = "stolen"
    REASON_WRITTEN_OFF = "written_off"
    REASON_OTHER = "other"

    REASON_CHOICES = [
        (REASON_DAMAGED, "Damaged"),
        (REASON_LOST, "Lost"),
        (REASON_STOLEN, "Stolen"),
        (REASON_WRITTEN_OFF, "Written Off"),
        (REASON_OTHER, "Other"),
    ]

    removal_number = models.CharField(
        max_length=32,
        unique=True,
        blank=True,
        editable=False,
    )
    reason = models.CharField(max_length=20, choices=REASON_CHOICES)
    removal_date = models.DateField(default=timezone.localdate)
    notes = models.TextField(blank=True)
    removed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        blank=True,
        null=True,
        related_name="stock_removal_records",
    )
    crdate = models.DateTimeField(auto_now_add=True)
    isactive = models.BooleanField(default=True)

    class Meta:
        ordering = ("-removal_date", "-removal_number")

    def save(self, *args, **kwargs):
        if not self.removal_number:
            year = (self.removal_date or timezone.localdate()).year
            prefix = f"RMV-{year}-"
            latest = (
                RemovalRecord.objects.filter(removal_number__startswith=prefix)
                .order_by("-removal_number")
                .first()
            )
            next_number = 1
            if latest:
                try:
                    next_number = int(latest.removal_number.rsplit("-", 1)[1]) + 1
                except (IndexError, ValueError):
                    next_number = latest.pk + 1
            self.removal_number = f"{prefix}{next_number:04d}"
        super().save(*args, **kwargs)

    @property
    def total_units(self):
        return self.items.filter(isactive=True).count()

    def __str__(self):
        return self.removal_number or "Removal"


class RemovalItem(models.Model):
    removal = models.ForeignKey(
        RemovalRecord,
        on_delete=models.CASCADE,
        related_name="items",
    )
    product_unit = models.OneToOneField(
        ProductUnit,
        on_delete=models.PROTECT,
        related_name="removal_item",
    )
    product = models.ForeignKey(Product, on_delete=models.PROTECT)
    notes = models.TextField(blank=True)
    crdate = models.DateTimeField(auto_now_add=True)
    isactive = models.BooleanField(default=True)

    class Meta:
        ordering = ("product__descript", "product_unit__serial_number")

    def save(self, *args, **kwargs):
        if self.product_unit_id and not self.product_id:
            self.product = self.product_unit.product
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.removal} - {self.product_unit.serial_number}"


class StockMovement(models.Model):
    TYPE_RECEIVED = "received"
    TYPE_RECEIVING_CANCELLED = "receiving_cancelled"
    TYPE_DELIVERED = "delivered"
    TYPE_DELIVERY_CANCELLED = "delivery_cancelled"
    TYPE_MANUAL_ADD = "manual_add"
    TYPE_MANUAL_UPDATE = "manual_update"
    TYPE_RESERVED = "reserved"
    TYPE_RESERVATION_RELEASED = "reservation_released"
    TYPE_ISSUED = "issued"
    TYPE_ISSUE_RETURNED = "issue_returned"
    TYPE_SENT_TO_REPAIR = "sent_to_repair"
    TYPE_REPAIR_RESOLVED = "repair_resolved"
    TYPE_REPAIR_DEACTIVATED = "repair_deactivated"
    TYPE_CLIENT_RETURNED_AVAILABLE = "client_returned_available"
    TYPE_CLIENT_RETURNED_REPAIR = "client_returned_repair"
    TYPE_CLIENT_RETURN_CANCELLED = "client_return_cancelled"
    TYPE_REPAIR_RETURNED_TO_CLIENT = "repair_returned_to_client"
    TYPE_REMOVED = "removed"
    TYPE_CLIENT_ITEM_RECEIVED = "client_item_received"

    MOVEMENT_TYPE_CHOICES = [
        (TYPE_RECEIVED, "Received"),
        (TYPE_RECEIVING_CANCELLED, "Receiving Cancelled"),
        (TYPE_DELIVERED, "Delivered"),
        (TYPE_DELIVERY_CANCELLED, "Delivery Cancelled"),
        (TYPE_MANUAL_ADD, "Manual Add"),
        (TYPE_MANUAL_UPDATE, "Manual Update"),
        (TYPE_RESERVED, "Reserved"),
        (TYPE_RESERVATION_RELEASED, "Reservation Released"),
        (TYPE_ISSUED, "Issued"),
        (TYPE_ISSUE_RETURNED, "Issue Returned"),
        (TYPE_SENT_TO_REPAIR, "Sent To Repair"),
        (TYPE_REPAIR_RESOLVED, "Repair Resolved"),
        (TYPE_REPAIR_DEACTIVATED, "Repair Deactivated"),
        (TYPE_CLIENT_RETURNED_AVAILABLE, "Client Returned Available"),
        (TYPE_CLIENT_RETURNED_REPAIR, "Client Returned Repair"),
        (TYPE_CLIENT_RETURN_CANCELLED, "Client Return Cancelled"),
        (TYPE_REPAIR_RETURNED_TO_CLIENT, "Repair Returned To Client"),
        (TYPE_REMOVED, "Removed"),
        (TYPE_CLIENT_ITEM_RECEIVED, "Client Item Received"),
    ]

    product_unit = models.ForeignKey(
        ProductUnit,
        on_delete=models.PROTECT,
        related_name="movements",
    )
    product = models.ForeignKey(
        Product,
        on_delete=models.PROTECT,
        related_name="stock_movements",
    )
    movement_type = models.CharField(max_length=40, choices=MOVEMENT_TYPE_CHOICES)
    from_status = models.CharField(max_length=20, blank=True)
    to_status = models.CharField(max_length=20, blank=True)
    reason = models.CharField(max_length=150, blank=True)
    notes = models.TextField(blank=True)
    performed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        blank=True,
        null=True,
        related_name="stock_movements",
    )
    movement_date = models.DateField(default=timezone.localdate)
    receiving_record = models.ForeignKey(
        ReceivingRecord,
        on_delete=models.SET_NULL,
        blank=True,
        null=True,
        related_name="stock_movements",
    )
    delivery_record = models.ForeignKey(
        DeliveryRecord,
        on_delete=models.SET_NULL,
        blank=True,
        null=True,
        related_name="stock_movements",
    )
    reservation_record = models.ForeignKey(
        ReservationRecord,
        on_delete=models.SET_NULL,
        blank=True,
        null=True,
        related_name="stock_movements",
    )
    issue_record = models.ForeignKey(
        IssueRecord,
        on_delete=models.SET_NULL,
        blank=True,
        null=True,
        related_name="stock_movements",
    )
    repair_record = models.ForeignKey(
        RepairRecord,
        on_delete=models.SET_NULL,
        blank=True,
        null=True,
        related_name="stock_movements",
    )
    client_return_record = models.ForeignKey(
        ClientReturnRecord,
        on_delete=models.SET_NULL,
        blank=True,
        null=True,
        related_name="stock_movements",
    )
    removal_record = models.ForeignKey(
        RemovalRecord,
        on_delete=models.SET_NULL,
        blank=True,
        null=True,
        related_name="stock_movements",
    )
    reference = models.CharField(max_length=150, blank=True)
    crdate = models.DateTimeField(auto_now_add=True)
    isactive = models.BooleanField(default=True)

    class Meta:
        ordering = ("-movement_date", "-crdate", "-pk")
        indexes = [
            models.Index(fields=("product", "movement_date")),
            models.Index(fields=("product_unit", "movement_date")),
            models.Index(fields=("movement_type", "movement_date")),
        ]

    def save(self, *args, **kwargs):
        if self.product_unit_id and not self.product_id:
            self.product = self.product_unit.product
        super().save(*args, **kwargs)

    @property
    def type_label(self):
        """The movement type as shown in the app: assigning with no expected
        return date reads "Assigned"."""
        if (
            self.movement_type == self.TYPE_ISSUED
            and self.issue_record is not None
            and self.issue_record.expected_return_date is None
        ):
            return "Assigned"
        return self.get_movement_type_display()

    def __str__(self):
        return f"{self.get_movement_type_display()} - {self.product_unit}"


class Updater(models.Model):
    """The catalogue of software updaters a client can be upgraded to, e.g. 740
    or 741. Never deleted: a retired one is made inactive."""

    number = models.CharField(max_length=50, unique=True)
    release_date = models.DateField(blank=True, null=True)
    notes = models.TextField(blank=True)
    isactive = models.BooleanField(default=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        blank=True,
        null=True,
        related_name="stock_updaters",
    )
    crdate = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-number",)

    def clean(self):
        """Trims the number and refuses one already in the catalogue, ignoring
        case (compared in Python, not by the database). An unchanged number is
        not re-checked, so look-alikes created by the data migration stay
        editable."""
        self.number = (self.number or "").strip()
        if not self.number:
            raise ValidationError({"number": "Enter the updater number."})
        if len(self.number) > 50:
            raise ValidationError({"number": "The updater number is at most 50 characters."})
        stored = None
        if self.pk:
            stored = Updater.objects.filter(pk=self.pk).values_list("number", flat=True).first()
        if self.number == stored:
            return
        wanted = self.number.casefold()
        for pk, number in Updater.objects.values_list("pk", "number"):
            if pk != self.pk and number.casefold() == wanted:
                raise ValidationError({"number": f"Updater {number} already exists."})

    def get_isactive_display(self):
        return "Yes" if self.isactive else "No"

    def __str__(self):
        return self.number


class ClientUpgradeRecord(models.Model):
    """Where a client stands on a software upgrade: it still needs one (with an
    optional planned date) or it has been upgraded (with the date it was done and
    the updater used). It does not touch stock units, so it has no items and
    writes no StockMovement."""

    STATUS_NEEDS_UPGRADE = "needs_upgrade"
    STATUS_UPGRADED = "upgraded"
    STATUS_CANCELLED = "cancelled"

    STATUS_CHOICES = [
        (STATUS_NEEDS_UPGRADE, "Needs Upgrade"),
        (STATUS_UPGRADED, "Upgraded"),
        (STATUS_CANCELLED, "Cancelled"),
    ]

    upgrade_number = models.CharField(
        max_length=32,
        unique=True,
        blank=True,
        editable=False,
    )
    client = models.ForeignKey(
        Client,
        on_delete=models.SET_NULL,
        blank=True,
        null=True,
        related_name="upgrades",
    )
    # Name snapshot written by the service from the client, the same way
    # DeliveryRecord.customer_name mirrors DeliveryRecord.client. Search and
    # list pages read it directly.
    client_name = models.CharField(max_length=150)
    # Planned date while the client still needs the upgrade (optional), the date
    # it was done once upgraded (required).
    upgrade_date = models.DateField(blank=True, null=True)
    # Planned time of day, only meaningful while the client still needs the upgrade.
    upgrade_time = models.TimeField(blank=True, null=True)
    assigned_to = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        blank=True,
        null=True,
        related_name="assigned_client_upgrades",
    )
    updater = models.ForeignKey(
        Updater,
        on_delete=models.PROTECT,
        blank=True,
        null=True,
        related_name="upgrade_records",
    )
    notes = models.TextField(blank=True)
    status = models.CharField(
        max_length=20,
        choices=STATUS_CHOICES,
        default=STATUS_NEEDS_UPGRADE,
    )
    cancel_reason = models.TextField(blank=True)
    cancelled_at = models.DateTimeField(blank=True, null=True)
    cancelled_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        blank=True,
        null=True,
        related_name="cancelled_stock_client_upgrade_records",
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        blank=True,
        null=True,
        related_name="stock_client_upgrade_records",
    )
    crdate = models.DateTimeField(auto_now_add=True)
    isactive = models.BooleanField(default=True)

    class Meta:
        ordering = ("-upgrade_date", "-upgrade_number")

    def save(self, *args, **kwargs):
        if not self.upgrade_number:
            year = (self.upgrade_date or timezone.localdate()).year
            prefix = f"UPG-{year}-"
            latest = (
                ClientUpgradeRecord.objects.filter(upgrade_number__startswith=prefix)
                .order_by("-upgrade_number")
                .first()
            )
            next_number = 1
            if latest:
                try:
                    next_number = int(latest.upgrade_number.rsplit("-", 1)[1]) + 1
                except (IndexError, ValueError):
                    next_number = latest.pk + 1
            self.upgrade_number = f"{prefix}{next_number:04d}"
        super().save(*args, **kwargs)

    def get_upgrade_time_display(self):
        return self.upgrade_time.strftime("%H:%M") if self.upgrade_time else ""

    def __str__(self):
        return self.upgrade_number or "Client upgrade"


class ClientRequest(models.Model):
    """One client request, tracked from the email to delivery. It holds no prices,
    costs or approvals: the purchase order stays accounting's document and only
    its number is kept. It never changes a stock unit; reservation and receiving
    lines link to it (request_line), and services.sync_client_request() derives
    Received and Delivered from them."""

    STATUS_REQUESTED = "requested"
    STATUS_WAITING_PO = "waiting_po"
    STATUS_PO_APPROVED = "po_approved"
    STATUS_ORDERED = "ordered"
    STATUS_RECEIVED = "received"
    STATUS_SENT_TO_ACCOUNTING = "sent_to_accounting"
    STATUS_INVOICED = "invoiced"
    STATUS_DELIVERED = "delivered"
    STATUS_CANCELLED = "cancelled"

    STATUS_CHOICES = [
        (STATUS_REQUESTED, "Requested"),
        (STATUS_WAITING_PO, "Waiting for PO"),
        (STATUS_PO_APPROVED, "PO approved"),
        (STATUS_ORDERED, "Ordered"),
        (STATUS_RECEIVED, "Received"),
        (STATUS_SENT_TO_ACCOUNTING, "Sent to accounting"),
        (STATUS_INVOICED, "Invoiced"),
        (STATUS_DELIVERED, "Delivered"),
        (STATUS_CANCELLED, "Cancelled"),
    ]
    # Moved by hand, one stage at a time, in this order.
    MANUAL_STATUSES = (STATUS_REQUESTED, STATUS_WAITING_PO, STATUS_PO_APPROVED, STATUS_ORDERED)
    # Every unit is held for the client. Received is set by the stock records;
    # the two after it are moved by hand (the serial list goes to accounting,
    # then their invoice number is recorded).
    READY_STATUSES = (STATUS_RECEIVED, STATUS_SENT_TO_ACCOUNTING, STATUS_INVOICED)
    # Still being worked on.
    OPEN_STATUSES = (*MANUAL_STATUSES, *READY_STATUSES)
    # Stock can be received against these.
    RECEIVABLE_STATUSES = (STATUS_PO_APPROVED, STATUS_ORDERED)

    request_number = models.CharField(max_length=32, unique=True, blank=True, editable=False)
    client = models.ForeignKey(Client, on_delete=models.PROTECT, related_name="requests")
    request_date = models.DateField(default=timezone.localdate)
    reference = models.CharField(max_length=200, blank=True)
    # The quotation's or invoice's short number, a reference only: no amounts are kept.
    quotation_number = models.CharField("Number", max_length=100, blank=True)
    handled_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        blank=True,
        null=True,
        related_name="handled_client_requests",
    )
    notes = models.TextField(blank=True)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default=STATUS_REQUESTED)

    po_sent_date = models.DateField("PO sent date", blank=True, null=True)
    po_number = models.CharField("PO number", max_length=100, blank=True)
    po_approved_date = models.DateField("PO approved date", blank=True, null=True)
    supplier = models.ForeignKey(
        Supplier,
        on_delete=models.PROTECT,
        blank=True,
        null=True,
        related_name="client_requests",
    )
    order_date = models.DateField(blank=True, null=True)
    expected_date = models.DateField(blank=True, null=True)
    # Set by services.sync_client_request(), never by hand.
    received_date = models.DateField(blank=True, null=True)
    filled_from_stock = models.BooleanField(default=False)
    # Moved by hand after Received. The invoice is accounting's document: only
    # its number is kept, never an amount.
    accounting_sent_date = models.DateField("Sent to accounting date", blank=True, null=True)
    invoice_number = models.CharField(max_length=100, blank=True)
    invoice_date = models.DateField(blank=True, null=True)
    delivered_date = models.DateField(blank=True, null=True)

    cancel_reason = models.TextField(blank=True)
    cancelled_at = models.DateTimeField(blank=True, null=True)
    cancelled_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        blank=True,
        null=True,
        related_name="cancelled_client_requests",
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        blank=True,
        null=True,
        related_name="created_client_requests",
    )
    crdate = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-request_date", "-request_number")
        permissions = [("step_back_clientrequest", "Can step a client request back one stage")]

    def save(self, *args, **kwargs):
        if not self.request_number:
            year = (self.request_date or timezone.localdate()).year
            prefix = f"REQ-{year}-"
            latest = (
                ClientRequest.objects.filter(request_number__startswith=prefix)
                .order_by("-request_number")
                .first()
            )
            next_number = 1
            if latest:
                try:
                    next_number = int(latest.request_number.rsplit("-", 1)[1]) + 1
                except (IndexError, ValueError):
                    next_number = latest.pk + 1
            self.request_number = f"{prefix}{next_number:04d}"
        super().save(*args, **kwargs)

    @property
    def manual_stage(self):
        """The furthest stage reached by hand, read from the stage dates."""
        if self.order_date:
            return self.STATUS_ORDERED
        if self.po_approved_date:
            return self.STATUS_PO_APPROVED
        if self.po_sent_date:
            return self.STATUS_WAITING_PO
        return self.STATUS_REQUESTED

    @property
    def ready_stage(self):
        """Where a request whose units are all held stands, read from what the
        stages after Received recorded."""
        # The date stands for orders whose old number was cleared (0060).
        if self.invoice_number or self.invoice_date:
            return self.STATUS_INVOICED
        if self.accounting_sent_date:
            return self.STATUS_SENT_TO_ACCOUNTING
        return self.STATUS_RECEIVED

    def get_filled_from_stock_display(self):
        return "Yes" if self.filled_from_stock else "No"

    @property
    def line_suppliers_text(self):
        """"CTNet: Sunmi POS; Ayoub: Xprinter" for the history log: the active
        lines grouped by supplier (a line without one is left out)."""
        groups = {}
        for line in self.lines.filter(isactive=True).select_related("product", "supplier"):
            supplier = line.supplier or self.supplier
            if supplier is not None:
                groups.setdefault(supplier.name, []).append(str(line.product))
        return "; ".join(f"{name}: {', '.join(products)}" for name, products in sorted(groups.items(), key=lambda row: row[0].lower()))

    def __str__(self):
        return self.request_number or "Client request"


class ClientRequestLine(models.Model):
    """A product and the quantity the client asked for. Removing a line only
    deactivates it, so the records once linked to it stay traceable."""

    request = models.ForeignKey(ClientRequest, on_delete=models.CASCADE, related_name="lines")
    product = models.ForeignKey(Product, on_delete=models.PROTECT, related_name="request_lines")
    quantity = models.PositiveIntegerField(default=1)
    # Who this line is bought from, chosen when the request is ordered. One
    # request can be bought from several suppliers; ClientRequest.supplier is
    # only the summary (the supplier when all lines share one).
    supplier = models.ForeignKey(
        Supplier,
        on_delete=models.SET_NULL,
        blank=True,
        null=True,
        related_name="client_request_lines",
    )
    isactive = models.BooleanField(default=True)
    crdate = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("pk",)
        constraints = [
            models.UniqueConstraint(
                fields=("request", "product"),
                condition=models.Q(isactive=True),
                name="unique_active_request_line_product",
            )
        ]

    def __str__(self):
        return f"{self.request} - {self.quantity} x {self.product}"


class RecordChange(models.Model):
    """Append-only history of edits made to a record's details (invoice number,
    dates, client, notes, ...). Written by the update_* functions in services.py
    through log_record_changes(); never edited or deleted by the app. Stock-unit
    status changes have their own log (StockMovement)."""

    record_type = models.CharField(max_length=30)
    record_id = models.PositiveIntegerField()
    # Record number at the time of the edit (e.g. DLV-2026-0001), so history
    # stays readable in the admin even if the record is later removed.
    record_number = models.CharField(max_length=32, blank=True)
    field_label = models.CharField(max_length=100)
    old_value = models.TextField(blank=True)
    new_value = models.TextField(blank=True)
    changed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        blank=True,
        null=True,
        related_name="stock_record_changes",
    )
    changed_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ("-changed_at", "-id")
        indexes = [models.Index(fields=["record_type", "record_id"])]

    def __str__(self):
        return f"{self.record_number or self.record_type} {self.field_label}"


class RecordSignature(models.Model):
    """Append-only signature image collected on a Receiving, Delivery, Issue or
    Client Return record. Keyed by type + id like RecordChange. Created only
    through signatures.add_record_signature(); never edited or deleted."""

    record_type = models.CharField(max_length=30)
    record_id = models.PositiveIntegerField()
    record_number = models.CharField(max_length=32, blank=True)
    signer_name = models.CharField(max_length=150, blank=True)
    role_label = models.CharField(max_length=50, blank=True)
    image = models.BinaryField()
    signed_at = models.DateTimeField(default=timezone.now)
    captured_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        blank=True,
        null=True,
        related_name="stock_record_signatures",
    )

    class Meta:
        ordering = ("signed_at", "id")
        indexes = [models.Index(fields=["record_type", "record_id"])]

    def __str__(self):
        return f"{self.record_number or self.record_type} signature"
