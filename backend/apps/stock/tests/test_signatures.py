import base64
from io import BytesIO
from unittest.mock import patch

from django.contrib import admin
from django.contrib.auth.models import Group, Permission, User
from django.core.exceptions import ValidationError
from django.test import RequestFactory, TestCase, override_settings
from PIL import Image

from ..models import (
    Brand,
    Category,
    ClientReturnRecord,
    DeliveryRecord,
    IssueRecord,
    Product,
    ProductModel,
    ProductUnit,
    ReceivingRecord,
    RecordChange,
    RecordSignature,
    StockMovement,
)


class SignatureModelTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(username="signer", password="test-pass")
        category = Category.objects.create(name="Laser")
        brand = Brand.objects.create(brandname="Canon")
        model = ProductModel.objects.create(brand=brand, modelname="L100")
        self.product = Product.objects.create(descript="Printer", category=category, model=model)
        self.unit = ProductUnit.objects.create(
            product=self.product, serial_number="SIG-1", status=ProductUnit.STATUS_AVAILABLE
        )
        self.delivery = DeliveryRecord.objects.create(customer_name="Acme")

    @staticmethod
    def _png_bytes(size=(200, 80), draw=True, fmt="PNG", mode="RGBA"):
        background = (255, 255, 255, 0) if mode == "RGBA" else (255, 255, 255)
        image = Image.new(mode, size, background)
        if draw:
            for x in range(10, 60):
                image.putpixel((x, 20), (0, 0, 0, 255) if mode == "RGBA" else (0, 0, 0))
        buffer = BytesIO()
        image.save(buffer, format=fmt)
        return buffer.getvalue()

    def _data_url(self, **kwargs):
        return "data:image/png;base64," + base64.b64encode(self._png_bytes(**kwargs)).decode()

    def _add(self, image=None, **kwargs):
        from ..signatures import add_record_signature

        params = dict(
            record_type="delivery", record_id=self.delivery.pk, signer_name="Sam",
            image=self._data_url() if image is None else image,
        )
        params.update(kwargs)
        return add_record_signature(**params)

    def test_valid_png_saved_with_history_row(self):
        from ..models import RecordSignature

        signature = self._add(signer_name=" Sam ", role_label="Receiver", captured_by=self.user)
        self.assertEqual(RecordSignature.objects.count(), 1)
        self.assertEqual(signature.record_number, self.delivery.delivery_number)
        self.assertEqual(signature.signer_name, "Sam")
        self.assertTrue(bytes(signature.image).startswith(b"\x89PNG"))
        change = RecordChange.objects.get(record_type="delivery", record_id=self.delivery.pk)
        self.assertEqual(change.field_label, "Signature added")
        self.assertEqual(change.old_value, "")
        self.assertEqual(change.new_value, "Sam (Receiver)")
        self.assertEqual(change.changed_by, self.user)

    def test_blank_or_whitespace_signer_name_rejected(self):
        from ..models import RecordSignature

        for name in ("", "   "):
            with self.assertRaises(ValidationError):
                self._add(signer_name=name)
        self.assertEqual(RecordSignature.objects.count(), 0)

    def test_oversize_rejected(self):
        big = self._png_bytes() + b"\0" * 205000
        with self.assertRaises(ValidationError):
            self._add(image=base64.b64encode(big).decode())

    def test_non_png_rejected(self):
        jpeg = self._png_bytes(fmt="JPEG", mode="RGB")
        with self.assertRaises(ValidationError):
            self._add(image=base64.b64encode(jpeg).decode())

    def test_corrupt_png_rejected(self):
        with self.assertRaises(ValidationError):
            self._add(image=base64.b64encode(b"\x89PNG\r\n\x1a\nnot really").decode())
        with self.assertRaises(ValidationError):
            self._add(image="!!!not base64!!!")
        with self.assertRaises(ValidationError):
            self._add(image="")

    def test_blank_png_rejected(self):
        with self.assertRaises(ValidationError):
            self._add(image=self._data_url(draw=False))

    def test_dimensions_rejected(self):
        with self.assertRaises(ValidationError):
            self._add(image=self._data_url(size=(1700, 100)))
        with self.assertRaises(ValidationError):
            self._add(image=self._data_url(size=(100, 900)))

    def test_bare_base64_and_data_url_with_whitespace_accepted(self):
        bare = base64.b64encode(self._png_bytes()).decode()
        self._add(image=bare)
        spaced = "data:image/png;base64," + "\n".join(
            bare[i:i + 60] for i in range(0, len(bare), 60)
        )
        self._add(image="  " + spaced + "  ")

    def test_reservation_and_repair_records_can_be_signed(self):
        from ..models import RepairRecord, ReservationRecord

        reservation = ReservationRecord.objects.create(reserved_for="Acme")
        repair = RepairRecord.objects.create(repair_reason="Screen")
        self._add(record_type="reservation", record_id=reservation.pk)
        self._add(record_type="repair", record_id=repair.pk)
        numbers = set(RecordSignature.objects.values_list("record_number", flat=True))
        self.assertEqual(numbers, {reservation.reservation_number, repair.repair_number})

    def test_unknown_type_rejected(self):
        with self.assertRaises(ValidationError):
            self._add(record_type="removal")

    def test_missing_record_raises_lookup_error(self):
        with self.assertRaises(LookupError):
            self._add(record_id=999999)

    def test_cancelled_record_can_be_signed(self):
        self.delivery.status = DeliveryRecord.STATUS_CANCELLED
        self.delivery.save()
        signature = self._add()
        self.assertIsNotNone(signature.pk)

    def test_no_stock_side_effects(self):
        number = self.delivery.delivery_number
        status = self.delivery.status
        movements = StockMovement.objects.count()
        self._add()
        self.unit.refresh_from_db()
        self.delivery.refresh_from_db()
        self.assertEqual(self.unit.status, ProductUnit.STATUS_AVAILABLE)
        self.assertEqual(StockMovement.objects.count(), movements)
        self.assertEqual(self.delivery.status, status)
        self.assertEqual(self.delivery.delivery_number, number)

    def test_history_failure_rolls_back(self):
        from ..models import RecordSignature

        with patch("apps.stock.signatures.log_record_changes", side_effect=RuntimeError("boom")):
            with self.assertRaises(RuntimeError):
                self._add()
        self.assertEqual(RecordSignature.objects.count(), 0)


class SignatureAPITests(TestCase):
    def setUp(self):
        from apps.stock.roles import prepare_bimpos_groups

        prepare_bimpos_groups()
        self.viewer = User.objects.create_user(username="sig-viewer", password="test-pass")
        self.viewer.groups.set(Group.objects.filter(name="Viewer"))
        self.support = User.objects.create_user(username="sig-support", password="test-pass")
        self.support.groups.set(Group.objects.filter(name="IT Support"))
        category = Category.objects.create(name="Laser")
        brand = Brand.objects.create(brandname="Canon")
        model = ProductModel.objects.create(brand=brand, modelname="L100")
        product = Product.objects.create(descript="Printer", category=category, model=model)
        self.unit = ProductUnit.objects.create(
            product=product, serial_number="SIGAPI-1", status=ProductUnit.STATUS_AVAILABLE
        )
        self.delivery = DeliveryRecord.objects.create(customer_name="Acme")

    def _data_url(self, draw=True):
        image = Image.new("RGBA", (200, 80), (255, 255, 255, 0))
        if draw:
            for x in range(10, 60):
                image.putpixel((x, 20), (0, 0, 0, 255))
        buffer = BytesIO()
        image.save(buffer, format="PNG")
        return "data:image/png;base64," + base64.b64encode(buffer.getvalue()).decode()

    def _body(self, **extra):
        body = {"type": "delivery", "id": self.delivery.pk, "image": self._data_url(), "signer_name": "Sam"}
        body.update(extra)
        return body

    def _post(self, body=None):
        return self.client.post(
            "/api/stock/signatures/", self._body() if body is None else body, content_type="application/json"
        )

    def _list(self, type_="delivery", id_=None):
        return self.client.get("/api/stock/signatures/", {"type": type_, "id": id_ or self.delivery.pk})

    def _as_user(self, name, *codenames):
        user = User.objects.create_user(username=name, password="test-pass")
        user.groups.clear()
        user.user_permissions.set(Permission.objects.filter(codename__in=codenames))
        self.client.force_login(user)
        return user

    def test_viewer_can_list_and_fetch_image_but_not_post(self):
        self.client.force_login(self.support)
        created = self._post(self._body(signer_name="Sam", role_label="Receiver"))
        self.assertEqual(created.status_code, 201)
        self.client.force_login(self.viewer)
        listing = self._list()
        self.assertEqual(listing.status_code, 200)
        self.assertEqual(len(listing.json()), 1)
        image = self.client.get(f"/api/stock/signatures/{created.json()['id']}/image/")
        self.assertEqual(image.status_code, 200)
        self.assertEqual(self._post({}).status_code, 403)
        self.assertEqual(self._post().status_code, 403)

    def test_delivery_detail_payload_carries_receiver_name_for_the_note(self):
        self.delivery.receiver_name = "Hassan"
        self.delivery.save(update_fields=["receiver_name"])
        self.client.force_login(self.viewer)
        response = self.client.get(f"/api/stock/deliveries/{self.delivery.pk}/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["receiver_name"], "Hassan")

    def test_it_support_post_returns_shape_without_image_bytes(self):
        self.client.force_login(self.support)
        response = self._post(self._body(signer_name=" Sam ", role_label="Receiver"))
        self.assertEqual(response.status_code, 201)
        data = response.json()
        self.assertEqual(
            set(data),
            {"id", "record_type", "record_id", "record_number", "signer_name", "role_label",
             "signed_at", "captured_by", "image_url"},
        )
        self.assertEqual(data["signer_name"], "Sam")
        self.assertEqual(data["record_number"], self.delivery.delivery_number)
        self.assertEqual(data["captured_by"], "sig-support")
        self.assertEqual(data["image_url"], f"/api/stock/signatures/{data['id']}/image/")
        self.assertNotIn("base64", response.content.decode())

    def test_anonymous_is_refused(self):
        self.assertIn(self._list().status_code, (401, 403))
        self.assertIn(self._post().status_code, (401, 403))
        self.assertIn(self.client.get("/api/stock/signatures/1/image/").status_code, (401, 403))

    def test_missing_type_view_permission_is_refused_everywhere(self):
        self.client.force_login(self.support)
        pk = self._post().json()["id"]
        self._as_user("no-delivery-view", "view_recordsignature", "add_recordsignature")
        self.assertEqual(self._list().status_code, 403)
        self.assertEqual(self.client.get(f"/api/stock/signatures/{pk}/image/").status_code, 403)
        self.assertEqual(self._post().status_code, 403)

    def test_missing_signature_permission_is_refused(self):
        self._as_user("only-delivery-view", "view_deliveryrecord")
        self.assertEqual(self._list().status_code, 403)
        self.assertEqual(self._post({}).status_code, 403)

    def test_update_and_delete_are_not_allowed(self):
        self.client.force_login(self.support)
        pk = self._post().json()["id"]
        for url in ("/api/stock/signatures/", f"/api/stock/signatures/{pk}/image/"):
            for method in ("put", "patch", "delete"):
                response = getattr(self.client, method)(url, {}, content_type="application/json")
                self.assertEqual(response.status_code, 405, f"{method} {url}")

    def test_validation_errors_are_400(self):
        self.client.force_login(self.support)
        self.assertEqual(self._post({}).status_code, 400)
        self.assertEqual(self._post(self._body(type="removal")).status_code, 400)
        self.assertEqual(self._post(self._body(type="")).status_code, 400)
        self.assertEqual(self._post(self._body(id="abc")).status_code, 400)
        self.assertEqual(self._post(self._body(image="")).status_code, 400)
        self.assertEqual(self._post(self._body(image="!!!")).status_code, 400)
        self.assertEqual(self._post(self._body(image=self._data_url(draw=False))).status_code, 400)
        self.assertEqual(self._post(self._body(signer_name="x" * 151)).status_code, 400)
        for blank in ("", "   ", None):
            self.assertEqual(self._post(self._body(signer_name=blank)).status_code, 400)
        body = self._body()
        del body["signer_name"]
        self.assertEqual(self._post(body).status_code, 400)
        self.assertEqual(self._post(self._body(role_label="x" * 51)).status_code, 400)
        self.assertEqual(self._list(type_="removal").status_code, 400)
        self.assertEqual(self.client.get("/api/stock/signatures/").status_code, 400)

    def test_missing_record_is_404_before_bad_image(self):
        self.client.force_login(self.support)
        self.assertEqual(self._post(self._body(id=999999)).status_code, 404)
        self.assertEqual(self._post(self._body(id=999999, image="")).status_code, 404)
        self.assertEqual(self.client.get("/api/stock/signatures/999999/image/").status_code, 404)

    def test_listed_oldest_first(self):
        self.client.force_login(self.support)
        first = self._post(self._body(signer_name="First")).json()["id"]
        second = self._post(self._body(signer_name="Second")).json()["id"]
        self.assertEqual([row["id"] for row in self._list().json()], [first, second])

    def test_image_response_headers(self):
        self.client.force_login(self.support)
        pk = self._post().json()["id"]
        response = self.client.get(f"/api/stock/signatures/{pk}/image/")
        self.assertEqual(response["Content-Type"], "image/png")
        self.assertIn("no-store", response["Cache-Control"])
        self.assertTrue(response.content.startswith(b"\x89PNG"))

    def test_role_permissions(self):
        viewer_perms = {p.split(".")[-1] for p in self.viewer.get_all_permissions()}
        support_perms = {p.split(".")[-1] for p in self.support.get_all_permissions()}
        self.assertIn("view_recordsignature", viewer_perms)
        self.assertNotIn("add_recordsignature", viewer_perms)
        self.assertIn("add_recordsignature", support_perms)
        self.assertNotIn("delete_recordsignature", support_perms)

    def test_cancelled_delivery_can_still_be_signed_and_listed(self):
        from apps.stock import services

        delivery = services.create_delivery_record(unit_ids=[self.unit.pk], client_name_input="Acme")
        services.cancel_delivery_record(delivery, cancel_reason="Test")
        self.client.force_login(self.support)
        response = self._post(self._body(id=delivery.pk))
        self.assertEqual(response.status_code, 201)
        self.assertEqual(len(self._list(id_=delivery.pk).json()), 1)

    def test_no_stock_side_effects_through_api(self):
        self.client.force_login(self.support)
        movements = StockMovement.objects.count()
        self._post()
        self.unit.refresh_from_db()
        self.assertEqual(self.unit.status, ProductUnit.STATUS_AVAILABLE)
        self.assertEqual(StockMovement.objects.count(), movements)

    def test_history_row_visible_through_record_history(self):
        self.client.force_login(self.support)
        self._post(self._body(signer_name="Sam", role_label="Receiver"))
        self.client.force_login(self.viewer)
        rows = self.client.get(
            "/api/stock/record-history/", {"type": "delivery", "id": self.delivery.pk}
        ).json()
        self.assertEqual(rows[0]["field_label"], "Signature added")
        self.assertEqual(rows[0]["new_value"], "Sam (Receiver)")

    @override_settings(
        STORAGES={
            "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
            "staticfiles": {"BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage"},
        }
    )
    def test_initial_data_permissions_and_api_url(self):
        self.client.force_login(self.viewer)
        data = self.client.get("/").context["initial_data"]
        self.assertTrue(data["permissions"]["canViewSignature"])
        self.assertFalse(data["permissions"]["canAddSignature"])
        self.assertEqual(data["api"]["signatures"], "/api/stock/signatures/")
        self.client.force_login(self.support)
        data = self.client.get("/").context["initial_data"]
        self.assertTrue(data["permissions"]["canAddSignature"])


    def test_admin_is_read_only(self):
        model_admin = admin.site._registry[RecordSignature]
        request = RequestFactory().get("/")
        request.user = User.objects.create_superuser("sig-root", "r@example.com", "pw")
        self.assertFalse(model_admin.has_add_permission(request))
        self.assertFalse(model_admin.has_change_permission(request))
        self.assertFalse(model_admin.has_delete_permission(request))

    def test_each_signable_type_creates_and_lists_with_its_number(self):
        records = {
            "receiving": (ReceivingRecord.objects.create(), "receiving_number"),
            "issue": (IssueRecord.objects.create(issued_to="Alex"), "issue_number"),
            "client_return": (ClientReturnRecord.objects.create(), "return_number"),
        }
        self.client.force_login(self.support)
        for record_type, (record, attr) in records.items():
            response = self._post(self._body(type=record_type, id=record.pk))
            self.assertEqual(response.status_code, 201, record_type)
            self.assertEqual(response.json()["record_number"], getattr(record, attr))
            rows = self._list(type_=record_type, id_=record.pk).json()
            self.assertEqual(len(rows), 1)
            self.assertEqual(rows[0]["record_type"], record_type)

    def test_boundary_dimensions_accepted(self):
        image = Image.new("RGBA", (1600, 800), (255, 255, 255, 0))
        image.putpixel((5, 5), (0, 0, 0, 255))
        buffer = BytesIO()
        image.save(buffer, format="PNG")
        self.client.force_login(self.support)
        body = self._body(image=base64.b64encode(buffer.getvalue()).decode())
        self.assertEqual(self._post(body).status_code, 201)

    def test_payload_at_size_cap_accepted_and_one_over_rejected(self):
        from ..signatures import MAX_IMAGE_BYTES

        base = base64.b64decode(self._data_url().split(",", 1)[1])
        self.client.force_login(self.support)
        at_cap = base + b"\0" * (MAX_IMAGE_BYTES - len(base))
        over = at_cap + b"\0"
        self.assertEqual(self._post(self._body(image=base64.b64encode(at_cap).decode())).status_code, 201)
        self.assertEqual(self._post(self._body(image=base64.b64encode(over).decode())).status_code, 400)

    def test_malformed_json_from_viewer_is_403(self):
        self.client.force_login(self.viewer)
        response = self.client.post("/api/stock/signatures/", "{not json", content_type="application/json")
        self.assertEqual(response.status_code, 403)

    def test_image_route_hides_existence_from_unauthorised_user(self):
        self.client.force_login(self.support)
        pk = self._post().json()["id"]
        self._as_user("no-sig-perms")
        self.assertEqual(self.client.get(f"/api/stock/signatures/{pk}/image/").status_code, 403)
        self.assertEqual(self.client.get("/api/stock/signatures/999999/image/").status_code, 403)
