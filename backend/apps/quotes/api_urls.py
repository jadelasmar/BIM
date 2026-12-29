from django.urls import path

from . import api_views

urlpatterns = [
    path("incoming/", api_views.IncomingQuotationListAPIView.as_view(), name="api_incoming_quotations"),
    path("incoming/upload/", api_views.IncomingQuotationUploadAPIView.as_view(), name="api_incoming_quotation_upload"),
    path("incoming/<int:pk>/", api_views.IncomingQuotationDetailAPIView.as_view(), name="api_incoming_quotation"),
    path(
        "incoming/<int:pk>/create-request/",
        api_views.IncomingQuotationCreateRequestAPIView.as_view(),
        name="api_incoming_quotation_create_request",
    ),
    path(
        "incoming/<int:pk>/link-request/",
        api_views.IncomingQuotationLinkRequestAPIView.as_view(),
        name="api_incoming_quotation_link_request",
    ),
    path(
        "incoming/<int:pk>/dismiss/",
        api_views.IncomingQuotationDismissAPIView.as_view(),
        name="api_incoming_quotation_dismiss",
    ),
    path(
        "incoming/<int:pk>/suggestions/",
        api_views.IncomingQuotationSuggestionsAPIView.as_view(),
        name="api_incoming_quotation_suggestions",
    ),
]
