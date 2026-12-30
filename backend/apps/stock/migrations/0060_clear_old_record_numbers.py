"""One-time cleanup asked for when numbers started coming from accounting's
email: blank the invoice, quotation and PO numbers on every record that exists
today. Each old value is written to the record's History first. Records, items,
units and stock movements are not touched."""

from django.db import migrations

# model, record type, record number field, ((field, History label), ...)
CLEARED = (
    ("DeliveryRecord", "delivery", "delivery_number", (("invoice_number", "Invoice / quotation number"),)),
    ("ReceivingRecord", "receiving", "receiving_number", (
        ("po_number", "Purchase Order #"),
        ("supplier_invoice_number", "Supplier Invoice #"),
    )),
    ("ClientRequest", "client_request", "request_number", (
        ("quotation_number", "Number"),
        ("po_number", "PO number"),
        ("invoice_number", "Invoice number"),
    )),
)


def clear_numbers(apps, schema_editor):
    RecordChange = apps.get_model("bim_stock", "RecordChange")
    for model_name, record_type, number_field, fields in CLEARED:
        model = apps.get_model("bim_stock", model_name)
        for record in model.objects.all().iterator():
            rows = [
                RecordChange(
                    record_type=record_type,
                    record_id=record.pk,
                    record_number=getattr(record, number_field),
                    field_label=label,
                    old_value=getattr(record, field),
                    new_value="",
                )
                for field, label in fields
                if getattr(record, field)
            ]
            if not rows:
                continue
            RecordChange.objects.bulk_create(rows)
            # update() so nothing else on the record changes.
            model.objects.filter(pk=record.pk).update(**{field: "" for field, _ in fields})


class Migration(migrations.Migration):

    dependencies = [("bim_stock", "0059_alter_clientrequest_quotation_number")]

    operations = [migrations.RunPython(clear_numbers, migrations.RunPython.noop)]
