"""Shared paths, fixtures and base classes for the stock tests."""

import re
from functools import lru_cache
from pathlib import Path

from django.contrib.auth.models import Group, Permission, User
from django.test import TestCase
from django.utils import timezone

from ..services import (
    advance_client_request,
    client_request_line_progress,
    create_client_request,
    create_delivery_record,
    create_receiving_record,
    reserve_client_request_stock,
)
from ..models import (
    Brand,
    Category,
    Client,
    DeliveryItem,
    DeliveryRecord,
    InternalParty,
    Product,
    ProductModel,
    ProductUnit,
    RepairRecord,
    ReservationItem,
    ClientUpgradeRecord,
    Updater,
    RecordChange,
    ReservationRecord,
    StockMovement,
    Supplier,
)

PROJECT_ROOT = Path(__file__).resolve().parents[4]
BACKEND_ROOT = PROJECT_ROOT / "backend"
FRONTEND_SRC = PROJECT_ROOT / "frontend" / "src"
REACT_APP_SOURCE = FRONTEND_SRC / "routes" / "AppRouter.jsx"
REACT_REGISTRY_SOURCE = FRONTEND_SRC / "constants" / "uiRegistry.js"
REACT_STATUS_STYLES_SOURCE = FRONTEND_SRC / "constants" / "statusStyles.js"
REACT_SHELL_TEMPLATE = BACKEND_ROOT / "templates" / "bim" / "react_app.html"

# A top-level declaration starts at column 0; nested ones are indented.
_TOP_LEVEL_DECLARATION = re.compile(
    r"^(?:export (?:default )?)?((?:async )?(?:function|const) (\w+))", re.MULTILINE
)
_TOP_LEVEL_BOUNDARY = re.compile(r"^(?:import|export|function|async function|const) ", re.MULTILINE)


def _react_files():
    return sorted(path for path in FRONTEND_SRC.rglob("*") if path.suffix in (".js", ".jsx"))


def react_app_source():
    """Every .js/.jsx file under frontend/src as one string, for whole-app assertions."""
    return "\n".join(path.read_text(encoding="utf-8-sig") for path in _react_files())


@lru_cache(maxsize=1)
def _react_declaration_index():
    index = {}
    for path in _react_files():
        source = path.read_text(encoding="utf-8-sig")
        for match in _TOP_LEVEL_DECLARATION.finditer(source):
            # AppRouter's `const Page = lazy(() => import(...))` loads a page; it is not the page's own declaration.
            if re.match(r"const \w+ = lazy\(", source[match.start(1):]):
                continue
            boundary = _TOP_LEVEL_BOUNDARY.search(source, source.index("\n", match.start()))
            end = boundary.start() if boundary else len(source)
            index.setdefault(match.group(2), []).append(source[match.start(1):end])
    return index


def react_declarations(*names):
    """Source of the named top-level functions and constants, wherever they live.

    Joined in the order given. A name that is missing or declared twice is an
    error, so a moved or renamed declaration cannot silently drop out of a check.
    """
    index = _react_declaration_index()
    chunks = []
    for name in names:
        found = index.get(name, [])
        if len(found) != 1:
            raise LookupError(f"{name!r} is declared {len(found)} times under frontend/src")
        chunks.append(found[0])
    return "\n".join(chunks)


# Declaration sets that more than one test module reads.
PRODUCT_DETAILS_DECLARATIONS = (
    "ProductDetailsPage",
    "useProductRecords",
    "PRODUCT_RECORD_TABS",
    "ProductRecordsPanel",
    "journeyUnitLabel",
    "UnitJourneyPanel",
    "MOVEMENT_RECORD_LINKS",
    "MovementReference",
    "MOVEMENTS_PAGE_SIZE",
    "ProductMovementHistory",
    "PRODUCT_DETAIL_ACTION_LABELS",
    "ProductDetailActionLink",
    "ProductUnitRegister",
    "EditUnitModal",
)
DELIVERY_RECORD_DETAIL_DECLARATIONS = (
    "DeliveryRecordDetailPage",
    "DeliveryCorrectionPanel",
    "DeliveryItemsTable",
    "deliveryStatusLabel",
    "deliveryStatusClass",
)


def _admin_user_change_data(user, **overrides):
    data = {
        "username": user.username,
        "password": user.password,
        "email": user.email,
        "first_name": user.first_name,
        "last_name": user.last_name,
        "is_active": "on",
        "date_joined": user.date_joined.strftime("%Y-%m-%d %H:%M:%S"),
        "groups": [],
        "user_permissions": [],
    }
    data.update(overrides)
    return data


class InventoryApiTestCase(TestCase):
    """Product, units and user helpers shared by the stock API tests."""

    def setUp(self):
        self.category = Category.objects.create(name="Laser")
        self.brand = Brand.objects.create(brandname="Canon")
        self.model = ProductModel.objects.create(brand=self.brand, modelname="L100")
        self.supplier = Supplier.objects.create(name="Gulf Networks LLC")
        self.product = Product.objects.create(
            descript="Canon laser printer",
            category=self.category,
            model=self.model,
            barcode="BAR-CANON-L100",
            reorder_stock_level=2,
        )
        ProductUnit.objects.create(
            product=self.product,
            serial_number="API-AVAILABLE",
            status=ProductUnit.STATUS_AVAILABLE,
            supplier=self.supplier,
            cost=50,
            isactive=True,
        )
        ProductUnit.objects.create(
            product=self.product,
            serial_number="API-RESERVED",
            status=ProductUnit.STATUS_RESERVED,
            isactive=True,
        )
        ProductUnit.objects.create(
            product=self.product,
            serial_number="API-INACTIVE",
            status=ProductUnit.STATUS_AVAILABLE,
            isactive=False,
        )

    def _user_with_permissions(self, *codenames, username="api-user"):
        user = User.objects.create_user(username=username, password="test-pass")
        for codename in codenames:
            user.user_permissions.add(Permission.objects.get(codename=codename))
        return user

    def _sold_unit_with_delivery(
        self, serial_number="API-AVAILABLE", customer_name="Retail Client", with_client=True
    ):
        unit = ProductUnit.objects.get(serial_number=serial_number)
        unit.status = ProductUnit.STATUS_SOLD
        unit.sold_date = timezone.localdate()
        unit.save(update_fields=("status", "sold_date"))
        client = (
            Client.objects.get_or_create(name=customer_name)[0] if with_client else None
        )
        delivery = DeliveryRecord.objects.create(
            client=client,
            customer_name=customer_name,
            receiver_name="Client Receiver",
            delivery_date=timezone.localdate(),
        )
        delivery_item = DeliveryItem.objects.create(
            delivery=delivery,
            product=self.product,
            product_unit=unit,
            notes="Original delivered unit",
        )
        return unit, delivery, delivery_item

    def _client_item_payload(self, **overrides):
        payload = {
            "source": "client_item",
            "source_client_name_input": "Walk-in Client",
            "client_items": [{"product": self.product.pk, "serial_number": "CLIENT-SN-1"}],
            "repair_reason": "Screen not working",
            "vendor": self.supplier.pk,
        }
        payload.update(overrides)
        return payload

    def _reserved_unit_for_client(self, user, client_obj):
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        unit.status = ProductUnit.STATUS_RESERVED
        unit.save(update_fields=("status", "sold_date"))
        reservation = ReservationRecord.objects.create(
            reserved_for=client_obj.name,
            reserved_for_type=ReservationRecord.TYPE_CLIENT,
            reserved_for_client=client_obj,
            reserved_by=user,
        )
        item = ReservationItem.objects.create(
            reservation=reservation,
            product=self.product,
            product_unit=unit,
        )
        return unit, reservation, item

    # ---- Client Return / warranty repair flow ----

    def _flow_user(self):
        return self._user_with_permissions(
            "view_clientreturnrecord",
            "add_clientreturnrecord",
            "view_repairrecord",
            "add_repairrecord",
            "change_repairrecord",
            "view_deliveryrecord",
            "add_deliveryrecord",
            "change_deliveryrecord",
            "change_productunit",
        )

    def _post_return(self, unit_ids, resolution=ProductUnit.STATUS_AVAILABLE, **extra):
        return self.client.post(
            "/api/stock/client-returns/",
            {"resolution": resolution, "unit_ids": unit_ids, **extra},
            content_type="application/json",
        )

    def _warranty_repair(self):
        """A sold unit returned to repair, with its repair record."""
        unit, delivery, _item = self._sold_unit_with_delivery()
        response = self._post_return(
            [unit.pk], ProductUnit.STATUS_REPAIR, repair_vendor=self.supplier.pk
        )
        self.assertEqual(response.status_code, 201, response.content)
        return unit, delivery, RepairRecord.objects.get(
            client_return_id=response.json()["id"]
        )

    def _resolve_repair(self, repair, resolution):
        return self.client.post(
            f"/api/stock/repairs/{repair.pk}/resolve/",
            {"resolution": resolution, "resolution_notes": "Checked"},
            content_type="application/json",
        )


class StaffStockTestMixin:
    """Shared data for stock meant for an office employee."""

    def setUp(self):
        category = Category.objects.create(name="Scanners")
        brand = Brand.objects.create(brandname="Zebra")
        model = ProductModel.objects.create(brand=brand, modelname="DS22")
        self.product = Product.objects.create(descript="Zebra scanner", category=category, model=model)
        self.employee = InternalParty.objects.create(kind=InternalParty.KIND_EMPLOYEE, name="Rami")
        self.user = User.objects.create_user(username="stock-staff", password="test-pass")

    def _unit(self, serial, status=ProductUnit.STATUS_AVAILABLE):
        return ProductUnit.objects.create(product=self.product, serial_number=serial, status=status)

    def _movements(self, unit):
        """The unit's movement types, oldest first."""
        rows = StockMovement.objects.filter(product_unit=unit).order_by("movement_date", "crdate", "pk")
        return [row.movement_type for row in rows]

    def _login(self, *codenames):
        """A user holding exactly these permissions; call again to change them."""
        user, _created = User.objects.get_or_create(username="limited-staff")
        user.groups.clear()
        user.user_permissions.set(Permission.objects.filter(codename__in=codenames))
        self.client.force_login(User.objects.get(pk=user.pk))


class UpgradeTrackingTestCase(TestCase):
    """Users and helpers shared by the upgrade tracking tests."""

    def setUp(self):
        self.viewer = self._member("up-viewer", "Viewer")
        self.support = self._member("up-support", "IT Support")
        self.acme = Client.objects.create(name="Acme")
        self.u741 = Updater.objects.create(number="741")

    def _member(self, username, group):
        user = User.objects.create_user(username=username, password="test-pass")
        user.groups.set([Group.objects.get(name=group)])
        return user

    def _user(self, username, *codenames):
        user = User.objects.create_user(username=username, password="test-pass")
        user.groups.clear()
        for codename in codenames:
            user.user_permissions.add(Permission.objects.get(codename=codename))
        return user

    def _post(self, url, data):
        return self.client.post(url, data, content_type="application/json")

    def _patch(self, url, data):
        return self.client.patch(url, data, content_type="application/json")

    def _upgrade(self, client=None, **fields):
        client = client or self.acme
        fields.setdefault("updater", self.u741)
        return ClientUpgradeRecord.objects.create(client=client, client_name=client.name, **fields)


class ClientRequestTestCase(StaffStockTestMixin, TestCase):
    """Two clients, two products and a supplier for the client request tests.
    self.product is the "Zebra scanner" of the mixin; self.pos is the second one."""

    def setUp(self):
        super().setUp()
        self.acme = Client.objects.create(name="Acme")
        self.beta = Client.objects.create(name="Beta")
        category = Category.objects.create(name="Terminals")
        brand = Brand.objects.create(brandname="Sunmi")
        model = ProductModel.objects.create(brand=brand, modelname="T2")
        self.pos = Product.objects.create(descript="Sunmi POS", category=category, model=model)
        self.supplier = Supplier.objects.create(name="Parts Co")
        self.today = timezone.localdate()

    def _request(self, client=None, lines=None, **fields):
        if lines is None:
            lines = [(self.product, 1)]
        return create_client_request(
            client=client or self.acme,
            lines=[{"product": product, "quantity": quantity} for product, quantity in lines],
            created_by=self.user,
            **fields,
        )

    def _line(self, request, product=None):
        return request.lines.get(isactive=True, product=product or self.product)

    def _advance(self, request, to_stage, **fields):
        return advance_client_request(request, to_stage=to_stage, changed_by=self.user, **fields)

    def _order(self, request):
        day = request.request_date
        self._advance(request, "waiting_po", po_sent_date=day)
        self._advance(request, "po_approved", po_approved_date=day, po_number="PO-1")
        return self._advance(
            request, "ordered", order_date=day, supplier=self.supplier, expected_date=day
        )

    def _reserve(self, request, units, line=None):
        return reserve_client_request_stock(
            request,
            selections=[{"line": line or self._line(request), "unit_ids": [u.pk for u in units]}],
            reserved_by=self.user,
        )

    def _receive(self, *lines, **fields):
        """lines: (request line, [serials])."""
        return create_receiving_record(
            items=[
                {
                    "product": line.product,
                    "quantity": len(serials),
                    "serial_numbers": list(serials),
                    "request_line": line,
                }
                for line, serials in lines
            ],
            supplier=self.supplier,
            created_by=self.user,
            **fields,
        )

    def _deliver(self, reservation, client=None):
        return create_delivery_record(
            unit_ids=[item.product_unit_id for item in reservation.items.all()],
            from_reservation=reservation,
            client=client,
            created_by=self.user,
        )

    def _status(self, request):
        request.refresh_from_db()
        return request.status

    def _progress(self, line):
        return client_request_line_progress([line])[line.pk]

    def _history(self, request):
        return {
            (row.field_label, row.old_value, row.new_value)
            for row in RecordChange.objects.filter(
                record_type="client_request", record_id=request.pk
            )
        }

    def _unit_by_serial(self, serial):
        return ProductUnit.objects.get(serial_number=serial)
