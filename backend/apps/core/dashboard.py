"""The Command Center's module dashboard: one summary card per module and one
Needs Attention list across all of them.

Every module contributes through a provider function (user -> {"section",
"attention"}) listed in DASHBOARD_PROVIDERS. When a new module is added, give
it a provider and list it here -- see the standing rule in CLAUDE.md.
"""

from apps.stock.dashboard import (
    NEEDS_ACTION_LIMIT,
    client_requests_dashboard,
    clients_dashboard,
    operations_dashboard,
    stock_dashboard,
)

from apps.quotes.dashboard import incoming_quotations_dashboard

from .backup_status import backup_dashboard

DASHBOARD_PROVIDERS = (
    stock_dashboard,
    operations_dashboard,
    client_requests_dashboard,
    incoming_quotations_dashboard,
    clients_dashboard,
    backup_dashboard,
)

# Red rows (out of stock, overdue) come before orange ones.
ATTENTION_TONE_ORDER = {"danger": 0, "warning": 1}


def build_dashboard(user):
    sections = []
    attention = []
    actions = []
    actions_total = 0
    actions_cover = []
    for provider in DASHBOARD_PROVIDERS:
        result = provider(user)
        if result.get("section"):
            sections.append(result["section"])
        attention.extend(result.get("attention", []))
        actions.extend(result.get("actions", []))
        actions_total += result.get("actionCount", 0)
        actions_cover.extend(result.get("actionsCover", []))
    attention.sort(key=lambda item: ATTENTION_TONE_ORDER.get(item["tone"], 2))
    # Needs action: red first, then the longest waiting.
    actions.sort(key=lambda item: (ATTENTION_TONE_ORDER.get(item["tone"], 2), -(item["days"] or 0)))
    return {
        "attention": attention,
        "sections": sections,
        "actions": actions[:NEEDS_ACTION_LIMIT],
        "actionsTotal": actions_total,
        # Attention rows whose records are already Needs action rows: the
        # Command Center leaves them out (the Operations page still shows them).
        "actionsCover": [key for key in actions_cover if any(item["key"] == key for item in attention)],
    }
