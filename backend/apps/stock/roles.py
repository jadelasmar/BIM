from django.contrib.auth.models import Group, Permission

from .constants import APP_LABEL, QUOTES_APP_LABEL

BIMPOS_GROUPS = ("Administrator", "IT Support", "Viewer")
LEGACY_GROUPS = ("Operations Manager",)
# Updaters, upgrade history and client requests are kept for good: no group may
# delete them.
NEVER_GRANTED = (
    "delete_updater",
    "delete_clientupgraderecord",
    "delete_clientrequest",
    "delete_clientrequestline",
    # Kept so an email is never imported twice.
    "delete_incomingquotation",
    # Remembered wording is changed only by the review flow, never by a role.
    "add_quotationalias",
    "change_quotationalias",
    "delete_quotationalias",
    "view_quotationalias",
)
# Corrections only the Administrator group may make.
ADMIN_ONLY = ("step_back_clientrequest",)


def prepare_bimpos_groups():
    # The quotation import (apps.quotes) is part of the same roles.
    stock_permissions = Permission.objects.filter(
        content_type__app_label__in=(APP_LABEL, QUOTES_APP_LABEL),
    ).exclude(codename__in=NEVER_GRANTED)
    stock_view_permissions = stock_permissions.filter(codename__startswith="view_")
    stock_support_permissions = stock_permissions.exclude(
        codename__startswith="delete_"
    ).exclude(codename__in=ADMIN_ONLY)

    Group.objects.filter(name__in=LEGACY_GROUPS).delete()

    administrator_group, _ = Group.objects.get_or_create(name="Administrator")
    administrator_group.permissions.set(stock_permissions)

    it_support_group, _ = Group.objects.get_or_create(name="IT Support")
    it_support_group.permissions.set(stock_support_permissions)

    viewer_group, _ = Group.objects.get_or_create(name="Viewer")
    viewer_group.permissions.set(stock_view_permissions)

    return Group.objects.filter(name__in=BIMPOS_GROUPS)
