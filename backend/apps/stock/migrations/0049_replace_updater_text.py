from django.db import migrations


class Migration(migrations.Migration):
    """Drops the free-text updater (copied by 0048) and gives its name to the link."""

    dependencies = [
        ('bim_stock', '0048_link_upgrade_updaters'),
    ]

    operations = [
        migrations.RemoveField(
            model_name='clientupgraderecord',
            name='updater',
        ),
        migrations.RenameField(
            model_name='clientupgraderecord',
            old_name='updater_link',
            new_name='updater',
        ),
    ]
