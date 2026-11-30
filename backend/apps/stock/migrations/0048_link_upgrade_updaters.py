import re

from django.db import migrations

# Moves the free-text updater of client upgrades into the Updater catalogue: one
# Updater per distinct trimmed value, matched exactly. Values that look like the
# same updater written differently are reported and never merged. All matching is
# done in Python on purpose (no database-specific trim, case or regex rules), and
# the logic lives here because a migration must not depend on app code.
_NOT_ALNUM = re.compile(r"[\W_]+")
_PREFIX = re.compile(r"^(?:updater|update|upd|version|ver|no|v|u)(?=\d)")
_LEADING_ZEROS = re.compile(r"(?<!\d)0+(?=\d)")


def lookalike_key(value):
    """Equal for values that probably name the same updater: "741", "v741",
    "Ver. 741", "Updater 741", "0741"."""
    text = _NOT_ALNUM.sub("", value.casefold())
    text = _PREFIX.sub("", text)
    text = _LEADING_ZEROS.sub("", text)
    return text or value.casefold()


def plan_updater_mapping(rows):
    """rows: (pk, upgrade_number, free text). Returns the records per distinct
    trimmed value, the records with no value, and the look-alike value groups."""
    numbers = {}
    blank = []
    for pk, upgrade_number, text in rows:
        value = (text or "").strip()
        if value:
            numbers.setdefault(value, []).append((pk, upgrade_number, text))
        else:
            blank.append(upgrade_number)
    groups = {}
    for value in numbers:
        groups.setdefault(lookalike_key(value), []).append(value)
    return {
        "numbers": numbers,
        "blank": blank,
        "lookalikes": [values for values in groups.values() if len(values) > 1],
    }


def _report(plan, total):
    # ascii() keeps the report printable on any console, whatever the text holds.
    print(f"\n  updaters: {len(plan['numbers'])} distinct value(s) from {total} upgrade record(s).")
    for value, linked in plan["numbers"].items():
        records = []
        for _pk, upgrade_number, text in linked:
            written = f" (written {ascii(text)})" if text != value else ""
            records.append(f"{upgrade_number}{written}")
        print(f"    {ascii(value)} <- {len(linked)} record(s): {', '.join(records)}")
    if plan["blank"]:
        print(f"  {len(plan['blank'])} record(s) had no updater: {', '.join(plan['blank'])}")
    if plan["lookalikes"]:
        print("  Look-alike values, NOT merged (check and fix by hand):")
        for values in plan["lookalikes"]:
            print(f"    {', '.join(ascii(value) for value in values)}")
    else:
        print("  No look-alike values.")


def link_updaters(apps, schema_editor):
    Updater = apps.get_model("bim_stock", "Updater")
    Record = apps.get_model("bim_stock", "ClientUpgradeRecord")
    rows = list(Record.objects.order_by("pk").values_list("pk", "upgrade_number", "updater"))
    plan = plan_updater_mapping(rows)
    existing = {updater.number: updater for updater in Updater.objects.all()}
    for value, linked in plan["numbers"].items():
        updater = existing.get(value) or Updater.objects.create(number=value)
        ids = [pk for pk, _upgrade_number, _text in linked]
        for start in range(0, len(ids), 500):
            Record.objects.filter(pk__in=ids[start:start + 500]).update(updater_link=updater)
    _report(plan, len(rows))


def restore_updater_text(apps, schema_editor):
    Updater = apps.get_model("bim_stock", "Updater")
    Record = apps.get_model("bim_stock", "ClientUpgradeRecord")
    for updater in Updater.objects.all():
        Record.objects.filter(updater_link=updater).update(updater=updater.number)


class Migration(migrations.Migration):

    dependencies = [
        ('bim_stock', '0047_updater'),
    ]

    operations = [
        migrations.RunPython(link_updaters, restore_updater_text),
    ]
