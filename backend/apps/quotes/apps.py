from django.apps import AppConfig
from django.db.models.signals import post_migrate


class QuotesConfig(AppConfig):
    name = "apps.quotes"
    label = "bim_quotes"
    verbose_name = "Quotation import"

    def ready(self):
        # This app's permissions exist only once its own post_migrate has run,
        # so the role groups are prepared again after it.
        from apps.stock.apps import prepare_bimpos_roles

        post_migrate.connect(
            prepare_bimpos_roles,
            sender=self,
            dispatch_uid="bim_quotes.prepare_bimpos_roles",
        )
