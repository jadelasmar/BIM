from collections import Counter

from decimal import Decimal

from django.core.exceptions import ValidationError
from django.db import IntegrityError, models, transaction
from django.db.models import Q
from django.utils import timezone

from apps.accounts.utils import assignable_users

from .models import (
    Client,
    ClientRequest,
    ClientRequestLine,
    ClientReturnItem,
    ClientReturnRecord,
    ClientUpgradeRecord,
    RecordChange,
    DeliveryItem,
    DeliveryRecord,
    InternalParty,
    IssueItem,
    IssueRecord,
    Product,
    ProductGroup,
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


_UNSET = object()


def _resolve_internal_party(internal=None, name_input="", kind_input=""):
    """Return an existing InternalParty, or get-or-create one from a typed name
    (the picker's inline "create" option). Returns None when neither is given."""
    if internal is not None:
        return internal

    name = (name_input or "").strip()
    if not name:
        return None
    if len(name) > 150:
        raise ValidationError("Employee name must be 150 characters or fewer.")

    # Departments are no longer entered; anything new is an employee. Existing
    # department rows stay selectable.
    kind = (kind_input or "").strip() or InternalParty.KIND_EMPLOYEE
    if kind not in (InternalParty.KIND_EMPLOYEE, InternalParty.KIND_DEPARTMENT):
        raise ValidationError("Internal party must be an employee.")

    party, _created = InternalParty.objects.get_or_create(kind=kind, name=name)
    return party


def _resolve_supplier(supplier=None, name_input=""):
    """An existing Supplier, or one created from a typed name (the picker's inline
    "create" option), the same way Receiving creates a new supplier. Returns None
    when neither is given."""
    if supplier is not None:
        return supplier
    name = (name_input or "").strip()
    if not name:
        return None
    supplier, _created = Supplier.objects.get_or_create(name=name)
    return supplier


def _resolve_reservation_party(
    *,
    party_type,
    client=None,
    supplier=None,
    internal=None,
    internal_name_input="",
    internal_kind_input="",
    client_name_input="",
    supplier_name_input="",
):
    if party_type == ReservationRecord.TYPE_CLIENT:
        # A client typed into the picker's "create" option is created here, the
        # same way a new client is created from the Delivery form.
        if client is None and (client_name_input or "").strip():
            client, _created = Client.objects.get_or_create(name=client_name_input.strip())
        if client is None:
            raise ValidationError("Choose the client this reservation is for.")
        return party_type, client, None, None, client.name
    if party_type == ReservationRecord.TYPE_SUPPLIER:
        if supplier is None and (supplier_name_input or "").strip():
            supplier, _created = Supplier.objects.get_or_create(name=supplier_name_input.strip())
        if supplier is None:
            raise ValidationError("Choose the supplier this reservation is for.")
        return party_type, None, supplier, None, supplier.name
    if party_type == ReservationRecord.TYPE_INTERNAL:
        party = _resolve_internal_party(internal, internal_name_input, internal_kind_input)
        if party is None:
            raise ValidationError("Choose the employee this reservation is for.")
        return party_type, None, None, party, party.name
    raise ValidationError("Reserved for type must be client, supplier, or internal.")


def _resolve_repair_source(
    *,
    source,
    source_client=None,
    source_client_name_input="",
    source_internal=None,
    source_internal_name_input="",
    source_internal_kind_input="",
):
    if source == RepairRecord.SOURCE_INTERNAL_STOCK:
        return source, None, None
    if source in (RepairRecord.SOURCE_CLIENT_RETURN, RepairRecord.SOURCE_CLIENT_ITEM):
        # A client typed into the picker's "create" option is created here, the
        # same way a Delivery creates a new client.
        if source_client is None and (source_client_name_input or "").strip():
            source_client, _created = Client.objects.get_or_create(
                name=source_client_name_input.strip()
            )
        if source_client is None:
            raise ValidationError(
                "Choose the client this item belongs to."
                if source == RepairRecord.SOURCE_CLIENT_ITEM
                else "Choose the client this repair came from."
            )
        return source, source_client, None
    if source == RepairRecord.SOURCE_INTERNAL_PARTY:
        party = _resolve_internal_party(
            source_internal, source_internal_name_input, source_internal_kind_input
        )
        if party is None:
            raise ValidationError("Choose the employee this repair came from.")
        return source, None, party
    raise ValidationError("Repair source must be internal stock, client return, or employee.")


def _clean_serial_numbers(serial_numbers):
    if not serial_numbers:
        return []

    cleaned = [str(serial).strip() for serial in serial_numbers if str(serial).strip()]
    if len(cleaned) != len(set(cleaned)):
        raise ValidationError("Serial numbers must be unique within a receiving item.")
    return cleaned


# Fields shown in a record's edit history, as (attribute, label). Every update_*
# function below snapshots these before and after its changes and logs the
# difference with log_record_changes() -- add new editable fields here.
RECEIVING_HISTORY_FIELDS = (
    ("supplier", "Supplier"),
    ("po_number", "Purchase Order #"),
    ("supplier_invoice_number", "Supplier Invoice #"),
    ("received_date", "Received date"),
    ("notes", "Notes"),
)
DELIVERY_HISTORY_FIELDS = (
    ("customer_name", "Client"),
    ("receiver_name", "Receiver"),
    ("invoice_number", "Invoice / quotation number"),
    ("delivery_date", "Delivery date"),
    ("notes", "Notes"),
)
RESERVATION_HISTORY_FIELDS = (
    ("reserved_for", "Reserved for"),
    ("reason", "Reason"),
    ("notes", "Notes"),
)
ISSUE_HISTORY_FIELDS = (
    ("issued_to", "Assigned to"),
    ("reason", "Reason"),
    ("issue_date", "Assignment date"),
    ("expected_return_date", "Expected return date"),
    ("notes", "Notes"),
)
REPAIR_HISTORY_FIELDS = (
    ("vendor", "Supplier"),
    ("repair_reason", "Reason"),
    ("repair_date", "Repair date"),
    ("notes", "Notes"),
)
CLIENT_RETURN_HISTORY_FIELDS = (
    ("received_from", "Received from"),
    ("return_date", "Return date"),
    ("reason", "Reason"),
    ("notes", "Notes"),
)
CLIENT_UPGRADE_HISTORY_FIELDS = (
    ("upgrade_date", "Date"),
    ("upgrade_time", "Planned time"),
    ("client_name", "Client"),
    ("status", "Status"),
    ("updater", "Updater"),
    ("assigned_to", "Assigned to"),
    ("notes", "Notes"),
)
UPDATER_HISTORY_FIELDS = (
    ("release_date", "Release date"),
    ("number", "Updater number"),
    ("isactive", "Active"),
    ("notes", "Notes"),
)
PRODUCT_UNIT_HISTORY_FIELDS = (
    ("serial_number", "Serial number"),
    ("purchase_date", "Purchase date"),
    ("supplier", "Supplier"),
    ("cost", "Cost"),
    ("notes", "Notes"),
)
PRODUCT_GROUP_HISTORY_FIELDS = (
    ("name", "Name"),
    ("low_stock_alert", "Low Stock Alert"),
)


CLIENT_HISTORY_FIELDS = (
    ("name", "Name"),
    ("client_code", "Client ID"),
    ("group", "Group"),
    ("contact_person", "Contact person"),
    ("phone", "Phone"),
    ("email", "Email"),
    ("notes", "Notes"),
    ("is_silverlight", "Silverlight"),
    ("is_closed", "Closed"),
    ("is_blacklisted", "Blacklisted"),
    ("isactive", "Active"),
)


def _snapshot(obj, fields):
    """{label: readable text} for the given (attribute, label) pairs."""
    values = {}
    for attr, label in fields:
        value = getattr(obj, attr)
        display = getattr(obj, f"get_{attr}_display", None)
        if value is None:
            text = ""
        elif display is not None:
            text = display()
        elif hasattr(value, "isoformat"):
            text = value.isoformat()
        else:
            text = str(value)
        values[label] = text
    return values


def log_record_changes(record_type, record, number, before, after, changed_by=None):
    """Write one RecordChange row for every label whose value differs between the
    two snapshots. Nothing is written when nothing actually changed."""
    rows = [
        RecordChange(
            record_type=record_type,
            record_id=record.pk,
            record_number=number or "",
            field_label=label,
            old_value=before.get(label, ""),
            new_value=value,
            changed_by=changed_by,
        )
        for label, value in after.items()
        if before.get(label, "") != value
    ]
    if rows:
        RecordChange.objects.bulk_create(rows)


@transaction.atomic
def update_client(client, changed_by=None, **changes):
    """Edit a client's details and markers, logging what changed. Never touches a
    stock unit or a record of the client."""
    client = Client.objects.select_for_update().get(pk=client.pk)
    before = _snapshot(client, CLIENT_HISTORY_FIELDS)
    for field, value in changes.items():
        setattr(client, field, value)
    client.save()
    log_record_changes(
        "client", client, client.client_code, before,
        _snapshot(client, CLIENT_HISTORY_FIELDS), changed_by,
    )
    return client


def create_stock_movement(
    *,
    product_unit,
    movement_type,
    from_status="",
    to_status="",
    reason="",
    notes="",
    performed_by=None,
    movement_date=None,
    receiving_record=None,
    delivery_record=None,
    reservation_record=None,
    issue_record=None,
    repair_record=None,
    client_return_record=None,
    removal_record=None,
    reference="",
):
    return StockMovement.objects.create(
        product_unit=product_unit,
        product=product_unit.product,
        movement_type=movement_type,
        from_status=from_status or "",
        to_status=to_status or "",
        reason=(reason or "").strip()[:150],
        notes=notes or "",
        performed_by=performed_by,
        movement_date=movement_date or timezone.localdate(),
        receiving_record=receiving_record,
        delivery_record=delivery_record,
        reservation_record=reservation_record,
        issue_record=issue_record,
        repair_record=repair_record,
        client_return_record=client_return_record,
        removal_record=removal_record,
        reference=(reference or "").strip()[:150],
    )


def _create_receiving_item(receiving, supplier, received_date, item_data, created_by=None):
    product = item_data["product"]
    quantity = int(item_data.get("quantity") or 1)
    serial_numbers = _clean_serial_numbers(item_data.get("serial_numbers"))
    cost = item_data.get("cost", 0)
    notes = item_data.get("notes", "")
    product_unit = item_data.get("product_unit")

    created_units = []

    if quantity < 1:
        raise ValidationError("Receiving item quantity must be at least 1.")
    if product_unit and serial_numbers:
        raise ValidationError("Use either product_unit or serial_numbers, not both.")
    if product_unit:
        ReceivingItem.objects.create(
            receiving=receiving,
            product=product_unit.product,
            product_unit=product_unit,
            quantity=1,
            cost=cost,
            notes=notes,
        )
        create_stock_movement(
            product_unit=product_unit,
            movement_type=StockMovement.TYPE_RECEIVED,
            from_status=product_unit.status,
            to_status=product_unit.status,
            reason="Linked to receiving record",
            notes=notes,
            performed_by=created_by,
            movement_date=received_date,
            receiving_record=receiving,
            reference=receiving.receiving_number,
        )
        return created_units
    if serial_numbers and len(serial_numbers) != quantity:
        raise ValidationError("Serial number count must match quantity.")

    if serial_numbers:
        existing_serials = set(
            ProductUnit.objects.filter(serial_number__in=serial_numbers).values_list(
                "serial_number",
                flat=True,
            )
        )
        if existing_serials:
            raise ValidationError(
                "Serial numbers already exist: "
                + ", ".join(sorted(existing_serials))
            )

        for serial_number in serial_numbers:
            unit = ProductUnit.objects.create(
                product=product,
                serial_number=serial_number,
                status=ProductUnit.STATUS_AVAILABLE,
                supplier=supplier,
                cost=cost,
                purchase_date=received_date,
                notes=notes,
            )
            created_units.append(unit)
            ReceivingItem.objects.create(
                receiving=receiving,
                product=product,
                product_unit=unit,
                quantity=1,
                serial_number=serial_number,
                cost=cost,
                notes=notes,
            )
            create_stock_movement(
                product_unit=unit,
                movement_type=StockMovement.TYPE_RECEIVED,
                from_status="",
                to_status=ProductUnit.STATUS_AVAILABLE,
                reason="Received stock",
                notes=notes,
                performed_by=created_by,
                movement_date=received_date,
                receiving_record=receiving,
                reference=receiving.receiving_number,
            )
        return created_units

    ReceivingItem.objects.create(
        receiving=receiving,
        product=product,
        quantity=quantity,
        cost=cost,
        notes=notes,
    )
    return created_units


@transaction.atomic
def create_receiving_record(
    *,
    items,
    supplier=None,
    supplier_name_input="",
    po_number="",
    supplier_invoice_number="",
    received_date=None,
    notes="",
    created_by=None,
    idempotency_key="",
    reserve_for_client=None,
    reserve_client_name_input="",
    reserve_for_internal=None,
    reserve_internal_name_input="",
    reserve_internal_kind_input="",
    assign_to=None,
    assign_to_name_input="",
    assign_to_kind_input="",
):
    if not items:
        raise ValidationError("At least one receiving item is required.")

    # Where the received stock goes: it stays available unless one of these is given.
    reserve_client = reserve_for_client is not None or bool(
        (reserve_client_name_input or "").strip()
    )
    reserve_employee = reserve_for_internal is not None or bool(
        (reserve_internal_name_input or "").strip()
    )
    assign_employee = assign_to is not None or bool((assign_to_name_input or "").strip())
    if sum((reserve_client, reserve_employee, assign_employee)) > 1:
        raise ValidationError("Choose only one destination for the received stock.")

    idempotency_key = (idempotency_key or "").strip()
    if idempotency_key:
        # A retried/double-submitted request (e.g. a duplicate click before the
        # frontend's Save button re-disables) replays the same key -- return
        # the record that request already created instead of making another.
        # Manual-quantity receiving lines have no linked ProductUnit, so
        # nothing else guards against this the way unique serial numbers do
        # for serialized lines.
        existing = ReceivingRecord.objects.filter(idempotency_key=idempotency_key).first()
        if existing:
            return existing

    # Lines bought for client requests are checked before anything is created.
    _check_receiving_request_lines(items)

    if not supplier and supplier_name_input.strip():
        supplier, _created = Supplier.objects.get_or_create(name=supplier_name_input.strip())

    try:
        with transaction.atomic():
            receiving = ReceivingRecord.objects.create(
                supplier=supplier,
                po_number=(po_number or "").strip(),
                supplier_invoice_number=(supplier_invoice_number or "").strip(),
                received_date=received_date or timezone.localdate(),
                notes=notes,
                created_by=created_by,
                idempotency_key=idempotency_key,
            )
    except IntegrityError:
        # Two near-simultaneous requests both passed the check above before
        # either committed -- the unique constraint on idempotency_key caught
        # the loser. Return the winner's record rather than erroring out.
        if idempotency_key:
            existing = ReceivingRecord.objects.filter(idempotency_key=idempotency_key).first()
            if existing:
                return existing
        raise

    # Units of the ticked lines (item_data["reserve"]) go to the destination.
    # Units of a client request line (item_data["request_line"]) are always
    # reserved for that request's client instead.
    destination_units = []
    request_units = {}
    for item_data in items:
        created_units = _create_receiving_item(
            receiving=receiving,
            supplier=supplier,
            received_date=receiving.received_date,
            item_data=item_data,
            created_by=created_by,
        )
        request_line = item_data.get("request_line")
        if request_line is not None:
            ReceivingItem.objects.filter(
                receiving=receiving, product_unit__in=created_units
            ).update(request_line=request_line)
            request_units.setdefault(request_line.request_id, {}).update(
                {unit.pk: request_line for unit in created_units}
            )
        elif item_data.get("reserve", True):
            destination_units.extend(created_units)

    # Stock bought for someone: reserve or assign the received units in the same
    # step. Goes through create_reservation_record / create_issue_record so the
    # record, the unit status change and the StockMovement rows are the normal ones.
    receiving.created_reservation = None
    receiving.created_assignment = None
    destination_unit_ids = [unit.pk for unit in destination_units]
    if reserve_client or reserve_employee:
        if not destination_unit_ids:
            party = "client" if reserve_client else "employee"
            raise ValidationError(
                f"Tick at least one received line to reserve it for the {party}."
            )
        receiving.created_reservation = create_reservation_record(
            unit_ids=destination_unit_ids,
            reserved_for_type=ReservationRecord.TYPE_CLIENT
            if reserve_client
            else ReservationRecord.TYPE_INTERNAL,
            reserved_for_client=reserve_for_client,
            client_name_input=reserve_client_name_input,
            reserved_for_internal=reserve_for_internal,
            internal_name_input=reserve_internal_name_input,
            internal_kind_input=reserve_internal_kind_input,
            reason=f"Reserved on receipt {receiving.receiving_number}",
            reserved_by=created_by,
        )
    elif assign_employee:
        if not destination_unit_ids:
            raise ValidationError(
                "Tick at least one received line to assign it to the employee."
            )
        receiving.created_assignment = create_issue_record(
            unit_ids=destination_unit_ids,
            assigned_to=assign_to,
            assigned_to_name_input=assign_to_name_input,
            assigned_to_kind_input=assign_to_kind_input,
            issue_date=receiving.received_date,
            reason=f"Assigned on receipt {receiving.receiving_number}",
            issued_by=created_by,
        )

    receiving.request_reservations = _reserve_received_request_units(
        receiving, request_units, created_by
    )

    return receiving


@transaction.atomic
def create_delivery_record(
    *,
    unit_ids,
    customer_name="",
    client=None,
    client_name_input="",
    receiver_name="",
    invoice_number="",
    delivery_date=None,
    notes="",
    created_by=None,
    status=DeliveryRecord.STATUS_COMPLETED,
    unit_sale_prices=None,
    from_reservation=None,
):
    unique_ids = list(dict.fromkeys(unit_ids or []))
    if not unique_ids:
        raise ValidationError("At least one available stock unit is required.")

    # Delivering a reservation: its reserved units go straight to sold (never
    # via Available) and the reservation closes as delivered.
    reservation = None
    reservation_items = []
    if from_reservation is not None:
        reservation = ReservationRecord.objects.select_for_update().get(
            pk=from_reservation.pk
        )
        if reservation.status != ReservationRecord.STATUS_ACTIVE:
            raise ValidationError("Only active reservations can be delivered.")
        if reservation.reserved_for_type != ReservationRecord.TYPE_CLIENT:
            raise ValidationError("Only client reservations can be delivered.")
        reservation_items = list(
            reservation.items.select_for_update()
            .select_related("product_unit")
            .filter(isactive=True)
        )
        if set(unique_ids) != {item.product_unit_id for item in reservation_items}:
            raise ValidationError(
                "A delivery from a reservation must include all of that reservation's units."
            )
        if client is None and not client_name_input.strip():
            client = reservation.reserved_for_client

    if not client and client_name_input.strip():
        client, _created = Client.objects.get_or_create(name=client_name_input.strip())
    if client is None:
        # A client record is what later lets a Client Return derive who a unit
        # belongs to; free-text customer names alone are not enough.
        raise ValidationError("Choose a client for this delivery.")

    units = list(
        ProductUnit.objects.select_for_update()
        .select_related("product")
        .filter(pk__in=unique_ids)
        .order_by("product__descript", "serial_number")
    )
    units_by_id = {unit.pk: unit for unit in units}
    missing_ids = [unit_id for unit_id in unique_ids if unit_id not in units_by_id]
    if missing_ids:
        raise ValidationError("One or more stock units were not found.")

    if reservation is not None:
        blocked_units = [
            item.product_unit.serial_number
            for item in reservation_items
            if not _reservation_item_can_be_released(item)
        ]
        if blocked_units:
            raise ValidationError(
                "Cannot deliver reservation because these stock units are no longer untouched reserved units: "
                + ", ".join(sorted(blocked_units))
            )
    else:
        unavailable_units = [
            unit.serial_number
            for unit in units
            if not unit.isactive or unit.status != ProductUnit.STATUS_AVAILABLE
        ]
        if unavailable_units:
            raise ValidationError(
                "Only active available stock units can be delivered: "
                + ", ".join(sorted(unavailable_units))
            )

    sale_prices = unit_sale_prices or {}

    client_name = client.name if client else ""
    delivery = DeliveryRecord.objects.create(
        client=client,
        customer_name=(customer_name or client_name or "").strip(),
        receiver_name=(receiver_name or "").strip(),
        invoice_number=(invoice_number or "").strip(),
        delivery_date=delivery_date or timezone.localdate(),
        notes=notes,
        status=status,
        from_reservation=reservation,
        created_by=created_by,
    )
    for unit in units:
        from_status = unit.status
        DeliveryItem.objects.create(
            delivery=delivery,
            product_unit=unit,
            product=unit.product,
            sale_price=sale_prices.get(str(unit.pk), sale_prices.get(unit.pk, 0)),
        )
        unit.status = ProductUnit.STATUS_SOLD
        unit.sold_date = delivery.delivery_date
        unit.save(update_fields=("status", "sold_date"))
        create_stock_movement(
            product_unit=unit,
            movement_type=StockMovement.TYPE_DELIVERED,
            from_status=from_status,
            to_status=ProductUnit.STATUS_SOLD,
            reason=f"Delivered from reservation {reservation.reservation_number}"
            if reservation
            else "Delivered stock",
            notes=notes,
            performed_by=created_by,
            movement_date=delivery.delivery_date,
            delivery_record=delivery,
            reservation_record=reservation,
            reference=delivery.delivery_number,
        )

    if reservation is not None:
        reservation.status = ReservationRecord.STATUS_DELIVERED
        reservation.save(update_fields=("status",))
        for item in reservation_items:
            item.isactive = False
            item.save(update_fields=("isactive",))
        for client_request in _client_requests_for_reservation(reservation):
            linked = [
                item
                for item in reservation.items.select_related("product", "request_line")
                if item.request_line and item.request_line.request_id == client_request.pk
            ]
            _log_client_request_event(
                client_request,
                "Delivery",
                f"{delivery.delivery_number}: {_units_summary(linked)}",
                created_by,
            )
            sync_client_request(client_request, changed_by=created_by)

    return delivery


def _active_client_return_item_for_unit(unit):
    # A unit can be returned more than once (sold, returned, repaired, returned
    # to the client, returned again); the newest return line is the current one.
    return unit.client_return_items.filter(isactive=True).order_by("-pk").first()


def _latest_delivery_item_for_unit(unit):
    """The unit's current delivery line: the newest one created. Earlier lines
    (e.g. the original sale before a warranty return) are history."""
    return (
        unit.delivery_items.select_related("delivery", "delivery__client")
        .order_by("-pk")
        .first()
    )


def _latest_completed_delivery_item_for_unit(unit):
    return (
        unit.delivery_items.select_related("delivery", "delivery__client")
        .filter(isactive=True, delivery__isactive=True, delivery__status=DeliveryRecord.STATUS_COMPLETED)
        .order_by("-pk")
        .first()
    )


@transaction.atomic
def create_client_return_record(
    *,
    unit_ids,
    resolution,
    delivery=None,
    client=None,
    received_from="",
    return_date=None,
    reason="",
    repair_vendor=None,
    repair_vendor_name_input="",
    notes="",
    received_by=None,
):
    unique_ids = list(dict.fromkeys(unit_ids or []))
    if not unique_ids:
        raise ValidationError("At least one sold stock unit is required.")
    if resolution not in (
        ClientReturnRecord.RESOLUTION_AVAILABLE,
        ClientReturnRecord.RESOLUTION_REPAIR,
    ):
        raise ValidationError("Client returns can only move units to available or repair.")
    if resolution == ClientReturnRecord.RESOLUTION_REPAIR:
        repair_vendor = _resolve_supplier(repair_vendor, repair_vendor_name_input)
        if repair_vendor is None:
            raise ValidationError("Choose the supplier for units going to repair.")

    units = list(
        ProductUnit.objects.select_for_update()
        .select_related("product")
        .filter(pk__in=unique_ids)
        .order_by("product__descript", "serial_number")
    )
    units_by_id = {unit.pk: unit for unit in units}
    missing_ids = [unit_id for unit_id in unique_ids if unit_id not in units_by_id]
    if missing_ids:
        raise ValidationError("One or more stock units were not found.")

    invalid_units = [
        unit.serial_number or str(unit.pk)
        for unit in units
        if not unit.isactive or unit.status != ProductUnit.STATUS_SOLD
    ]
    if invalid_units:
        raise ValidationError(
            "Client return can only use active sold units: " + ", ".join(invalid_units)
        )

    # The client always comes from each unit's latest completed delivery, never
    # from the request. A client sent in the request is only a cross-check.
    delivery_items_by_unit_id = {}
    blocked_units = []
    for unit in units:
        item = _latest_completed_delivery_item_for_unit(unit)
        latest_return = _active_client_return_item_for_unit(unit)
        if (
            item is None
            # Already returned under this same delivery line; a new sale (e.g. a
            # warranty return) creates a newer line that can be returned again.
            or (latest_return is not None and latest_return.delivery_item_id == item.pk)
            or (delivery is not None and item.delivery_id != delivery.pk)
        ):
            blocked_units.append(unit.serial_number or str(unit.pk))
        else:
            delivery_items_by_unit_id[unit.pk] = item
    if blocked_units:
        raise ValidationError(
            "Client return requires active sold units linked to completed deliveries: "
            + ", ".join(blocked_units)
        )

    no_client_deliveries = sorted(
        {
            item.delivery.delivery_number
            for item in delivery_items_by_unit_id.values()
            if item.delivery.client_id is None
        }
    )
    if no_client_deliveries:
        raise ValidationError(
            "This delivery has no client. Fix the delivery's client first. ("
            + ", ".join(no_client_deliveries)
            + ")"
        )
    client_ids = {item.delivery.client_id for item in delivery_items_by_unit_id.values()}
    if len(client_ids) > 1:
        raise ValidationError(
            "These units were delivered to different clients. Create a separate client return for each client."
        )
    record_client = next(iter(delivery_items_by_unit_id.values())).delivery.client
    if client is not None and client.pk != record_client.pk:
        raise ValidationError(
            f"The client must match the unit's latest delivery ({record_client.name})."
        )

    delivery_ids = {item.delivery_id for item in delivery_items_by_unit_id.values()}
    record_delivery = delivery
    if record_delivery is None and len(delivery_ids) == 1:
        record_delivery = next(iter(delivery_items_by_unit_id.values())).delivery

    client_return = ClientReturnRecord.objects.create(
        delivery=record_delivery,
        client=record_client,
        customer_name=record_client.name,
        received_from=(received_from or "").strip(),
        return_date=return_date or timezone.localdate(),
        reason=(reason or "").strip(),
        resolution=resolution,
        notes=notes,
        received_by=received_by,
    )

    movement_type = (
        StockMovement.TYPE_CLIENT_RETURNED_AVAILABLE
        if resolution == ProductUnit.STATUS_AVAILABLE
        else StockMovement.TYPE_CLIENT_RETURNED_REPAIR
    )

    repair_record = None
    if resolution == ProductUnit.STATUS_REPAIR:
        repair_record = RepairRecord.objects.create(
            client_return=client_return,
            vendor=repair_vendor,
            source=RepairRecord.SOURCE_CLIENT_RETURN,
            source_client=record_client,
            repair_reason=(client_return.reason or "Client return - repair needed").strip(),
            repair_date=client_return.return_date,
            notes=notes,
            sent_by=received_by,
        )

    for unit in units:
        item = delivery_items_by_unit_id[unit.pk]
        ClientReturnItem.objects.create(
            client_return=client_return,
            delivery_item=item,
            product_unit=unit,
            product=unit.product,
            notes=notes,
        )
        from_status = unit.status
        unit.status = resolution
        unit.sold_date = None
        unit.save(update_fields=("status", "sold_date"))
        if repair_record is not None:
            RepairItem.objects.create(
                repair=repair_record,
                product_unit=unit,
                product=unit.product,
            )
        create_stock_movement(
            product_unit=unit,
            movement_type=movement_type,
            from_status=from_status,
            to_status=resolution,
            reason=client_return.reason,
            notes=notes,
            performed_by=received_by,
            movement_date=client_return.return_date,
            delivery_record=item.delivery,
            repair_record=repair_record,
            client_return_record=client_return,
            reference=client_return.return_number,
        )

    return client_return


def _client_return_item_can_be_cancelled(item):
    unit = item.product_unit
    if not item.isactive or not unit or not unit.isactive:
        return False

    client_return = item.client_return
    active_item = _active_client_return_item_for_unit(unit)
    if not active_item or active_item.pk != item.pk:
        return False
    if unit.status != client_return.resolution:
        return False

    if client_return.resolution == ProductUnit.STATUS_REPAIR:
        active_repair_item = _active_repair_item_for_unit(unit)
        if not active_repair_item or active_repair_item.repair.client_return_id != client_return.pk:
            return False
        if active_repair_item.repair.status != RepairRecord.STATUS_ACTIVE:
            return False

    return True


@transaction.atomic
def cancel_client_return_record(client_return, *, cancelled_by=None, cancel_reason=""):
    client_return = ClientReturnRecord.objects.select_for_update().get(pk=client_return.pk)
    if client_return.status == ClientReturnRecord.STATUS_CANCELLED:
        return client_return

    items = list(
        client_return.items.select_for_update()
        .select_related("product_unit", "delivery_item", "delivery_item__delivery")
        .filter(isactive=True)
    )
    blocked_units = [
        item.product_unit.serial_number
        for item in items
        if not _client_return_item_can_be_cancelled(item)
    ]
    if blocked_units:
        raise ValidationError(
            "Cannot cancel client return because these stock units are no longer untouched: "
            + ", ".join(sorted(blocked_units))
        )

    linked_repair = (
        RepairRecord.objects.select_for_update()
        .filter(client_return=client_return, status=RepairRecord.STATUS_ACTIVE)
        .first()
    )

    client_return.status = ClientReturnRecord.STATUS_CANCELLED
    client_return.cancel_reason = (cancel_reason or "").strip()
    client_return.cancelled_at = timezone.now()
    client_return.cancelled_by = cancelled_by
    client_return.save(
        update_fields=("status", "cancel_reason", "cancelled_at", "cancelled_by")
    )

    for item in items:
        item.isactive = False
        item.save(update_fields=("isactive",))

    if linked_repair is not None:
        linked_repair.status = RepairRecord.STATUS_CANCELLED
        linked_repair.save(update_fields=("status",))
        linked_repair.items.filter(isactive=True).update(isactive=False)

    for item in items:
        unit = item.product_unit
        from_status = unit.status
        delivery = item.delivery_item.delivery if item.delivery_item else None
        unit.status = ProductUnit.STATUS_SOLD
        unit.sold_date = delivery.delivery_date if delivery else timezone.localdate()
        unit.save(update_fields=("status", "sold_date"))
        create_stock_movement(
            product_unit=unit,
            movement_type=StockMovement.TYPE_CLIENT_RETURN_CANCELLED,
            from_status=from_status,
            to_status=ProductUnit.STATUS_SOLD,
            reason=client_return.cancel_reason,
            notes=client_return.cancel_reason,
            performed_by=cancelled_by,
            movement_date=timezone.localdate(),
            delivery_record=delivery,
            client_return_record=client_return,
            reference=client_return.return_number,
        )

    return client_return


@transaction.atomic
def update_client_return_record_header(
    client_return,
    *,
    return_date=None,
    received_from=None,
    reason=None,
    notes=None,
    changed_by=None,
):
    if client_return.status == ClientReturnRecord.STATUS_CANCELLED:
        raise ValidationError("Cancelled client return records cannot be edited.")

    before = _snapshot(client_return, CLIENT_RETURN_HISTORY_FIELDS)

    if received_from is not None:
        client_return.received_from = received_from.strip()
    if return_date is not None:
        client_return.return_date = return_date
    if reason is not None:
        client_return.reason = reason.strip()
    if notes is not None:
        client_return.notes = notes
    client_return.save(
        update_fields=(
            "received_from",
            "return_date",
            "reason",
            "notes",
        )
    )
    log_record_changes(
        "client_return",
        client_return,
        client_return.return_number,
        before,
        _snapshot(client_return, CLIENT_RETURN_HISTORY_FIELDS),
        changed_by,
    )

    return client_return


def _active_reservation_item_for_unit(unit):
    return unit.reservation_items.filter(isactive=True).first()


@transaction.atomic
def create_reservation_record(
    *,
    unit_ids,
    reserved_for_type,
    reserved_for_client=None,
    reserved_for_supplier=None,
    reserved_for_internal=None,
    internal_name_input="",
    internal_kind_input="",
    client_name_input="",
    supplier_name_input="",
    reason="",
    notes="",
    reserved_by=None,
):
    unique_ids = list(dict.fromkeys(unit_ids or []))
    if not unique_ids:
        raise ValidationError("At least one stock unit is required.")

    party_type, party_client, party_supplier, party_internal, party_name = (
        _resolve_reservation_party(
            party_type=reserved_for_type,
            client=reserved_for_client,
            supplier=reserved_for_supplier,
            internal=reserved_for_internal,
            internal_name_input=internal_name_input,
            internal_kind_input=internal_kind_input,
            client_name_input=client_name_input,
            supplier_name_input=supplier_name_input,
        )
    )

    units = list(
        ProductUnit.objects.select_for_update()
        .select_related("product")
        .filter(pk__in=unique_ids)
        .order_by("product__descript", "serial_number")
    )
    units_by_id = {unit.pk: unit for unit in units}
    missing_ids = [unit_id for unit_id in unique_ids if unit_id not in units_by_id]
    if missing_ids:
        raise ValidationError("One or more stock units were not found.")

    unavailable_units = [
        unit.serial_number
        for unit in units
        if not unit.isactive or unit.status != ProductUnit.STATUS_AVAILABLE
    ]
    if unavailable_units:
        raise ValidationError(
            "Only active available stock units can be reserved: "
            + ", ".join(sorted(unavailable_units))
        )

    reservation = ReservationRecord.objects.create(
        reserved_for=party_name,
        reserved_for_type=party_type,
        reserved_for_client=party_client,
        reserved_for_supplier=party_supplier,
        reserved_for_internal=party_internal,
        reason=(reason or "").strip(),
        notes=notes,
        reserved_by=reserved_by,
    )

    for unit in units:
        from_status = unit.status
        ReservationItem.objects.create(
            reservation=reservation,
            product_unit=unit,
            product=unit.product,
        )
        unit.status = ProductUnit.STATUS_RESERVED
        unit.save(update_fields=("status", "sold_date"))
        create_stock_movement(
            product_unit=unit,
            movement_type=StockMovement.TYPE_RESERVED,
            from_status=from_status,
            to_status=ProductUnit.STATUS_RESERVED,
            reason=reservation.reason,
            notes=notes,
            performed_by=reserved_by,
            movement_date=timezone.localdate(),
            reservation_record=reservation,
            reference=reservation.reservation_number,
        )

    return reservation


@transaction.atomic
def update_reservation_record_header(
    reservation,
    *,
    reserved_for_type=None,
    reserved_for_client=None,
    reserved_for_supplier=None,
    reserved_for_internal=None,
    internal_name_input="",
    internal_kind_input="",
    client_name_input="",
    supplier_name_input="",
    reason=None,
    notes=None,
    changed_by=None,
):
    if reservation.status != ReservationRecord.STATUS_ACTIVE:
        raise ValidationError("Only active reservation records can be edited.")

    before = _snapshot(reservation, RESERVATION_HISTORY_FIELDS)

    if reserved_for_type is not None:
        party_type, party_client, party_supplier, party_internal, party_name = (
            _resolve_reservation_party(
                party_type=reserved_for_type,
                client=reserved_for_client,
                supplier=reserved_for_supplier,
                internal=reserved_for_internal,
                internal_name_input=internal_name_input,
                internal_kind_input=internal_kind_input,
                client_name_input=client_name_input,
                supplier_name_input=supplier_name_input,
            )
        )
        party_changed = (
            party_type != reservation.reserved_for_type
            or party_client != reservation.reserved_for_client
            or party_supplier != reservation.reserved_for_supplier
            or party_internal != reservation.reserved_for_internal
        )
        if party_changed:
            linked = _client_requests_for_reservation(reservation)
            if linked:
                numbers = ", ".join(request.request_number for request in linked)
                raise ValidationError(
                    f"This reservation is linked to client request {numbers}, so its client "
                    "cannot be changed. Release it, or cancel the request."
                )
        reservation.reserved_for = party_name
        reservation.reserved_for_type = party_type
        reservation.reserved_for_client = party_client
        reservation.reserved_for_supplier = party_supplier
        reservation.reserved_for_internal = party_internal
    if reason is not None:
        reservation.reason = reason.strip()
    if notes is not None:
        reservation.notes = notes
    reservation.save(
        update_fields=(
            "reserved_for",
            "reserved_for_type",
            "reserved_for_client",
            "reserved_for_supplier",
            "reserved_for_internal",
            "reason",
            "notes",
        )
    )
    log_record_changes(
        "reservation",
        reservation,
        reservation.reservation_number,
        before,
        _snapshot(reservation, RESERVATION_HISTORY_FIELDS),
        changed_by,
    )
    return reservation


def _reservation_item_can_be_released(item):
    unit = item.product_unit
    if not item.isactive or not unit:
        return False
    active_item = _active_reservation_item_for_unit(unit)
    return (
        unit.isactive
        and unit.status == ProductUnit.STATUS_RESERVED
        and active_item
        and active_item.pk == item.pk
    )


@transaction.atomic
def release_reservation_record(
    reservation,
    *,
    released_by=None,
    release_reason="",
    cancel=False,
    released_date=None,
):
    reservation = ReservationRecord.objects.select_for_update().get(pk=reservation.pk)
    if reservation.status != ReservationRecord.STATUS_ACTIVE:
        raise ValidationError("Only active reservation records can be released.")

    items = list(
        reservation.items.select_for_update()
        .select_related("product_unit", "product")
        .filter()
        .order_by("product__descript", "product_unit__serial_number")
    )
    blocked_units = [
        item.product_unit.serial_number
        for item in items
        if not _reservation_item_can_be_released(item)
    ]
    if blocked_units:
        raise ValidationError(
            "Cannot release reservation because these stock units are no longer untouched reserved units: "
            + ", ".join(sorted(blocked_units))
        )

    reservation.status = (
        ReservationRecord.STATUS_CANCELLED if cancel else ReservationRecord.STATUS_RELEASED
    )
    reservation.release_reason = (release_reason or "").strip()
    reservation.released_at = timezone.now()
    reservation.released_by = released_by
    reservation.save(
        update_fields=(
            "status",
            "release_reason",
            "released_at",
            "released_by",
        )
    )

    for item in items:
        if item.isactive:
            item.isactive = False
            item.save(update_fields=("isactive",))

    for item in items:
        unit = item.product_unit
        from_status = unit.status
        unit.status = ProductUnit.STATUS_AVAILABLE
        unit.save(update_fields=("status", "sold_date"))
        create_stock_movement(
            product_unit=unit,
            movement_type=StockMovement.TYPE_RESERVATION_RELEASED,
            from_status=from_status,
            to_status=ProductUnit.STATUS_AVAILABLE,
            reason=reservation.release_reason,
            notes=reservation.release_reason,
            performed_by=released_by,
            movement_date=released_date or timezone.localdate(),
            reservation_record=reservation,
            reference=reservation.reservation_number,
        )

    for client_request in _client_requests_for_reservation(reservation):
        _log_client_request_event(
            client_request,
            "Reservation released",
            f"{reservation.reservation_number}: {reservation.release_reason}".rstrip(": "),
            released_by,
        )
        sync_client_request(client_request, changed_by=released_by)

    return reservation


def _active_issue_item_for_unit(unit):
    return unit.issue_items.filter(isactive=True).first()


@transaction.atomic
def create_issue_record(
    *,
    unit_ids,
    assigned_to=None,
    assigned_to_name_input="",
    assigned_to_kind_input="",
    reason="",
    issue_date=None,
    expected_return_date=None,
    notes="",
    issued_by=None,
    from_reservation=None,
):
    unique_ids = list(dict.fromkeys(unit_ids or []))
    if not unique_ids:
        raise ValidationError("At least one stock unit is required.")

    # Assigning a reservation held for an employee: it is released and its units
    # assigned in this same transaction. Client reservations are delivered instead.
    reservation = None
    if from_reservation is not None:
        reservation = ReservationRecord.objects.select_for_update().get(
            pk=from_reservation.pk
        )
        if reservation.status != ReservationRecord.STATUS_ACTIVE:
            raise ValidationError("Only active reservations can be assigned.")
        if reservation.reserved_for_type != ReservationRecord.TYPE_INTERNAL:
            raise ValidationError(
                "Only reservations for an employee can be assigned. Client reservations are delivered."
            )
        reserved_ids = set(
            reservation.items.filter(isactive=True).values_list("product_unit_id", flat=True)
        )
        if set(unique_ids) != reserved_ids:
            raise ValidationError(
                "An assignment from a reservation must include all of that reservation's units."
            )
        issue_date = issue_date or timezone.localdate()
        # An earlier date would put the assignment before the reservation in the history.
        if issue_date < timezone.localtime(reservation.reserved_at).date():
            raise ValidationError("Assignment date cannot be before the reservation date.")
        if assigned_to is None and not (assigned_to_name_input or "").strip():
            assigned_to = reservation.reserved_for_internal

    assignee = _resolve_internal_party(
        assigned_to, assigned_to_name_input, assigned_to_kind_input
    )
    if assignee is None:
        raise ValidationError("Choose the employee or department this assignment is for.")
    if (
        expected_return_date
        and issue_date
        and expected_return_date < issue_date
    ):
        raise ValidationError("Expected return date cannot be before the assignment date.")

    if reservation is not None:
        release_reservation_record(
            reservation,
            released_by=issued_by,
            release_reason=f"Assigned to {assignee.name}",
            released_date=issue_date,
        )

    units = list(
        ProductUnit.objects.select_for_update()
        .select_related("product")
        .filter(pk__in=unique_ids)
        .order_by("product__descript", "serial_number")
    )
    units_by_id = {unit.pk: unit for unit in units}
    missing_ids = [unit_id for unit_id in unique_ids if unit_id not in units_by_id]
    if missing_ids:
        raise ValidationError("One or more stock units were not found.")

    unavailable_units = [
        unit.serial_number
        for unit in units
        if not unit.isactive or unit.status != ProductUnit.STATUS_AVAILABLE
    ]
    if unavailable_units:
        raise ValidationError(
            "Only active available stock units can be issued: "
            + ", ".join(sorted(unavailable_units))
        )

    issue = IssueRecord.objects.create(
        issued_to=assignee.name,
        assigned_to=assignee,
        reason=(reason or "").strip(),
        issue_date=issue_date or timezone.localdate(),
        expected_return_date=expected_return_date,
        notes=notes,
        issued_by=issued_by,
        from_reservation=reservation,
    )

    for unit in units:
        from_status = unit.status
        IssueItem.objects.create(
            issue=issue,
            product_unit=unit,
            product=unit.product,
        )
        unit.status = ProductUnit.STATUS_ISSUED
        unit.save(update_fields=("status", "sold_date"))
        create_stock_movement(
            product_unit=unit,
            movement_type=StockMovement.TYPE_ISSUED,
            from_status=from_status,
            to_status=ProductUnit.STATUS_ISSUED,
            reason=issue.reason,
            notes=notes,
            performed_by=issued_by,
            movement_date=issue.issue_date,
            issue_record=issue,
            reference=issue.issue_number,
        )

    return issue


@transaction.atomic
def update_issue_record_header(
    issue,
    *,
    assigned_to=None,
    assigned_to_name_input="",
    assigned_to_kind_input="",
    reason=None,
    issue_date=None,
    expected_return_date=_UNSET,
    notes=None,
    changed_by=None,
):
    if issue.status != IssueRecord.STATUS_ACTIVE:
        raise ValidationError("Only active issue records can be edited.")

    before = _snapshot(issue, ISSUE_HISTORY_FIELDS)

    assignee = _resolve_internal_party(
        assigned_to, assigned_to_name_input, assigned_to_kind_input
    )
    if assignee is not None:
        issue.issued_to = assignee.name
        issue.assigned_to = assignee
    if reason is not None:
        issue.reason = reason.strip()
    if issue_date is not None:
        issue.issue_date = issue_date
    if expected_return_date is not _UNSET:
        issue.expected_return_date = expected_return_date
    if (
        issue.expected_return_date
        and issue.issue_date
        and issue.expected_return_date < issue.issue_date
    ):
        raise ValidationError("Expected return date cannot be before the assignment date.")
    if notes is not None:
        issue.notes = notes
    issue.save(
        update_fields=(
            "issued_to",
            "assigned_to",
            "reason",
            "issue_date",
            "expected_return_date",
            "notes",
        )
    )
    log_record_changes(
        "issue",
        issue,
        issue.issue_number,
        before,
        _snapshot(issue, ISSUE_HISTORY_FIELDS),
        changed_by,
    )

    return issue


def _issue_item_can_be_returned(item):
    unit = item.product_unit
    if not item.isactive or not unit:
        return False
    active_item = _active_issue_item_for_unit(unit)
    return (
        unit.isactive
        and unit.status == ProductUnit.STATUS_ISSUED
        and active_item
        and active_item.pk == item.pk
    )


@transaction.atomic
def return_issue_record(
    issue,
    *,
    returned_by=None,
    return_reason="",
    returned_date=None,
):
    issue = IssueRecord.objects.select_for_update().get(pk=issue.pk)
    if issue.status != IssueRecord.STATUS_ACTIVE:
        raise ValidationError("Only active issue records can be returned.")

    items = list(
        issue.items.select_for_update()
        .select_related("product_unit", "product")
        .filter()
        .order_by("product__descript", "product_unit__serial_number")
    )
    blocked_units = [
        item.product_unit.serial_number
        for item in items
        if not _issue_item_can_be_returned(item)
    ]
    if blocked_units:
        raise ValidationError(
            "Cannot return issue because these stock units are no longer untouched issued units: "
            + ", ".join(sorted(blocked_units))
        )

    issue.status = IssueRecord.STATUS_RETURNED
    issue.return_reason = (return_reason or "").strip()
    issue.returned_date = returned_date or timezone.localdate()
    issue.returned_at = timezone.now()
    issue.returned_by = returned_by
    issue.save(
        update_fields=(
            "status",
            "return_reason",
            "returned_date",
            "returned_at",
            "returned_by",
        )
    )

    for item in items:
        if item.isactive:
            item.isactive = False
            item.save(update_fields=("isactive",))

    for item in items:
        unit = item.product_unit
        from_status = unit.status
        unit.status = ProductUnit.STATUS_AVAILABLE
        unit.save(update_fields=("status", "sold_date"))
        create_stock_movement(
            product_unit=unit,
            movement_type=StockMovement.TYPE_ISSUE_RETURNED,
            from_status=from_status,
            to_status=ProductUnit.STATUS_AVAILABLE,
            reason=issue.return_reason,
            notes=issue.return_reason,
            performed_by=returned_by,
            movement_date=issue.returned_date,
            issue_record=issue,
            reference=issue.issue_number,
        )

    return issue


def _active_repair_item_for_unit(unit):
    return unit.repair_items.filter(isactive=True).first()


def _create_client_owned_units(client_items, client):
    """Create the units for items a client brought in that were never in the
    system (sold before it was used). They are born in Repair, owned by the
    client, and counted nowhere in our stock."""
    if not client_items:
        raise ValidationError("Enter at least one item: its product and serial number.")

    seen = set()
    units = []
    for entry in client_items:
        product = entry.get("product")
        serial = (entry.get("serial_number") or "").strip()
        if product is None:
            raise ValidationError("Choose the product for every item.")
        if not serial:
            raise ValidationError("Enter the serial number for every item.")
        if serial.lower() in seen:
            raise ValidationError(f"Serial number {serial} is entered twice.")
        seen.add(serial.lower())

        existing = ProductUnit.objects.filter(serial_number__iexact=serial).first()
        if existing is not None:
            hint = (
                " Use Create Client Return for it."
                if existing.status == ProductUnit.STATUS_SOLD
                else ""
            )
            raise ValidationError(
                f"Serial number {serial} is already in the system "
                f"({existing.get_status_display()}).{hint}"
            )

        units.append(
            ProductUnit.objects.create(
                product=product,
                serial_number=serial,
                status=ProductUnit.STATUS_REPAIR,
                owner_client=client,
            )
        )
    return units


@transaction.atomic
def create_repair_record(
    *,
    unit_ids=None,
    client_items=None,
    repair_reason,
    vendor=None,
    vendor_name_input="",
    source=RepairRecord.SOURCE_INTERNAL_STOCK,
    source_client=None,
    source_client_name_input="",
    source_internal=None,
    source_internal_name_input="",
    source_internal_kind_input="",
    repair_date=None,
    notes="",
    sent_by=None,
):
    is_client_item = source == RepairRecord.SOURCE_CLIENT_ITEM
    if is_client_item and unit_ids:
        raise ValidationError(
            "A client's item is entered by product and serial number, not picked from stock."
        )
    if not is_client_item and client_items:
        raise ValidationError(
            "Items can only be entered by serial number when the source is the client's item."
        )

    unique_ids = list(dict.fromkeys(unit_ids or []))
    if not is_client_item and not unique_ids:
        raise ValidationError("At least one stock unit is required.")
    vendor = _resolve_supplier(vendor, vendor_name_input)
    if vendor is None:
        raise ValidationError("Supplier is required.")

    source, source_client, source_internal = _resolve_repair_source(
        source=source,
        source_client=source_client,
        source_client_name_input=source_client_name_input,
        source_internal=source_internal,
        source_internal_name_input=source_internal_name_input,
        source_internal_kind_input=source_internal_kind_input,
    )

    new_client_unit_ids = set()
    if is_client_item:
        units = _create_client_owned_units(client_items, source_client)
        new_client_unit_ids = {unit.pk for unit in units}
    else:
        units = list(
            ProductUnit.objects.select_for_update()
            .select_related("product")
            .filter(pk__in=unique_ids)
            .order_by("product__descript", "serial_number")
        )
        units_by_id = {unit.pk: unit for unit in units}
        missing_ids = [unit_id for unit_id in unique_ids if unit_id not in units_by_id]
        if missing_ids:
            raise ValidationError("One or more stock units were not found.")

        unavailable_units = [
            unit.serial_number
            for unit in units
            if not unit.isactive or unit.status != ProductUnit.STATUS_AVAILABLE
        ]
        if unavailable_units:
            raise ValidationError(
                "Only active available stock units can be sent to repair: "
                + ", ".join(sorted(unavailable_units))
            )

    repair = RepairRecord.objects.create(
        repair_reason=(repair_reason or "").strip(),
        vendor=vendor,
        source=source,
        source_client=source_client,
        source_internal=source_internal,
        repair_date=repair_date or timezone.localdate(),
        notes=notes,
        sent_by=sent_by,
    )

    for unit in units:
        is_new_client_unit = unit.pk in new_client_unit_ids
        from_status = "" if is_new_client_unit else unit.status
        RepairItem.objects.create(
            repair=repair,
            product_unit=unit,
            product=unit.product,
        )
        if not is_new_client_unit:
            unit.status = ProductUnit.STATUS_REPAIR
            unit.save(update_fields=("status", "sold_date"))
        create_stock_movement(
            product_unit=unit,
            movement_type=(
                StockMovement.TYPE_CLIENT_ITEM_RECEIVED
                if is_new_client_unit
                else StockMovement.TYPE_SENT_TO_REPAIR
            ),
            from_status=from_status,
            to_status=ProductUnit.STATUS_REPAIR,
            reason=repair.repair_reason,
            notes=notes,
            performed_by=sent_by,
            movement_date=repair.repair_date,
            repair_record=repair,
            reference=repair.repair_number,
        )

    return repair


@transaction.atomic
def update_repair_record_header(
    repair,
    *,
    repair_reason=None,
    vendor=None,
    vendor_name_input="",
    repair_date=None,
    notes=None,
    changed_by=None,
):
    if repair.status != RepairRecord.STATUS_ACTIVE:
        raise ValidationError("Only active repair records can be edited.")

    before = _snapshot(repair, REPAIR_HISTORY_FIELDS)
    vendor = _resolve_supplier(vendor, vendor_name_input)
    if repair_reason is not None:
        repair.repair_reason = repair_reason.strip()
    if vendor is not None:
        repair.vendor = vendor
    if repair_date is not None:
        repair.repair_date = repair_date
    if notes is not None:
        repair.notes = notes
    repair.save(update_fields=("repair_reason", "vendor", "repair_date", "notes"))
    log_record_changes(
        "repair",
        repair,
        repair.repair_number,
        before,
        _snapshot(repair, REPAIR_HISTORY_FIELDS),
        changed_by,
    )

    return repair


def _repair_item_can_be_resolved(item):
    unit = item.product_unit
    if not item.isactive or not unit:
        return False
    active_item = _active_repair_item_for_unit(unit)
    return (
        unit.isactive
        and unit.status == ProductUnit.STATUS_REPAIR
        and active_item
        and active_item.pk == item.pk
    )


@transaction.atomic
def resolve_repair_record(
    repair,
    *,
    resolution,
    resolved_by=None,
    resolution_notes="",
    resolved_date=None,
):
    repair = RepairRecord.objects.select_for_update().get(pk=repair.pk)
    if repair.status != RepairRecord.STATUS_ACTIVE:
        raise ValidationError("Only active repair records can be resolved.")
    if resolution not in (
        ProductUnit.STATUS_AVAILABLE,
        ProductUnit.STATUS_INACTIVE,
        ProductUnit.STATUS_SOLD,
    ):
        raise ValidationError("Repair resolution must be available, inactive, or returned to client.")
    if (
        resolution != ProductUnit.STATUS_SOLD
        and repair.items.filter(product_unit__owner_client__isnull=False).exists()
    ):
        raise ValidationError(
            "This item belongs to the client, so the repair can only be closed as Returned to Client."
        )
    if (
        resolution == ProductUnit.STATUS_SOLD
        and repair.source != RepairRecord.SOURCE_CLIENT_ITEM
        and (
            not repair.client_return_id
            or repair.client_return.status == ClientReturnRecord.STATUS_CANCELLED
        )
    ):
        raise ValidationError(
            "Returned to Client is only available for repairs created from a client return "
            "or for a client's own item."
        )

    return_client = None
    if resolution == ProductUnit.STATUS_SOLD:
        return_client = repair.source_client or (
            repair.client_return.client if repair.client_return_id else None
        )
        if return_client is None:
            raise ValidationError(
                "This repair has no client to return the units to. Fix the client first."
            )

    items = list(
        repair.items.select_for_update()
        .select_related("product_unit", "product")
        .filter()
        .order_by("product__descript", "product_unit__serial_number")
    )
    blocked_units = [
        item.product_unit.serial_number
        for item in items
        if not _repair_item_can_be_resolved(item)
    ]
    if blocked_units:
        raise ValidationError(
            "Cannot resolve repair because these stock units are no longer untouched repair units: "
            + ", ".join(sorted(blocked_units))
        )

    repair.status = RepairRecord.STATUS_RESOLVED
    repair.resolution = resolution
    repair.resolution_notes = (resolution_notes or "").strip()
    repair.resolved_date = resolved_date or timezone.localdate()
    repair.resolved_at = timezone.now()
    repair.resolved_by = resolved_by
    repair.save(
        update_fields=(
            "status",
            "resolution",
            "resolution_notes",
            "resolved_date",
            "resolved_at",
            "resolved_by",
        )
    )

    for item in items:
        if item.isactive:
            item.isactive = False
            item.resolution_notes = repair.resolution_notes
            item.save(update_fields=("isactive", "resolution_notes"))

    if resolution == ProductUnit.STATUS_AVAILABLE:
        movement_type = StockMovement.TYPE_REPAIR_RESOLVED
    elif resolution == ProductUnit.STATUS_SOLD:
        movement_type = StockMovement.TYPE_REPAIR_RETURNED_TO_CLIENT
    else:
        movement_type = StockMovement.TYPE_REPAIR_DEACTIVATED

    # "Returned to Client": the units go straight back to the client without
    # passing through Available. A zero-value, flagged delivery records it so the
    # history shows the unit going back out, linked to this repair.
    warranty_delivery = None
    if resolution == ProductUnit.STATUS_SOLD:
        warranty_delivery = DeliveryRecord.objects.create(
            client=return_client,
            customer_name=return_client.name,
            delivery_date=repair.resolved_date,
            notes=f"Warranty return after repair {repair.repair_number}",
            status=DeliveryRecord.STATUS_COMPLETED,
            is_warranty_return=True,
            from_repair=repair,
            created_by=resolved_by,
        )

    for item in items:
        unit = item.product_unit
        from_status = unit.status
        unit.status = resolution
        if resolution == ProductUnit.STATUS_INACTIVE:
            unit.isactive = False
        elif warranty_delivery is not None:
            unit.sold_date = warranty_delivery.delivery_date
            DeliveryItem.objects.create(
                delivery=warranty_delivery,
                product_unit=unit,
                product=unit.product,
                sale_price=0,
            )
        unit.save(update_fields=("status", "isactive", "sold_date"))
        create_stock_movement(
            product_unit=unit,
            movement_type=movement_type,
            from_status=from_status,
            to_status=resolution,
            reason=repair.resolution_notes,
            notes=repair.resolution_notes,
            performed_by=resolved_by,
            movement_date=repair.resolved_date,
            repair_record=repair,
            delivery_record=warranty_delivery,
            reference=repair.repair_number,
        )

    return repair


@transaction.atomic
def create_removal_record(
    *,
    unit_ids,
    reason,
    removal_date=None,
    notes="",
    removed_by=None,
):
    unique_ids = list(dict.fromkeys(unit_ids or []))
    if not unique_ids:
        raise ValidationError("At least one stock unit is required.")

    units = list(
        ProductUnit.objects.select_for_update()
        .select_related("product")
        .filter(pk__in=unique_ids)
        .order_by("product__descript", "serial_number")
    )
    units_by_id = {unit.pk: unit for unit in units}
    missing_ids = [unit_id for unit_id in unique_ids if unit_id not in units_by_id]
    if missing_ids:
        raise ValidationError("One or more stock units were not found.")

    # Sold units have their own lifecycle via Client Return; already-removed
    # units can't be removed again. Every other status (available, reserved,
    # issued, repair) is eligible -- unlike the other five workflows, this one
    # isn't restricted to "available" only, since a unit can turn out lost,
    # stolen, or damaged beyond repair while reserved, issued, or in repair.
    client_owned = [unit.serial_number for unit in units if unit.owner_client_id]
    if client_owned:
        raise ValidationError(
            "These items belong to a client and cannot be removed from inventory: "
            + ", ".join(sorted(client_owned))
        )
    ineligible_units = [
        unit.serial_number
        for unit in units
        if not unit.isactive
        or unit.status in (ProductUnit.STATUS_SOLD, ProductUnit.STATUS_REMOVED)
    ]
    if ineligible_units:
        raise ValidationError(
            "Sold or already-removed stock units cannot be removed: "
            + ", ".join(sorted(ineligible_units))
        )

    removal = RemovalRecord.objects.create(
        reason=reason,
        removal_date=removal_date or timezone.localdate(),
        notes=notes,
        removed_by=removed_by,
    )

    for unit in units:
        from_status = unit.status
        RemovalItem.objects.create(
            removal=removal,
            product_unit=unit,
            product=unit.product,
        )
        unit.status = ProductUnit.STATUS_REMOVED
        unit.save(update_fields=("status",))
        create_stock_movement(
            product_unit=unit,
            movement_type=StockMovement.TYPE_REMOVED,
            from_status=from_status,
            to_status=ProductUnit.STATUS_REMOVED,
            reason=removal.get_reason_display(),
            notes=notes,
            performed_by=removed_by,
            movement_date=removal.removal_date,
            removal_record=removal,
            reference=removal.removal_number,
        )

    return removal


def _unit_has_delivery(unit):
    return unit.delivery_items.exists()


def _unit_can_be_corrected(unit):
    return (
        unit.isactive
        and unit.status == ProductUnit.STATUS_AVAILABLE
        and not _unit_has_delivery(unit)
    )


def _delivery_unit_can_be_corrected(item):
    unit = item.product_unit
    if not item.isactive or not unit:
        return False
    current_delivery_item = _latest_delivery_item_for_unit(unit)
    if current_delivery_item is None:
        return False
    return (
        unit.isactive
        and unit.status == ProductUnit.STATUS_SOLD
        and current_delivery_item.pk == item.pk
    )


@transaction.atomic
def update_receiving_record_header(
    receiving,
    *,
    supplier=None,
    po_number=None,
    supplier_invoice_number=None,
    received_date=None,
    notes=None,
    items=None,
    changed_by=None,
):
    if receiving.status == ReceivingRecord.STATUS_CANCELLED:
        raise ValidationError("Cancelled receiving records cannot be edited.")

    before = _snapshot(receiving, RECEIVING_HISTORY_FIELDS)
    if supplier is not None:
        receiving.supplier = supplier
    if po_number is not None:
        receiving.po_number = po_number.strip()
    if supplier_invoice_number is not None:
        receiving.supplier_invoice_number = supplier_invoice_number.strip()
    if received_date is not None:
        receiving.received_date = received_date
    if notes is not None:
        receiving.notes = notes
    receiving.save(
        update_fields=(
            "supplier",
            "po_number",
            "supplier_invoice_number",
            "received_date",
            "notes",
        )
    )
    log_record_changes(
        "receiving",
        receiving,
        receiving.receiving_number,
        before,
        _snapshot(receiving, RECEIVING_HISTORY_FIELDS),
        changed_by,
    )

    for item_data in items or []:
        item_id = item_data.get("id")
        if not item_id:
            continue
        try:
            item = receiving.items.select_related("product_unit").get(pk=item_id)
        except ReceivingItem.DoesNotExist:
            continue

        line = item.product_unit.serial_number if item.product_unit_id else str(item.product)
        line_fields = (("cost", f"Line cost ({line})"), ("notes", f"Line notes ({line})"))
        line_before = _snapshot(item, line_fields)
        update_fields = []
        if "cost" in item_data:
            item.cost = item_data["cost"]
            update_fields.append("cost")
        if "notes" in item_data:
            item.notes = item_data["notes"]
            update_fields.append("notes")
        if update_fields:
            item.save(update_fields=update_fields)
            log_record_changes(
                "receiving",
                receiving,
                receiving.receiving_number,
                line_before,
                _snapshot(item, line_fields),
                changed_by,
            )

    for item in receiving.items.select_related("product_unit"):
        unit = item.product_unit
        if unit and _unit_can_be_corrected(unit):
            unit.supplier = receiving.supplier
            unit.purchase_date = receiving.received_date
            unit.cost = item.cost
            unit.save(update_fields=("supplier", "purchase_date", "cost"))

    return receiving


@transaction.atomic
def cancel_receiving_record(receiving, *, cancelled_by=None, cancel_reason=""):
    if receiving.status == ReceivingRecord.STATUS_CANCELLED:
        return receiving

    items = list(receiving.items.select_related("product_unit"))
    linked_units = [item.product_unit for item in items if item.product_unit_id]
    blocked_units = [
        unit.serial_number
        for unit in linked_units
        if not _unit_can_be_corrected(unit)
    ]
    if blocked_units:
        raise ValidationError(
            "Cannot cancel receiving record because these stock units are already used: "
            + ", ".join(sorted(blocked_units))
        )

    receiving.status = ReceivingRecord.STATUS_CANCELLED
    receiving.isactive = False
    receiving.cancel_reason = (cancel_reason or "").strip()
    receiving.cancelled_at = timezone.now()
    receiving.cancelled_by = cancelled_by
    receiving.save(
        update_fields=(
            "status",
            "isactive",
            "cancel_reason",
            "cancelled_at",
            "cancelled_by",
        )
    )

    for item in items:
        if item.isactive:
            item.isactive = False
            item.save(update_fields=("isactive",))

    for unit in linked_units:
        from_status = unit.status
        unit.status = ProductUnit.STATUS_INACTIVE
        unit.isactive = False
        unit.save(update_fields=("status", "isactive", "sold_date"))
        create_stock_movement(
            product_unit=unit,
            movement_type=StockMovement.TYPE_RECEIVING_CANCELLED,
            from_status=from_status,
            to_status=ProductUnit.STATUS_INACTIVE,
            reason=receiving.cancel_reason,
            notes=receiving.cancel_reason,
            performed_by=cancelled_by,
            movement_date=timezone.localdate(),
            receiving_record=receiving,
            reference=receiving.receiving_number,
        )

    for client_request in (
        ClientRequest.objects.filter(lines__receiving_items__receiving=receiving)
        .distinct()
        .order_by("pk")
    ):
        _log_client_request_event(
            client_request,
            "Receiving cancelled",
            f"{receiving.receiving_number}: {receiving.cancel_reason}".rstrip(": "),
            cancelled_by,
        )
        sync_client_request(client_request, changed_by=cancelled_by)

    return receiving


@transaction.atomic
def update_delivery_record_header(
    delivery,
    *,
    client=None,
    client_name_input="",
    customer_name=None,
    receiver_name=None,
    invoice_number=None,
    delivery_date=None,
    notes=None,
    items=None,
    changed_by=None,
):
    if delivery.status == DeliveryRecord.STATUS_CANCELLED:
        raise ValidationError("Cancelled delivery records cannot be edited.")

    # The client shown everywhere is the linked Client, so a correction changes
    # the link (and keeps the name snapshot in step), never only the snapshot.
    if client is None and (client_name_input or "").strip():
        client, _created = Client.objects.get_or_create(name=client_name_input.strip())
    if (
        client is None
        and customer_name is not None
        and customer_name.strip()
        and customer_name.strip() != delivery.customer_name
    ):
        # Old callers sending only a changed name: find or create that client.
        client, _created = Client.objects.get_or_create(name=customer_name.strip())

    def _snap():
        values = _snapshot(delivery, DELIVERY_HISTORY_FIELDS)
        # One "Client" row, from the linked client when there is one.
        if delivery.client_id:
            values["Client"] = delivery.client.name
        return values

    before = _snap()

    item_rows = list(delivery.items.select_related("product_unit"))
    # The edit form always sends the date; only an actual change is a date correction.
    if delivery_date == delivery.delivery_date:
        delivery_date = None
    if delivery_date is not None:
        blocked_units = [
            item.product_unit.serial_number
            for item in item_rows
            if not _delivery_unit_can_be_corrected(item)
        ]
        if blocked_units:
            raise ValidationError(
                "Cannot change delivery date because these stock units are no longer untouched sold units: "
                + ", ".join(sorted(blocked_units))
            )

    client_changed = client is not None and client.pk != delivery.client_id
    if client is not None:
        delivery.client = client
        delivery.customer_name = client.name
    elif customer_name is not None:
        delivery.customer_name = customer_name.strip()
    if receiver_name is not None:
        delivery.receiver_name = receiver_name.strip()
    if invoice_number is not None:
        delivery.invoice_number = invoice_number.strip()
    if delivery_date is not None:
        delivery.delivery_date = delivery_date
    if notes is not None:
        delivery.notes = notes
    delivery.save(
        update_fields=(
            "client",
            "customer_name",
            "receiver_name",
            "invoice_number",
            "delivery_date",
            "notes",
        )
    )
    log_record_changes(
        "delivery",
        delivery,
        delivery.delivery_number,
        before,
        _snap(),
        changed_by,
    )

    for item_data in items or []:
        item_id = item_data.get("id")
        if not item_id:
            continue
        try:
            item = delivery.items.select_related("product_unit").get(pk=item_id)
        except DeliveryItem.DoesNotExist:
            continue
        if "notes" in item_data:
            line = item.product_unit.serial_number if item.product_unit_id else str(item.product)
            line_fields = (("notes", f"Line notes ({line})"),)
            line_before = _snapshot(item, line_fields)
            item.notes = item_data["notes"]
            item.save(update_fields=("notes",))
            log_record_changes(
                "delivery",
                delivery,
                delivery.delivery_number,
                line_before,
                _snapshot(item, line_fields),
                changed_by,
            )

    if delivery_date is not None:
        for item in item_rows:
            unit = item.product_unit
            if unit and _delivery_unit_can_be_corrected(item):
                unit.sold_date = delivery.delivery_date
                unit.save(update_fields=("sold_date",))

    # A delivery counts for a request only while it is to the request's client,
    # so a moved date or a changed client re-derives the linked requests.
    if (delivery_date is not None or client_changed) and delivery.from_reservation_id:
        for client_request in _client_requests_for_reservation(delivery.from_reservation):
            sync_client_request(client_request, changed_by=changed_by)

    return delivery


@transaction.atomic
def cancel_delivery_record(delivery, *, cancelled_by=None, cancel_reason=""):
    if delivery.status == DeliveryRecord.STATUS_CANCELLED:
        return delivery
    if delivery.is_warranty_return:
        raise ValidationError(
            "Warranty return deliveries cannot be cancelled; the unit was already repaired and returned to the client."
        )

    items = list(delivery.items.select_related("product_unit"))
    blocked_units = [
        item.product_unit.serial_number
        for item in items
        if not _delivery_unit_can_be_corrected(item)
    ]
    if blocked_units:
        raise ValidationError(
            "Cannot cancel delivery record because these stock units are no longer untouched sold units: "
            + ", ".join(sorted(blocked_units))
        )

    delivery.status = DeliveryRecord.STATUS_CANCELLED
    delivery.cancel_reason = (cancel_reason or "").strip()
    delivery.cancelled_at = timezone.now()
    delivery.cancelled_by = cancelled_by
    delivery.save(
        update_fields=(
            "status",
            "cancel_reason",
            "cancelled_at",
            "cancelled_by",
        )
    )

    for item in items:
        if item.isactive:
            item.isactive = False
            item.save(update_fields=("isactive",))

    for item in items:
        unit = item.product_unit
        from_status = unit.status
        unit.status = ProductUnit.STATUS_AVAILABLE
        unit.sold_date = None
        unit.save(update_fields=("status", "sold_date"))
        create_stock_movement(
            product_unit=unit,
            movement_type=StockMovement.TYPE_DELIVERY_CANCELLED,
            from_status=from_status,
            to_status=ProductUnit.STATUS_AVAILABLE,
            reason=delivery.cancel_reason,
            notes=delivery.cancel_reason,
            performed_by=cancelled_by,
            movement_date=timezone.localdate(),
            delivery_record=delivery,
            reference=delivery.delivery_number,
        )

    if delivery.from_reservation_id:
        for client_request in _client_requests_for_reservation(delivery.from_reservation):
            _log_client_request_event(
                client_request,
                "Delivery cancelled",
                f"{delivery.delivery_number}: {delivery.cancel_reason}".rstrip(": "),
                cancelled_by,
            )
            sync_client_request(client_request, changed_by=cancelled_by)

    return delivery


@transaction.atomic
def create_updater(*, number, release_date=None, notes="", created_by=None):
    updater = Updater(
        number=number,
        release_date=release_date,
        notes=notes or "",
        created_by=created_by,
    )
    updater.clean()
    updater.save()
    return updater


@transaction.atomic
def update_updater(
    updater,
    *,
    number=None,
    release_date=_UNSET,
    notes=None,
    isactive=None,
    changed_by=None,
):
    before = _snapshot(updater, UPDATER_HISTORY_FIELDS)

    if number is not None:
        updater.number = number
    if release_date is not _UNSET:
        updater.release_date = release_date
    if notes is not None:
        updater.notes = notes
    if isactive is not None:
        updater.isactive = isactive

    updater.clean()
    updater.save(update_fields=("number", "release_date", "notes", "isactive"))
    log_record_changes(
        "updater",
        updater,
        updater.number[:32],
        before,
        _snapshot(updater, UPDATER_HISTORY_FIELDS),
        changed_by,
    )
    return updater


def _resolve_upgrade_client(client, client_name_input):
    """An existing client, or one created from a typed name (the picker's inline
    "create" option), the same way a Delivery creates a new client."""
    if client is None and (client_name_input or "").strip():
        client, _created = Client.objects.get_or_create(name=client_name_input.strip())
    if client is None:
        raise ValidationError("Choose the client this upgrade was done for.")
    return client


def _validate_upgrade_state(status, upgrade_date, upgrade_time, updater):
    if status not in (
        ClientUpgradeRecord.STATUS_NEEDS_UPGRADE,
        ClientUpgradeRecord.STATUS_UPGRADED,
    ):
        raise ValidationError("Status must be needs upgrade or upgraded.")
    if status == ClientUpgradeRecord.STATUS_UPGRADED:
        if upgrade_date is None:
            raise ValidationError("Choose the date the upgrade was done.")
        if updater is None:
            raise ValidationError("Choose the updater that was used.")
    if upgrade_time is not None and upgrade_date is None:
        raise ValidationError("Choose a planned date for the planned time.")


def _check_updater_choice(updater, current_id=None):
    """Only active updaters can be newly chosen; a record keeps the one it has."""
    if updater is not None and updater.pk != current_id and not updater.isactive:
        raise ValidationError(f"Updater {updater.number} is inactive.")


# A client's upgrade to an updater counts while it is open or done; a cancelled
# record does not.
UPGRADE_COUNTED_STATUSES = (
    ClientUpgradeRecord.STATUS_NEEDS_UPGRADE,
    ClientUpgradeRecord.STATUS_UPGRADED,
)


def _check_no_duplicate_upgrade(client, updater, exclude_id=None):
    """One counted upgrade per client and updater: the rule the rollout skips by."""
    if client is None or updater is None:
        return
    existing = (
        ClientUpgradeRecord.objects.filter(
            client=client, updater=updater, status__in=UPGRADE_COUNTED_STATUSES
        )
        .exclude(pk=exclude_id)
        .order_by("pk")
        .first()
    )
    if existing:
        raise ValidationError(
            f"{client.name} already has an upgrade for updater {updater.number}: "
            f"{existing.upgrade_number} ({existing.get_status_display()}). "
            "Edit that record, or cancel it first."
        )


def _check_assignee_choice(user, current_id=None):
    """Only users the picker offers can be newly assigned; an unchanged assignee
    stays."""
    if user is None or user.pk == current_id:
        return
    if not assignable_users().filter(pk=user.pk).exists():
        raise ValidationError("Choose an active user who has finished account setup.")


@transaction.atomic
def create_client_upgrade_record(
    *,
    client=None,
    client_name_input="",
    status=ClientUpgradeRecord.STATUS_NEEDS_UPGRADE,
    updater=None,
    upgrade_date=None,
    upgrade_time=None,
    assigned_to=None,
    notes="",
    created_by=None,
):
    client = _resolve_upgrade_client(client, client_name_input)
    _check_updater_choice(updater)
    _check_assignee_choice(assigned_to)
    # The time is a plan: an upgrade that is already done has none.
    if status == ClientUpgradeRecord.STATUS_UPGRADED:
        upgrade_time = None
    _validate_upgrade_state(status, upgrade_date, upgrade_time, updater)
    _check_no_duplicate_upgrade(client, updater)

    return ClientUpgradeRecord.objects.create(
        client=client,
        client_name=client.name,
        status=status,
        upgrade_date=upgrade_date,
        upgrade_time=upgrade_time,
        updater=updater,
        assigned_to=assigned_to,
        notes=notes or "",
        created_by=created_by,
    )


@transaction.atomic
def plan_client_upgrade_rollout(updater, entries, *, created_by=None):
    """Creates one Needs Upgrade record per entry ({"client", "upgrade_date"}),
    all or nothing. A client who already has an open or completed upgrade for
    this updater is skipped; cancelled records do not count. Returns
    (created records, [{"client", "record"}] for the skipped clients)."""
    # Re-read inside the transaction: it may have been deactivated meanwhile.
    updater = Updater.objects.select_for_update().get(pk=updater.pk)
    _check_updater_choice(updater)
    if not entries:
        raise ValidationError("Choose at least one client.")
    client_ids = [entry["client"].pk for entry in entries]
    if len(client_ids) != len(set(client_ids)):
        raise ValidationError("A client is listed more than once.")
    for entry in entries:
        if not entry["client"].isactive:
            raise ValidationError(f"{entry['client'].name} is inactive.")

    existing = {}
    for record in ClientUpgradeRecord.objects.filter(
        updater=updater,
        client_id__in=client_ids,
        status__in=UPGRADE_COUNTED_STATUSES,
    ).order_by("pk"):
        existing.setdefault(record.client_id, record)

    created = []
    skipped = []
    for entry in sorted(entries, key=lambda item: item["client"].name.casefold()):
        client = entry["client"]
        if client.pk in existing:
            skipped.append({"client": client, "record": existing[client.pk]})
            continue
        created.append(
            create_client_upgrade_record(
                client=client,
                updater=updater,
                upgrade_date=entry.get("upgrade_date"),
                created_by=created_by,
            )
        )
    return created, skipped


@transaction.atomic
def update_client_upgrade_record(
    upgrade,
    *,
    client=None,
    client_name_input="",
    status=None,
    updater=_UNSET,
    upgrade_date=None,
    clear_upgrade_date=False,
    upgrade_time=_UNSET,
    assigned_to=_UNSET,
    notes=None,
    changed_by=None,
):
    if upgrade.status == ClientUpgradeRecord.STATUS_CANCELLED:
        raise ValidationError("Cancelled client upgrade records cannot be edited.")

    before = _snapshot(upgrade, CLIENT_UPGRADE_HISTORY_FIELDS)
    old_pair = (upgrade.client_id, upgrade.updater_id)

    if client is not None or (client_name_input or "").strip():
        client = _resolve_upgrade_client(client, client_name_input)
        upgrade.client = client
        upgrade.client_name = client.name
    if status is not None:
        upgrade.status = status
    if updater is not _UNSET:
        _check_updater_choice(updater, upgrade.updater_id)
        upgrade.updater = updater
    if upgrade_date is not None:
        upgrade.upgrade_date = upgrade_date
    elif clear_upgrade_date:
        upgrade.upgrade_date = None
        if upgrade_time is _UNSET:
            upgrade.upgrade_time = None
    if upgrade_time is not _UNSET:
        upgrade.upgrade_time = upgrade_time
    if assigned_to is not _UNSET:
        _check_assignee_choice(assigned_to, upgrade.assigned_to_id)
        upgrade.assigned_to = assigned_to
    if notes is not None:
        upgrade.notes = notes
    if upgrade.status == ClientUpgradeRecord.STATUS_UPGRADED:
        upgrade.upgrade_time = None

    _validate_upgrade_state(
        upgrade.status, upgrade.upgrade_date, upgrade.upgrade_time, upgrade.updater
    )
    # Only a change of client or updater is checked, so older duplicates stay editable.
    if (upgrade.client_id, upgrade.updater_id) != old_pair:
        _check_no_duplicate_upgrade(upgrade.client, upgrade.updater, exclude_id=upgrade.pk)
    upgrade.save(
        update_fields=(
            "client",
            "client_name",
            "status",
            "upgrade_date",
            "upgrade_time",
            "updater",
            "assigned_to",
            "notes",
        )
    )
    log_record_changes(
        "client_upgrade",
        upgrade,
        upgrade.upgrade_number,
        before,
        _snapshot(upgrade, CLIENT_UPGRADE_HISTORY_FIELDS),
        changed_by,
    )
    return upgrade


@transaction.atomic
def cancel_client_upgrade_record(upgrade, *, cancelled_by=None, cancel_reason=""):
    if upgrade.status == ClientUpgradeRecord.STATUS_CANCELLED:
        return upgrade

    upgrade.status = ClientUpgradeRecord.STATUS_CANCELLED
    upgrade.isactive = False
    upgrade.cancel_reason = (cancel_reason or "").strip()
    upgrade.cancelled_at = timezone.now()
    upgrade.cancelled_by = cancelled_by
    upgrade.save(
        update_fields=(
            "status",
            "isactive",
            "cancel_reason",
            "cancelled_at",
            "cancelled_by",
        )
    )
    return upgrade


@transaction.atomic
def update_product_unit_details(
    unit,
    *,
    serial_number=None,
    purchase_date=_UNSET,
    supplier=_UNSET,
    cost=None,
    notes=None,
    changed_by=None,
):
    """Correct a stock unit's own details: its real serial number in place of an
    auto-generated one, purchase date, supplier, cost and notes. The status is
    never changed here -- that only happens through the workflows."""
    unit = ProductUnit.objects.select_for_update().get(pk=unit.pk)
    before = _snapshot(unit, PRODUCT_UNIT_HISTORY_FIELDS)

    if serial_number is not None:
        serial_number = serial_number.strip()
        if not serial_number:
            raise ValidationError("Serial number is required.")
        if ProductUnit.objects.filter(serial_number=serial_number).exclude(pk=unit.pk).exists():
            raise ValidationError(f"Serial number {serial_number} is already used by another stock unit.")
        unit.serial_number = serial_number
    if purchase_date is not _UNSET:
        unit.purchase_date = purchase_date
    if supplier is not _UNSET:
        unit.supplier = supplier
    if cost is not None:
        if cost < 0:
            raise ValidationError("Cost cannot be negative.")
        unit.cost = cost
    if notes is not None:
        unit.notes = notes
    unit.save(update_fields=("serial_number", "purchase_date", "supplier", "cost", "notes"))

    log_record_changes(
        "product_unit",
        unit,
        unit.serial_number[:32],
        before,
        _snapshot(unit, PRODUCT_UNIT_HISTORY_FIELDS),
        changed_by,
    )
    return unit


def _product_group_snapshot(group):
    values = _snapshot(group, PRODUCT_GROUP_HISTORY_FIELDS)
    values["Active"] = "Yes" if group.isactive else "No"
    return values


def _clean_group_name(name, exclude_pk=None):
    name = (name or "").strip()
    if not name:
        raise ValidationError("Group name is required.")
    if len(name) > 150:
        raise ValidationError("Group name must be 150 characters or fewer.")
    clashes = ProductGroup.objects.filter(name__iexact=name)
    if exclude_pk is not None:
        clashes = clashes.exclude(pk=exclude_pk)
    if clashes.exists():
        raise ValidationError("A group with this name already exists.")
    return name


def log_group_membership_change(group, product, *, joined, changed_by=None):
    """Record a product joining or leaving a group in the group's edit history."""
    label = "Member added" if joined else "Member removed"
    log_record_changes(
        "product_group",
        group,
        group.name[:32],
        {label: ""},
        {label: str(product)},
        changed_by,
    )


def resolve_product_group(*, group=None, name_input="", low_stock_alert=None, member_alert=0, changed_by=None):
    """An existing group, or one created from a typed name (the product form's
    inline "create" option). The new group's Low Stock Alert is `low_stock_alert`
    when given, else the highest alert among its members so far (`member_alert`),
    so a freshly created group keeps the level its first product already had.
    Returns None when neither is given."""
    if group is not None:
        return group
    name = (name_input or "").strip()
    if not name:
        return None
    existing = ProductGroup.objects.filter(name__iexact=name).first()
    if existing is not None:
        if not existing.isactive:
            raise ValidationError(
                f"A group named {existing.name} exists but is deactivated. Reactivate it on the Groups page."
            )
        return existing
    name = _clean_group_name(name)
    created = ProductGroup.objects.create(
        name=name,
        low_stock_alert=member_alert if low_stock_alert is None else low_stock_alert,
    )
    log_record_changes(
        "product_group",
        created,
        created.name[:32],
        {"Name": ""},
        {"Name": created.name},
        changed_by,
    )
    return created


@transaction.atomic
def update_product_group(group, *, name=None, low_stock_alert=None, isactive=None, changed_by=None):
    """Rename a group, change its Low Stock Alert, or deactivate/reactivate it.
    Deactivating dissolves it: its members are unlinked (so each goes back to its
    own Low Stock Alert) and the change is kept in the group's edit history."""
    group = ProductGroup.objects.select_for_update().get(pk=group.pk)
    before = _product_group_snapshot(group)

    if name is not None:
        group.name = _clean_group_name(name, exclude_pk=group.pk)
    if low_stock_alert is not None:
        group.low_stock_alert = low_stock_alert

    unlinked = []
    if isactive is not None:
        if group.isactive and not isactive:
            unlinked = list(Product.objects.filter(group=group).order_by("descript"))
            Product.objects.filter(group=group).update(group=None)
        group.isactive = isactive
    group.save()

    log_record_changes(
        "product_group",
        group,
        group.name[:32],
        before,
        _product_group_snapshot(group),
        changed_by,
    )
    for product in unlinked:
        log_group_membership_change(group, product, joined=False, changed_by=changed_by)
    return group


# --- Client requests -------------------------------------------------------
# A request never changes a stock unit. Its stock moves only through the
# reservation, receiving and delivery services above, which call
# sync_client_request() after changing a record linked to a request.

CLIENT_REQUEST_HISTORY_FIELDS = (
    ("request_date", "Request date"),
    ("client", "Client"),
    ("reference", "Reference"),
    ("quotation_number", "Number"),
    ("handled_by", "Handled by"),
    ("status", "Stage"),
    ("po_sent_date", "PO sent date"),
    ("po_approved_date", "PO approved date"),
    ("po_number", "PO number"),
    ("order_date", "Order date"),
    ("supplier", "Supplier"),
    ("line_suppliers_text", "Suppliers"),
    ("expected_date", "Expected date"),
    ("received_date", "Received date"),
    ("filled_from_stock", "Filled from stock"),
    ("accounting_sent_date", "Sent to accounting date"),
    ("invoice_number", "Invoice number"),
    ("invoice_date", "Invoice date"),
    ("delivered_date", "Delivered date"),
    ("cancel_reason", "Cancel reason"),
    ("notes", "Notes"),
)

CLIENT_REQUEST_NEXT_STAGE = {
    ClientRequest.STATUS_REQUESTED: ClientRequest.STATUS_WAITING_PO,
    ClientRequest.STATUS_WAITING_PO: ClientRequest.STATUS_PO_APPROVED,
    ClientRequest.STATUS_PO_APPROVED: ClientRequest.STATUS_ORDERED,
    ClientRequest.STATUS_RECEIVED: ClientRequest.STATUS_SENT_TO_ACCOUNTING,
    ClientRequest.STATUS_SENT_TO_ACCOUNTING: ClientRequest.STATUS_INVOICED,
}

# The fields each manual stage asks for, all required once the stage is reached
# except CLIENT_REQUEST_OPTIONAL_FIELDS.
CLIENT_REQUEST_STAGE_FIELDS = {
    ClientRequest.STATUS_WAITING_PO: (("po_sent_date", "PO sent date"),),
    ClientRequest.STATUS_PO_APPROVED: (
        ("po_approved_date", "PO approved date"),
        ("po_number", "PO number"),
    ),
    ClientRequest.STATUS_ORDERED: (
        ("order_date", "Order date"),
        ("expected_date", "Expected date"),
    ),
    ClientRequest.STATUS_SENT_TO_ACCOUNTING: (
        ("accounting_sent_date", "Sent to accounting date"),
    ),
    ClientRequest.STATUS_INVOICED: (
        ("invoice_number", "Invoice number"),
        ("invoice_date", "Invoice date"),
    ),
}

# The text fields among the stage fields: cleared to "" rather than None.
CLIENT_REQUEST_TEXT_STAGE_FIELDS = {"po_number", "invoice_number"}

# The stages after Received, in order, and their dates in the order they must
# happen: (field, label, name when "before the ...").
CLIENT_REQUEST_READY_DATE_ORDER = (
    ("received_date", "Received date", "received date"),
    ("accounting_sent_date", "Sent to accounting date", "sent to accounting date"),
    ("invoice_date", "Invoice date", "invoice date"),
)

# The supplier is not a stage field: each active line has its own (the request's
# is the summary), checked by _check_line_suppliers() when ordering.

# Stage fields that may stay empty. With no expected date an ordered request is
# never overdue.
CLIENT_REQUEST_OPTIONAL_FIELDS = {"expected_date"}

# Stage dates in the order they must happen: (field, label, name when "before the ...").
CLIENT_REQUEST_DATE_ORDER = (
    ("request_date", "Request date", "request date"),
    ("po_sent_date", "PO sent date", "PO sent date"),
    ("po_approved_date", "PO approved date", "PO approved date"),
    ("order_date", "Order date", "order date"),
    ("expected_date", "Expected date", "expected date"),
)


def client_request_line_progress(lines):
    """{line id: counts} from the reservation items linked to each line.

    held: still reserved for the request's client. delivered: sent to that client
    by a completed delivery made from the reservation (a later client return does
    not undo it). filled = held + delivered. received: filled units that came in
    on a receiving line for the same request line; the rest came from stock."""
    progress = {
        line.pk: {
            "held": 0,
            "delivered": 0,
            "filled": 0,
            "received": 0,
            "from_stock": 0,
            "delivered_dates": [],
        }
        for line in lines
    }
    items = list(
        ReservationItem.objects.filter(request_line_id__in=progress)
        .select_related("reservation", "request_line__request", "product_unit__receiving_item")
        .order_by("pk")
    )
    delivery_dates = {
        (row[0], row[1], row[2]): row[3]
        for row in DeliveryItem.objects.filter(
            isactive=True,
            delivery__status=DeliveryRecord.STATUS_COMPLETED,
            delivery__from_reservation_id__in={item.reservation_id for item in items},
        ).values_list(
            "delivery__from_reservation_id",
            "product_unit_id",
            "delivery__client_id",
            "delivery__delivery_date",
        )
    }
    counted = set()
    for item in items:
        line_id = item.request_line_id
        client_id = item.request_line.request.client_id
        delivered_on = delivery_dates.get((item.reservation_id, item.product_unit_id, client_id))
        held = (
            item.isactive
            and item.reservation.status == ReservationRecord.STATUS_ACTIVE
            and item.reservation.reserved_for_client_id == client_id
        )
        if (delivered_on is None and not held) or (line_id, item.product_unit_id) in counted:
            continue
        counted.add((line_id, item.product_unit_id))
        counts = progress[line_id]
        if delivered_on is None:
            counts["held"] += 1
        else:
            counts["delivered"] += 1
            counts["delivered_dates"].append(delivered_on)
        counts["filled"] += 1
        receipt = getattr(item.product_unit, "receiving_item", None)
        if receipt is not None and receipt.isactive and receipt.request_line_id == line_id:
            counts["received"] += 1
        else:
            counts["from_stock"] += 1
    return progress


def client_request_progress_label(quantity, progress):
    """A line's progress in words, e.g. "1 of 2 received"."""
    delivered = progress["delivered"]
    if delivered >= quantity:
        return f"{quantity} of {quantity} delivered"
    if progress["received"] and progress["from_stock"]:
        word = "received or reserved"
    elif progress["from_stock"]:
        word = "reserved from stock"
    else:
        word = "received"
    text = f"{progress['filled']} of {quantity} {word}"
    return f"{text}, {delivered} delivered" if delivered else text


def _lock_client_request(client_request):
    return ClientRequest.objects.select_for_update().get(pk=client_request.pk)


def _log_client_request(client_request, before, after, changed_by):
    log_record_changes(
        "client_request",
        client_request,
        client_request.request_number,
        before,
        after,
        changed_by,
    )


def _log_client_request_event(client_request, label, text, changed_by):
    """One timeline entry that is not a field change."""
    _log_client_request(client_request, {}, {label: text}, changed_by)


def _request_line_label(product):
    return f"Line ({product})"[:100]


def _units_summary(items):
    """"1 x Zebra scanner, 2 x Sunmi POS" for rows that have a product."""
    counts = Counter(str(item.product) for item in items)
    return ", ".join(f"{count} x {name}" for name, count in sorted(counts.items()))


def _client_requests_for_reservation(reservation):
    return list(
        ClientRequest.objects.filter(lines__reservation_items__reservation=reservation)
        .distinct()
        .order_by("pk")
    )


@transaction.atomic
def sync_client_request(client_request, *, changed_by=None, on_date=None):
    """Set Received / Delivered from the linked stock records, or return the
    request to the stage it reached by hand. A cancelled request never changes."""
    client_request = _lock_client_request(client_request)
    if client_request.status == ClientRequest.STATUS_CANCELLED:
        return client_request

    lines = list(client_request.lines.filter(isactive=True))
    progress = client_request_line_progress(lines)

    def complete(count):
        return bool(lines) and all(progress[line.pk][count] >= line.quantity for line in lines)

    before = _snapshot(client_request, CLIENT_REQUEST_HISTORY_FIELDS)
    if complete("delivered"):
        status = ClientRequest.STATUS_DELIVERED
    elif complete("filled"):
        # Received, or the stage after it already recorded by hand. Those
        # fields survive a fall back below Received, so a refilled request
        # returns to where it was.
        status = client_request.ready_stage
    else:
        status = client_request.manual_stage

    delivered_date = None
    if status in (*ClientRequest.READY_STATUSES, ClientRequest.STATUS_DELIVERED):
        client_request.received_date = (
            client_request.received_date or on_date or timezone.localdate()
        )
        # Filled from stock: none of it came in on a receiving for this request.
        client_request.filled_from_stock = not any(
            counts["received"] for counts in progress.values()
        )
        if status == ClientRequest.STATUS_DELIVERED:
            delivered_date = max(
                day for counts in progress.values() for day in counts["delivered_dates"]
            )
    else:
        client_request.received_date = None
        client_request.filled_from_stock = False
    client_request.delivered_date = delivered_date
    client_request.status = status
    client_request.save()
    _log_client_request(
        client_request,
        before,
        _snapshot(client_request, CLIENT_REQUEST_HISTORY_FIELDS),
        changed_by,
    )
    return client_request


def _clean_request_lines(lines):
    """{product id: (product, quantity)} in the order given."""
    if not lines:
        raise ValidationError("Add at least one product.")
    wanted = {}
    for line in lines:
        product = line["product"]
        quantity = int(line.get("quantity") or 0)
        if quantity < 1:
            raise ValidationError(f"Quantity must be at least 1 for {product}.")
        if product.pk in wanted:
            raise ValidationError("Add each product once and set its quantity.")
        wanted[product.pk] = (product, quantity)
    return wanted


def _resolve_request_client(client, client_name_input):
    """An existing client, or one created from the picker's typed name."""
    if client is None and (client_name_input or "").strip():
        client, _created = Client.objects.get_or_create(name=client_name_input.strip())
    if client is None:
        raise ValidationError("Choose the client for this request.")
    return client


def _apply_line_suppliers(client_request, line_suppliers, supplier):
    """Set the suppliers of the request's active lines. line_suppliers are
    {"line", "supplier" or "supplier_name_input"} entries; a line they leave out
    takes `supplier` when one is given (the old one-supplier way), else keeps its
    own. The request's own supplier then follows: the supplier all lines share,
    else empty. Returns whether anything was given."""
    lines = {line.pk: line for line in client_request.lines.filter(isactive=True)}
    chosen = {}
    for entry in line_suppliers or ():
        line = entry["line"]
        if line.pk not in lines:
            raise ValidationError("A line does not belong to this request.")
        picked = _resolve_supplier(entry.get("supplier"), entry.get("supplier_name_input", ""))
        if picked is not None:
            chosen[line.pk] = picked
    if supplier is not None:
        for pk in lines:
            chosen.setdefault(pk, supplier)
    for pk, picked in chosen.items():
        if lines[pk].supplier_id != picked.pk:
            lines[pk].supplier = picked
            lines[pk].save(update_fields=("supplier",))
    if chosen:
        _sync_request_supplier(client_request)
    return bool(chosen)


def _effective_line_suppliers(client_request, lines):
    """{line id: supplier id or None}. A line's own supplier; an old row ordered
    from one supplier before lines had their own (no line has one) reads as the
    request's supplier on every line."""
    legacy = None if any(line.supplier_id for line in lines) else client_request.supplier_id
    return {line.pk: line.supplier_id or legacy for line in lines}


def _sync_request_supplier(client_request):
    """ClientRequest.supplier is the summary: the supplier every supplied line
    shares, else empty."""
    lines = list(client_request.lines.filter(isactive=True))
    suppliers = set(_effective_line_suppliers(client_request, lines).values()) - {None}
    client_request.supplier_id = suppliers.pop() if len(suppliers) == 1 else None


def _check_line_suppliers(client_request):
    """Every line that still has to be bought has a supplier. A line already
    filled from stock needs none."""
    lines = list(client_request.lines.filter(isactive=True).select_related("product"))
    progress = client_request_line_progress(lines)
    effective = _effective_line_suppliers(client_request, lines)
    open_lines = [line for line in lines if progress[line.pk]["filled"] < line.quantity]
    missing = [line for line in open_lines if not effective[line.pk]]
    if not missing:
        return
    if len(missing) == len(open_lines):
        raise ValidationError("Supplier is required.")
    raise ValidationError(f"Choose the supplier for {missing[0].product}.")


def _validate_request_stages(client_request, stage):
    """Every stage up to `stage` has its fields, and the dates are in order."""
    manual = ClientRequest.MANUAL_STATUSES
    reached = manual[1 : manual.index(stage) + 1]
    recorded = [pair for name in reached for pair in CLIENT_REQUEST_STAGE_FIELDS[name]]
    for field, label in recorded:
        if field not in CLIENT_REQUEST_OPTIONAL_FIELDS and not getattr(client_request, field):
            raise ValidationError(f"{label} is required.")
    required_fields = {"request_date", *(field for field, _label in recorded)}
    previous = None
    for field, label, name in CLIENT_REQUEST_DATE_ORDER:
        if field not in required_fields:
            continue
        value = getattr(client_request, field)
        if value is None:  # an optional date left empty
            continue
        if previous and value < previous[0]:
            raise ValidationError(f"{label} cannot be before the {previous[1]}.")
        previous = (value, name)


def _validate_ready_stages(client_request, stage):
    """Every stage after Received up to `stage` has its fields, and the dates
    from the received date on are in order."""
    ready = ClientRequest.READY_STATUSES
    reached = ready[1 : ready.index(stage) + 1]
    for name in reached:
        for field, label in CLIENT_REQUEST_STAGE_FIELDS[name]:
            if not getattr(client_request, field):
                raise ValidationError(f"{label} is required.")
    previous = None
    for field, label, name in CLIENT_REQUEST_READY_DATE_ORDER:
        value = getattr(client_request, field)
        if value is None:
            continue
        if previous and value < previous[0]:
            raise ValidationError(f"{label} cannot be before the {previous[1]}.")
        previous = (value, name)


def _validate_client_request_stage(client_request, stage):
    if stage in ClientRequest.READY_STATUSES:
        _validate_request_stages(client_request, client_request.manual_stage)
        _validate_ready_stages(client_request, stage)
    else:
        _validate_request_stages(client_request, stage)


@transaction.atomic
def create_client_request(
    *,
    lines,
    client=None,
    client_name_input="",
    request_date=None,
    reference="",
    quotation_number="",
    handled_by=None,
    notes="",
    created_by=None,
):
    """lines: [{"product", "quantity"}]."""
    wanted = _clean_request_lines(lines)
    client = _resolve_request_client(client, client_name_input)
    _check_assignee_choice(handled_by)

    client_request = ClientRequest.objects.create(
        client=client,
        request_date=request_date or timezone.localdate(),
        reference=(reference or "").strip(),
        quotation_number=(quotation_number or "").strip(),
        handled_by=handled_by,
        notes=notes or "",
        created_by=created_by,
    )
    for product, quantity in wanted.values():
        ClientRequestLine.objects.create(
            request=client_request, product=product, quantity=quantity
        )
    _log_client_request(
        client_request,
        {},
        {
            "Stage": client_request.get_status_display(),
            **{
                _request_line_label(product): str(quantity)
                for product, quantity in wanted.values()
            },
        },
        created_by,
    )
    return client_request


def _update_client_request_lines(client_request, lines, changed_by):
    wanted = _clean_request_lines(lines)
    current = {line.product_id: line for line in client_request.lines.filter(isactive=True)}
    if {key: quantity for key, (_product, quantity) in wanted.items()} == {
        key: line.quantity for key, line in current.items()
    }:
        return
    if client_request.status == ClientRequest.STATUS_DELIVERED:
        raise ValidationError("A delivered request keeps its client and products.")

    progress = client_request_line_progress(current.values())
    before, after = {}, {}
    for product_id, line in current.items():
        filled = progress[line.pk]["filled"]
        label = _request_line_label(line.product)
        if product_id not in wanted:
            if filled:
                raise ValidationError(
                    f"{line.product} cannot be removed: stock is reserved or delivered for it."
                )
            line.isactive = False
            line.save(update_fields=("isactive",))
            before[label], after[label] = str(line.quantity), ""
            continue
        quantity = wanted[product_id][1]
        if quantity < filled:
            raise ValidationError(
                f"{line.product} already has {filled} reserved or delivered units."
            )
        before[label], after[label] = str(line.quantity), str(quantity)
        line.quantity = quantity
        line.save(update_fields=("quantity",))
    for product_id, (product, quantity) in wanted.items():
        if product_id not in current:
            ClientRequestLine.objects.create(
                request=client_request,
                product=product,
                quantity=quantity,
                # Added after ordering: bought from the one supplier, if there is one.
                supplier=client_request.supplier,
            )
            after[_request_line_label(product)] = str(quantity)
    _log_client_request(client_request, before, after, changed_by)


@transaction.atomic
def update_client_request(
    client_request,
    *,
    changed_by=None,
    lines=None,
    client=None,
    client_name_input="",
    request_date=None,
    reference=None,
    quotation_number=None,
    handled_by=_UNSET,
    notes=None,
    po_sent_date=None,
    po_approved_date=None,
    po_number=None,
    order_date=None,
    supplier=None,
    supplier_name_input="",
    line_suppliers=None,
    expected_date=None,
    accounting_sent_date=None,
    invoice_number=None,
    invoice_date=None,
):
    """Edit the header, the lines, or the fields of a stage already reached.
    None means unchanged; stage fields can be corrected but not cleared."""
    client_request = _lock_client_request(client_request)
    if client_request.status == ClientRequest.STATUS_CANCELLED:
        raise ValidationError("Cancelled client requests cannot be edited.")

    before = _snapshot(client_request, CLIENT_REQUEST_HISTORY_FIELDS)
    reached = ClientRequest.MANUAL_STATUSES.index(client_request.manual_stage)

    if client is not None or (client_name_input or "").strip():
        client = _resolve_request_client(client, client_name_input)
        if client.pk != client_request.client_id:
            if client_request.status == ClientRequest.STATUS_DELIVERED:
                raise ValidationError("A delivered request keeps its client and products.")
            progress = client_request_line_progress(client_request.lines.filter(isactive=True))
            if any(counts["filled"] for counts in progress.values()):
                raise ValidationError(
                    "Release this request's reservations before changing the client."
                )
            client_request.client = client
    if request_date is not None:
        client_request.request_date = request_date
    if reference is not None:
        client_request.reference = reference.strip()
    if quotation_number is not None:
        client_request.quotation_number = quotation_number.strip()
    if handled_by is not _UNSET:
        _check_assignee_choice(handled_by, client_request.handled_by_id)
        client_request.handled_by = handled_by
    if notes is not None:
        client_request.notes = notes

    if (supplier_name_input or "").strip():
        supplier = _resolve_supplier(supplier, supplier_name_input)
    stage_values = {
        "po_sent_date": po_sent_date,
        "po_approved_date": po_approved_date,
        "po_number": None if po_number is None else po_number.strip(),
        "order_date": order_date,
        "expected_date": expected_date,
    }
    for index, stage in enumerate(ClientRequest.MANUAL_STATUSES[1:], start=1):
        for field, label in CLIENT_REQUEST_STAGE_FIELDS[stage]:
            value = stage_values[field]
            if value is None:
                continue
            if index > reached:
                # An empty PO number for a stage not reached is simply nothing.
                if value == "":
                    continue
                raise ValidationError(
                    f"The request has not reached the stage that records the {label}."
                )
            setattr(client_request, field, value)
    suppliers_edited = supplier is not None or bool(line_suppliers)
    if suppliers_edited:
        if reached < ClientRequest.MANUAL_STATUSES.index(ClientRequest.STATUS_ORDERED):
            raise ValidationError(
                "The request has not reached the stage that records the Supplier."
            )
        _apply_line_suppliers(client_request, line_suppliers, supplier)
    _validate_request_stages(client_request, ClientRequest.MANUAL_STATUSES[reached])
    if suppliers_edited:
        _check_line_suppliers(client_request)

    # The stages after Received, reached when their fields are stored.
    ready_values = {
        "accounting_sent_date": accounting_sent_date,
        "invoice_number": None if invoice_number is None else invoice_number.strip(),
        "invoice_date": invoice_date,
    }
    ready = ClientRequest.READY_STATUSES
    ready_reached = ready.index(client_request.ready_stage)
    for index, stage in enumerate(ready[1:], start=1):
        for field, label in CLIENT_REQUEST_STAGE_FIELDS[stage]:
            value = ready_values[field]
            if value is None:
                continue
            if index > ready_reached:
                if value == "":
                    continue
                raise ValidationError(
                    f"The request has not reached the stage that records the {label}."
                )
            setattr(client_request, field, value)
    # Checked only when one of these fields is edited: a request refilled from
    # stock on a later day gets a later received date than the dates it kept,
    # and that must not block editing its notes or quotation.
    if ready_reached and any(value is not None for value in ready_values.values()):
        _validate_ready_stages(client_request, ready[ready_reached])
    client_request.save()
    _log_client_request(
        client_request,
        before,
        _snapshot(client_request, CLIENT_REQUEST_HISTORY_FIELDS),
        changed_by,
    )
    if lines is not None:
        _update_client_request_lines(client_request, lines, changed_by)
    return sync_client_request(client_request, changed_by=changed_by)


@transaction.atomic
def advance_client_request(
    client_request,
    *,
    to_stage,
    changed_by=None,
    po_sent_date=None,
    po_approved_date=None,
    po_number="",
    order_date=None,
    supplier=None,
    supplier_name_input="",
    line_suppliers=None,
    expected_date=None,
    accounting_sent_date=None,
    invoice_number="",
    invoice_date=None,
    line_prices=None,
):
    """Move one stage forward, taking only that stage's fields. The caller names
    the stage it expects, so a repeated submit cannot move the request twice.
    Received and Delivered are set by sync_client_request(), never here."""
    client_request = _lock_client_request(client_request)
    if not to_stage or to_stage != CLIENT_REQUEST_NEXT_STAGE.get(client_request.status):
        raise ValidationError(
            "That is not the next stage for this request. Reload the page and try again."
        )
    supplier = _resolve_supplier(supplier, supplier_name_input)

    before = _snapshot(client_request, CLIENT_REQUEST_HISTORY_FIELDS)
    values = {
        "po_sent_date": po_sent_date,
        "po_approved_date": po_approved_date,
        "po_number": (po_number or "").strip(),
        "order_date": order_date,
        "expected_date": expected_date,
        "accounting_sent_date": accounting_sent_date,
        "invoice_number": (invoice_number or "").strip(),
        "invoice_date": invoice_date,
    }
    for field, _label in CLIENT_REQUEST_STAGE_FIELDS[to_stage]:
        setattr(client_request, field, values[field])
    if to_stage == ClientRequest.STATUS_ORDERED:
        _apply_line_suppliers(client_request, line_suppliers, supplier)
        _check_line_suppliers(client_request)
    elif to_stage == ClientRequest.STATUS_WAITING_PO and line_suppliers:
        # Named when the PO is asked for; ordering still checks every line.
        _apply_line_suppliers(client_request, line_suppliers, None)
    if to_stage == ClientRequest.STATUS_WAITING_PO and line_prices:
        _remember_sale_prices(client_request, line_prices)
    _validate_client_request_stage(client_request, to_stage)
    client_request.status = to_stage
    client_request.save()
    _log_client_request(
        client_request,
        before,
        _snapshot(client_request, CLIENT_REQUEST_HISTORY_FIELDS),
        changed_by,
    )
    return client_request


def _remember_sale_prices(client_request, line_prices):
    """The prices typed in the PO email, kept on the products only."""
    products = dict(client_request.lines.filter(isactive=True).values_list("pk", "product_id"))
    for entry in line_prices:
        try:
            product = products[int(entry["line"])]
            price = Decimal(str(entry["price"])).quantize(Decimal("0.01"))
        except (KeyError, TypeError, ValueError, ArithmeticError):
            raise ValidationError("Enter each price as a number.")
        if not 0 < price < Decimal("100000000"):
            raise ValidationError("Enter each price as a number above zero.")
        Product.objects.filter(pk=product).update(last_sale_price=price)


@transaction.atomic
def step_back_client_request(client_request, *, reason, changed_by=None):
    """Undo the last manual stage, clearing what it recorded."""
    reason = (reason or "").strip()
    if not reason:
        raise ValidationError("Enter a reason for stepping back.")
    client_request = _lock_client_request(client_request)
    fields = CLIENT_REQUEST_STAGE_FIELDS.get(client_request.status)
    if fields is None:
        raise ValidationError(
            "This request cannot be stepped back. Received and Delivered follow the "
            "reservation, receiving and delivery records."
        )

    before = _snapshot(client_request, CLIENT_REQUEST_HISTORY_FIELDS)
    for field, _label in fields:
        setattr(client_request, field, "" if field in CLIENT_REQUEST_TEXT_STAGE_FIELDS else None)
    if client_request.status == ClientRequest.STATUS_ORDERED:
        client_request.supplier = None
        client_request.lines.update(supplier=None)
    if client_request.status in ClientRequest.READY_STATUSES:
        client_request.status = client_request.ready_stage
    else:
        client_request.status = client_request.manual_stage
    client_request.save()
    _log_client_request_event(client_request, "Step back reason", reason, changed_by)
    _log_client_request(
        client_request,
        before,
        _snapshot(client_request, CLIENT_REQUEST_HISTORY_FIELDS),
        changed_by,
    )
    return client_request


def client_request_active_reservations(client_request):
    """The reservations cancelling this request would release: active, linked to
    it and still for its client (one moved to someone else is no longer its)."""
    return ReservationRecord.objects.filter(
        pk__in=ReservationItem.objects.filter(
            request_line__request=client_request
        ).values("reservation_id"),
        status=ReservationRecord.STATUS_ACTIVE,
        reserved_for_client=client_request.client_id,
    ).order_by("pk")


@transaction.atomic
def cancel_client_request(client_request, *, cancel_reason, cancelled_by=None):
    """Cancel the request and release the reservations it holds, through the
    normal release service. If any release is refused, nothing changes."""
    cancel_reason = (cancel_reason or "").strip()
    if not cancel_reason:
        raise ValidationError("Enter a cancellation reason.")
    client_request = _lock_client_request(client_request)
    if client_request.status == ClientRequest.STATUS_CANCELLED:
        raise ValidationError("This request is already cancelled.")
    if client_request.status == ClientRequest.STATUS_DELIVERED:
        raise ValidationError("A delivered request cannot be cancelled.")

    before = _snapshot(client_request, CLIENT_REQUEST_HISTORY_FIELDS)
    client_request.status = ClientRequest.STATUS_CANCELLED
    client_request.cancel_reason = cancel_reason
    client_request.cancelled_at = timezone.now()
    client_request.cancelled_by = cancelled_by
    client_request.received_date = None
    client_request.filled_from_stock = False
    client_request.save()
    _log_client_request(
        client_request,
        before,
        _snapshot(client_request, CLIENT_REQUEST_HISTORY_FIELDS),
        cancelled_by,
    )

    for reservation in client_request_active_reservations(client_request):
        release_reservation_record(
            reservation,
            released_by=cancelled_by,
            release_reason=f"Client request {client_request.request_number} cancelled: {cancel_reason}",
        )
    return client_request


def _link_reservation_items(reservation, lines_by_unit_id):
    for unit_id, line in lines_by_unit_id.items():
        ReservationItem.objects.filter(
            reservation=reservation, product_unit_id=unit_id
        ).update(request_line=line)


def _reservation_takeover(client_request, items):
    """{unit id: line} when every unit of a reservation fits what the request
    still needs, else None. Delivering or cancelling acts on a whole
    reservation, so one is never taken in part."""
    lines = list(client_request.lines.filter(isactive=True).order_by("pk"))
    progress = client_request_line_progress(lines)
    room = {line.pk: max(line.quantity - progress[line.pk]["filled"], 0) for line in lines}
    taken = {}
    for item in items:
        line = next((line for line in lines if line.product_id == item.product_id and room[line.pk]), None)
        if line is None:
            return None
        room[line.pk] -= 1
        taken[item.product_unit_id] = line
    return taken or None


def _free_client_reservations(client_request):
    """Active reservations for the request's client that no live request holds."""
    held = ReservationItem.objects.filter(request_line__isnull=False).exclude(
        request_line__request__status=ClientRequest.STATUS_CANCELLED
    )
    return (
        ReservationRecord.objects.filter(
            status=ReservationRecord.STATUS_ACTIVE,
            reserved_for_type=ReservationRecord.TYPE_CLIENT,
            reserved_for_client=client_request.client_id,
        )
        .exclude(pk__in=held.values("reservation_id"))
        .order_by("pk")
    )


def client_request_client_reservations(client_request):
    """[(reservation, usable)] for reservations made by hand for this client that
    hold a product the request asks for."""
    if client_request.client_id is None or client_request.status not in ClientRequest.OPEN_STATUSES:
        return []
    lines = list(client_request.lines.filter(isactive=True))
    progress = client_request_line_progress(lines)
    wanted = {line.product_id for line in lines if line.quantity > progress[line.pk]["filled"]}
    found = []
    for reservation in _free_client_reservations(client_request):
        items = list(reservation.items.filter(isactive=True).select_related("product", "product_unit"))
        if any(item.product_id in wanted for item in items):
            found.append((reservation, _reservation_takeover(client_request, items) is not None))
    return found


@transaction.atomic
def use_client_reservation(client_request, *, reservation, used_by=None):
    """Count a reservation already made for the client towards the request. No
    unit changes status, so there is no stock movement."""
    client_request = _lock_client_request(client_request)
    if client_request.status not in ClientRequest.OPEN_STATUSES:
        raise ValidationError("Stock cannot be reserved for a delivered or cancelled request.")
    reservation = ReservationRecord.objects.select_for_update().get(pk=reservation.pk)
    if not _free_client_reservations(client_request).filter(pk=reservation.pk).exists():
        raise ValidationError("That reservation is not available for this request.")
    items = list(reservation.items.filter(isactive=True))
    lines_by_unit_id = _reservation_takeover(client_request, items)
    if lines_by_unit_id is None:
        raise ValidationError(f"{reservation.reservation_number} holds other units than this request still needs.")
    _link_reservation_items(reservation, lines_by_unit_id)
    _log_client_request_event(
        client_request,
        "Reserved from stock",
        f"{reservation.reservation_number}: {_units_summary(reservation.items.all())}",
        used_by,
    )
    sync_client_request(client_request, changed_by=used_by)
    return reservation


@transaction.atomic
def reserve_client_request_stock(client_request, *, selections, reserved_by=None):
    """Reserve available units for the request's client with one ordinary
    reservation. selections: [{"line", "unit_ids"}]."""
    client_request = _lock_client_request(client_request)
    if client_request.status not in ClientRequest.OPEN_STATUSES:
        raise ValidationError("Stock cannot be reserved for a delivered or cancelled request.")

    wanted = {}
    per_line = {}
    for selection in selections or []:
        line = selection["line"]
        if line.request_id != client_request.pk or not line.isactive:
            raise ValidationError("That line does not belong to this request.")
        for unit_id in dict.fromkeys(selection.get("unit_ids") or []):
            if unit_id in wanted:
                raise ValidationError("A stock unit is selected more than once.")
            wanted[unit_id] = line
            per_line.setdefault(line.pk, [line, 0])[1] += 1
    if not wanted:
        raise ValidationError("Choose at least one stock unit.")

    units = list(ProductUnit.objects.select_related("product").filter(pk__in=wanted))
    if len(units) != len(wanted):
        raise ValidationError("One or more stock units were not found.")
    for unit in units:
        line = wanted[unit.pk]
        if unit.product_id != line.product_id:
            raise ValidationError(f"{unit.serial_number} is not {line.product}.")
    progress = client_request_line_progress([line for line, _count in per_line.values()])
    for line, count in per_line.values():
        outstanding = max(line.quantity - progress[line.pk]["filled"], 0)
        if count > outstanding:
            raise ValidationError(f"{line.product} needs only {outstanding} more.")

    # create_reservation_record locks the units and refuses any that is not available.
    reservation = create_reservation_record(
        unit_ids=list(wanted),
        reserved_for_type=ReservationRecord.TYPE_CLIENT,
        reserved_for_client=client_request.client,
        reason=f"Client request {client_request.request_number}",
        reserved_by=reserved_by,
    )
    _link_reservation_items(reservation, wanted)
    _log_client_request_event(
        client_request,
        "Reserved from stock",
        f"{reservation.reservation_number}: {_units_summary(reservation.items.all())}",
        reserved_by,
    )
    sync_client_request(client_request, changed_by=reserved_by)
    return reservation


def _check_receiving_request_lines(items):
    """Refuse a receipt whose request lines cannot take what it brings, before
    anything is created."""
    planned = {}
    for item_data in items:
        line = item_data.get("request_line")
        if line is None:
            continue
        client_request = ClientRequest.objects.select_for_update().get(pk=line.request_id)
        number = client_request.request_number
        if not line.isactive or client_request.status not in ClientRequest.RECEIVABLE_STATUSES:
            raise ValidationError(
                f"{number} is not waiting for stock: only PO approved or ordered requests can be received."
            )
        if item_data["product"].pk != line.product_id:
            raise ValidationError(f"This line of {number} is for {line.product}.")
        if item_data.get("product_unit") is not None or not item_data.get("serial_numbers"):
            raise ValidationError(
                f"A line received for {number} needs serial numbers, typed or generated."
            )
        entry = planned.setdefault(line.pk, [line, number, 0])
        entry[2] += int(item_data.get("quantity") or 1)
    progress = client_request_line_progress([line for line, _number, _count in planned.values()])
    for line, number, count in planned.values():
        outstanding = max(line.quantity - progress[line.pk]["filled"], 0)
        if count > outstanding:
            raise ValidationError(
                f"{number} needs only {outstanding} more of {line.product}. "
                "Receive any extra on a separate line."
            )


def _reserve_received_request_units(receiving, units_by_request, received_by):
    """One reserve-on-receipt reservation per request, for its client."""
    reservations = []
    for request_id, lines_by_unit_id in units_by_request.items():
        client_request = ClientRequest.objects.select_related("client").get(pk=request_id)
        reservation = create_reservation_record(
            unit_ids=list(lines_by_unit_id),
            reserved_for_type=ReservationRecord.TYPE_CLIENT,
            reserved_for_client=client_request.client,
            reason=f"Client request {client_request.request_number} (received {receiving.receiving_number})",
            reserved_by=received_by,
        )
        _link_reservation_items(reservation, lines_by_unit_id)
        _log_client_request_event(
            client_request,
            "Received",
            f"{receiving.receiving_number}: {_units_summary(reservation.items.all())}, "
            f"reserved in {reservation.reservation_number}",
            received_by,
        )
        sync_client_request(
            client_request, changed_by=received_by, on_date=receiving.received_date
        )
        reservations.append((client_request, reservation))
    return reservations


# --- Merging duplicate clients -------------------------------------------------

# Relations to Client that need more than "point the foreign key at the target".
# Every other relation (found through the model's own field list, so a future
# model is picked up) is moved with a plain update, unless a unique rule covers
# the foreign key: then merge_clients refuses to run until it is handled here.
CLIENT_MERGE_SPECIAL = {
    "bim_stock.ClientUpgradeRecord": "one counted upgrade per client and updater",
    "bim_stock.ClientDuplicateDismissal": "a note about the source: dropped",
}


@transaction.atomic
def merge_employees(source, target):
    """Move every record of the employee `source` (reservations, issues, repairs) to `target`, then
    hide `source` from the pickers. Nothing is deleted. Name snapshots on the moved records stay as
    written. A Tasklogger link and a department follow to `target` when it has none; the hidden
    source never keeps a link (the import would update the wrong person). Returns {"moved": {label: n}}."""
    if source.pk == target.pk:
        raise ValidationError("Choose two different employees.")
    first, second = sorted((source.pk, target.pk))
    locked = {p.pk: p for p in InternalParty.objects.select_for_update().filter(pk__in=(first, second)).order_by("pk")}
    if len(locked) != 2:
        raise ValidationError("Employee not found.")
    source, target = locked[source.pk], locked[target.pk]
    for party in (source, target):
        if party.kind != InternalParty.KIND_EMPLOYEE:
            raise ValidationError(f"{party.name} is not an employee.")
    if not target.isactive:
        raise ValidationError(f"{target.name} is inactive: choose an active employee to keep.")
    if not source.isactive:
        raise ValidationError(f"{source.name} is already inactive.")

    moved = {}
    for rel in InternalParty._meta.get_fields(include_hidden=True):
        if not (rel.auto_created and not rel.concrete and rel.one_to_many):
            continue
        count = rel.related_model._default_manager.filter(**{rel.field.name: source}).update(**{rel.field.name: target})
        if count:
            moved[rel.related_model._meta.label] = count

    if source.tasklogger_id is not None:
        link = source.tasklogger_id
        source.tasklogger_id = None
        source.save(update_fields=["tasklogger_id"])
        if target.tasklogger_id is None:
            target.tasklogger_id = link
    if source.department and not target.department:
        target.department = source.department
    target.save(update_fields=["tasklogger_id", "department"])
    source.isactive = False
    source.save(update_fields=["isactive"])
    return {"moved": moved}


def client_relations():
    """Every foreign key that points at Client, hidden ones (related_name="+") included."""
    return [
        rel
        for rel in Client._meta.get_fields(include_hidden=True)
        if rel.auto_created and not rel.concrete
    ]


def _fk_is_unique_somewhere(field):
    model = field.model
    if field.unique:
        return True
    names = {field.name}
    for fields in model._meta.unique_together:
        if names & set(fields):
            return True
    for constraint in model._meta.constraints:
        if isinstance(constraint, models.UniqueConstraint) and names & set(constraint.fields):
            return True
    return False


def unhandled_client_relations():
    """Relations merge_clients cannot move on its own: not a plain foreign key,
    or one under a unique rule that is not handled in CLIENT_MERGE_SPECIAL."""
    problems = []
    for rel in client_relations():
        label = rel.related_model._meta.label
        if label in CLIENT_MERGE_SPECIAL:
            continue
        if not rel.one_to_many or _fk_is_unique_somewhere(rel.field):
            problems.append(label)
    return problems


def client_relation_counts(client_ids):
    """{client id: {model label: record count}} over every relation a merge moves
    (aliases and dismissals are bookkeeping and are left out)."""
    counts = {client_id: {} for client_id in client_ids}
    for rel in client_relations():
        label = rel.related_model._meta.label
        if label in ("bim_quotes.QuotationAlias", "bim_stock.ClientDuplicateDismissal"):
            continue
        name = rel.field.name
        rows = (
            rel.related_model._default_manager.filter(**{f"{name}__in": list(client_ids)})
            .values(name)
            .annotate(total=models.Count("pk"))
        )
        for row in rows:
            counts[row[name]][label] = row["total"]
    return counts


def _check_client_upgrade_conflicts(source, target):
    counted = ClientUpgradeRecord.objects.filter(status__in=UPGRADE_COUNTED_STATUSES)
    target_by_updater = {
        record.updater_id: record
        for record in counted.filter(client=target, updater__isnull=False).order_by("-pk")
    }
    for record in counted.filter(client=source, updater__isnull=False).order_by("pk"):
        other = target_by_updater.get(record.updater_id)
        if other is not None:
            raise ValidationError(
                f"Both clients already have an upgrade for updater {record.updater.number}: "
                f"{record.upgrade_number} ({source.name}) and {other.upgrade_number} ({target.name}). "
                "Cancel one of them first, then merge again."
            )


@transaction.atomic
def merge_clients(source, target, *, merged_by=None):
    """Move everything of `source` to `target`, then keep `source` as an inactive
    client with a note. Nothing is deleted. All or nothing.

    Name snapshots on the moved records (DeliveryRecord.customer_name and the
    like) are left as written: they are the wording of the day. The audit trail
    is the RecordChange history of both clients plus a line in each one's notes.
    Returns {"moved": {model label: count}, "filled": [labels], "flags_not_copied": [labels]}.
    (Remembered quotation wording is unique per (kind, text) across all clients,
    so it can never collide: it simply moves.)"""
    if source.pk == target.pk:
        raise ValidationError("Choose two different clients.")
    first, second = sorted((source.pk, target.pk))
    locked = {c.pk: c for c in Client.objects.select_for_update().filter(pk__in=(first, second)).order_by("pk")}
    if len(locked) != 2:
        raise ValidationError("Client not found.")
    source, target = locked[source.pk], locked[target.pk]
    if not target.isactive:
        raise ValidationError(f"{target.name} is inactive: choose an active client to keep.")
    if not source.isactive:
        raise ValidationError(f"{source.name} is already inactive (merged or removed).")
    problems = unhandled_client_relations()
    if problems:
        raise ValidationError(
            "Clients cannot be merged until these relations are handled: " + ", ".join(problems)
        )

    _check_client_upgrade_conflicts(source, target)

    source_before = _snapshot(source, CLIENT_HISTORY_FIELDS)
    target_before = _snapshot(target, CLIENT_HISTORY_FIELDS)

    moved = {}
    for rel in client_relations():
        model = rel.related_model
        label = model._meta.label
        name = rel.field.name
        rows = model._default_manager.filter(**{name: source})
        if label == "bim_stock.ClientDuplicateDismissal":
            model._default_manager.filter(Q(client_a=source) | Q(client_b=source)).delete()
            continue
        count = rows.update(**{name: target})
        if count:
            moved[label] = count

    # Fill blanks on the target; a Client ID is unique, so the source lets it go first.
    filled = []
    for attr, label in (
        ("contact_person", "Contact person"),
        ("phone", "Phone"),
        ("email", "Email"),
        ("group", "Group"),
        ("client_code", "Client ID"),
    ):
        value = getattr(source, attr)
        if value and not getattr(target, attr):
            if attr == "client_code":
                source.client_code = ""
                source.save(update_fields=["client_code"])
            setattr(target, attr, value)
            filled.append(label)
    # The Tasklogger link follows the Client ID: the kept client takes it when it has none,
    # and the inactive source never keeps one (the sync would update the wrong client).
    if source.tasklogger_id is not None:
        link_id, link_name = source.tasklogger_id, source.tasklogger_name
        source.tasklogger_id, source.tasklogger_name = None, ""
        source.save(update_fields=["tasklogger_id", "tasklogger_name"])
        if target.tasklogger_id is None:
            target.tasklogger_id, target.tasklogger_name = link_id, link_name
    flags_not_copied = [
        label
        for attr, label in (("is_closed", "Closed"), ("is_blacklisted", "Blacklisted"))
        if getattr(source, attr) and not getattr(target, attr)
    ]

    today = timezone.localdate().isoformat()
    who = (merged_by.get_username() if merged_by is not None else "") or "the system"
    source.isactive = False
    source.notes = (
        source.notes.rstrip() + "\n" if source.notes.strip() else ""
    ) + f"Merged into {target.name} (#{target.pk}) on {today} by {who}"
    target.notes = (
        target.notes.rstrip() + "\n" if target.notes.strip() else ""
    ) + f"Merged from {source.name} (#{source.pk}) on {today}"
    source.save()
    target.save()
    log_record_changes(
        "client", source, source.client_code, source_before,
        _snapshot(source, CLIENT_HISTORY_FIELDS), merged_by,
    )
    log_record_changes(
        "client", target, target.client_code, target_before,
        _snapshot(target, CLIENT_HISTORY_FIELDS), merged_by,
    )
    return {
        "moved": moved,
        "filled": filled,
        "flags_not_copied": flags_not_copied,
    }
