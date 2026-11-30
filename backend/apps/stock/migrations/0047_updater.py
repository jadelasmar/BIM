from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ('bim_stock', '0046_issuerecord_from_reservation'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name='Updater',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('number', models.CharField(max_length=50, unique=True)),
                ('release_date', models.DateField(blank=True, null=True)),
                ('notes', models.TextField(blank=True)),
                ('isactive', models.BooleanField(default=True)),
                ('crdate', models.DateTimeField(auto_now_add=True)),
                ('created_by', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='stock_updaters', to=settings.AUTH_USER_MODEL)),
            ],
            options={
                'ordering': ('-number',),
            },
        ),
        # Filled by 0048 from the free-text column, then renamed to "updater" by 0049.
        migrations.AddField(
            model_name='clientupgraderecord',
            name='updater_link',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='upgrade_records', to='bim_stock.updater'),
        ),
    ]
