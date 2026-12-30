from django.db import migrations, models


def fill_from_history(apps, schema_editor):
    Product = apps.get_model("bim_stock", "Product")
    ProductUnit = apps.get_model("bim_stock", "ProductUnit")
    DeliveryItem = apps.get_model("bim_stock", "DeliveryItem")
    for product in Product.objects.all().iterator():
        unit = ProductUnit.objects.filter(product=product, cost__gt=0).order_by("-pk").first()
        item = DeliveryItem.objects.filter(product=product, sale_price__gt=0).order_by("-pk").first()
        Product.objects.filter(pk=product.pk).update(
            last_cost=unit.cost if unit else None,
            last_sale_price=item.sale_price if item else None,
        )


class Migration(migrations.Migration):

    dependencies = [("bim_stock", "0060_clear_old_record_numbers")]

    operations = [
        migrations.AddField(
            model_name="product",
            name="last_cost",
            field=models.DecimalField(blank=True, decimal_places=2, max_digits=10, null=True),
        ),
        migrations.AddField(
            model_name="product",
            name="last_sale_price",
            field=models.DecimalField(blank=True, decimal_places=2, max_digits=10, null=True),
        ),
        migrations.RunPython(fill_from_history, migrations.RunPython.noop),
    ]
