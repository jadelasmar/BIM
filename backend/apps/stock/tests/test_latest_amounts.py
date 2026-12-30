from decimal import Decimal

from apps.stock.models import DeliveryItem, DeliveryRecord, Product, ProductUnit
from apps.stock.tests.test_client_requests import ClientRequestTestCase


class LatestAmountTests(ClientRequestTestCase):
    def _amounts(self):
        product = Product.objects.get(pk=self.product.pk)
        return product.last_cost, product.last_sale_price

    def test_the_newest_cost_and_sale_price_stay_on_the_product(self):
        first = ProductUnit.objects.create(product=self.product, serial_number="A1", cost=Decimal("10"))
        ProductUnit.objects.create(product=self.product, serial_number="A2", cost=Decimal("12"))
        ProductUnit.objects.create(product=self.product, serial_number="A3")
        delivery = DeliveryRecord.objects.create(customer_name="Makhlouf")
        DeliveryItem.objects.create(delivery=delivery, product_unit=first, sale_price=Decimal("20"))
        # A later status change on an older unit does not bring its cost back.
        first.save()
        self.assertEqual(self._amounts(), (Decimal("12"), Decimal("20")))

    def test_the_po_email_price_is_kept_on_the_product(self):
        request = self._request()
        self._advance(
            request,
            "waiting_po",
            po_sent_date=self.today,
            line_prices=[{"line": self._line(request).pk, "price": "450"}],
        )
        self.assertEqual(self._amounts()[1], Decimal("450"))
