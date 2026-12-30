from django.urls import path

from . import api_views

app_name = "bim_stock_api"

urlpatterns = [
    path("search/", api_views.GlobalSearchAPIView.as_view(), name="search"),
    path("serial-lookup/", api_views.SerialLookupAPIView.as_view(), name="serial-lookup"),
    path("serial-lookup/<int:pk>/", api_views.SerialHistoryAPIView.as_view(), name="serial-history"),
    path("recent-activity/", api_views.RecentActivityAPIView.as_view(), name="recent-activity"),
    path("summary/", api_views.InventorySummaryAPIView.as_view(), name="summary"),
    path("products/", api_views.ProductListCreateAPIView.as_view(), name="products"),
    path(
        "products/<int:pk>/",
        api_views.ProductDetailAPIView.as_view(),
        name="product-detail",
    ),
    path(
        "products/<int:pk>/movements/",
        api_views.ProductStockMovementListAPIView.as_view(),
        name="product-movements",
    ),
    path(
        "product-units/",
        api_views.ProductUnitListCreateAPIView.as_view(),
        name="product-units",
    ),
    path(
        "product-units/<int:pk>/",
        api_views.ProductUnitDetailAPIView.as_view(),
        name="product-unit-detail",
    ),
    path(
        "product-units/<int:pk>/details/",
        api_views.ProductUnitCorrectionAPIView.as_view(),
        name="product-unit-details",
    ),
    path(
        "deliveries/",
        api_views.DeliveryRecordListCreateAPIView.as_view(),
        name="deliveries",
    ),
    path(
        "deliveries/<int:pk>/cancel/",
        api_views.DeliveryRecordCancelAPIView.as_view(),
        name="delivery-cancel",
    ),
    path(
        "deliveries/<int:pk>/",
        api_views.DeliveryRecordDetailAPIView.as_view(),
        name="delivery-detail",
    ),
    path(
        "reservations/",
        api_views.ReservationRecordListCreateAPIView.as_view(),
        name="reservations",
    ),
    path(
        "reservations/<int:pk>/release/",
        api_views.ReservationRecordReleaseAPIView.as_view(),
        name="reservation-release",
    ),
    path(
        "reservations/<int:pk>/cancel/",
        api_views.ReservationRecordCancelAPIView.as_view(),
        name="reservation-cancel",
    ),
    path(
        "reservations/<int:pk>/",
        api_views.ReservationRecordDetailAPIView.as_view(),
        name="reservation-detail",
    ),
    path(
        "issues/",
        api_views.IssueRecordListCreateAPIView.as_view(),
        name="issues",
    ),
    path(
        "issues/<int:pk>/return/",
        api_views.IssueRecordReturnAPIView.as_view(),
        name="issue-return",
    ),
    path(
        "issues/<int:pk>/",
        api_views.IssueRecordDetailAPIView.as_view(),
        name="issue-detail",
    ),
    path(
        "repairs/",
        api_views.RepairRecordListCreateAPIView.as_view(),
        name="repairs",
    ),
    path(
        "repairs/<int:pk>/resolve/",
        api_views.RepairRecordResolveAPIView.as_view(),
        name="repair-resolve",
    ),
    path(
        "repairs/<int:pk>/",
        api_views.RepairRecordDetailAPIView.as_view(),
        name="repair-detail",
    ),
    path(
        "removals/",
        api_views.RemovalRecordListCreateAPIView.as_view(),
        name="removals",
    ),
    path(
        "removals/<int:pk>/",
        api_views.RemovalRecordDetailAPIView.as_view(),
        name="removal-detail",
    ),
    path(
        "record-history/",
        api_views.RecordHistoryAPIView.as_view(),
        name="record-history",
    ),
    path(
        "signatures/",
        api_views.RecordSignatureListCreateAPIView.as_view(),
        name="signatures",
    ),
    path(
        "signatures/<int:pk>/image/",
        api_views.RecordSignatureImageAPIView.as_view(),
        name="signature-image",
    ),
    path(
        "client-requests/",
        api_views.ClientRequestListCreateAPIView.as_view(),
        name="client-requests",
    ),
    path(
        "client-requests/<int:pk>/advance/",
        api_views.ClientRequestAdvanceAPIView.as_view(),
        name="client-request-advance",
    ),
    path(
        "client-requests/<int:pk>/step-back/",
        api_views.ClientRequestStepBackAPIView.as_view(),
        name="client-request-step-back",
    ),
    path(
        "client-requests/<int:pk>/cancel/",
        api_views.ClientRequestCancelAPIView.as_view(),
        name="client-request-cancel",
    ),
    path(
        "client-requests/<int:pk>/use-reservation/",
        api_views.ClientRequestUseReservationAPIView.as_view(),
        name="client-request-use-reservation",
    ),
    path(
        "client-requests/<int:pk>/reserve/",
        api_views.ClientRequestReserveAPIView.as_view(),
        name="client-request-reserve",
    ),
    path(
        "client-requests/<int:pk>/",
        api_views.ClientRequestDetailAPIView.as_view(),
        name="client-request-detail",
    ),
    path("updaters/", api_views.UpdaterListCreateAPIView.as_view(), name="updaters"),
    path("updaters/<int:pk>/", api_views.UpdaterDetailAPIView.as_view(), name="updater-detail"),
    path(
        "updaters/<int:pk>/rollout/",
        api_views.UpdaterRolloutAPIView.as_view(),
        name="updater-rollout",
    ),
    path(
        "client-upgrades/",
        api_views.ClientUpgradeRecordListCreateAPIView.as_view(),
        name="client-upgrades",
    ),
    path(
        "client-upgrades/assignees/",
        api_views.ClientUpgradeAssigneeListAPIView.as_view(),
        name="client-upgrade-assignees",
    ),
    path(
        "client-upgrades/week/",
        api_views.ClientUpgradeWeekAPIView.as_view(),
        name="client-upgrade-week",
    ),
    path("activity/", api_views.ActivityLogAPIView.as_view(), name="activity"),
    path("reports/<str:kind>/", api_views.ReportAPIView.as_view(), name="report"),
    path(
        "client-upgrades/report/",
        api_views.ClientUpgradeReportAPIView.as_view(),
        name="client-upgrade-report",
    ),
    path(
        "client-upgrades/<int:pk>/calendar/",
        api_views.ClientUpgradeCalendarAPIView.as_view(),
        name="client-upgrade-calendar",
    ),
    path(
        "client-upgrades/<int:pk>/cancel/",
        api_views.ClientUpgradeRecordCancelAPIView.as_view(),
        name="client-upgrade-cancel",
    ),
    path(
        "client-upgrades/<int:pk>/",
        api_views.ClientUpgradeRecordDetailAPIView.as_view(),
        name="client-upgrade-detail",
    ),
    path(
        "client-returns/",
        api_views.ClientReturnRecordListCreateAPIView.as_view(),
        name="client-returns",
    ),
    path(
        "client-returns/<int:pk>/cancel/",
        api_views.ClientReturnRecordCancelAPIView.as_view(),
        name="client-return-cancel",
    ),
    path(
        "client-returns/<int:pk>/",
        api_views.ClientReturnRecordDetailAPIView.as_view(),
        name="client-return-detail",
    ),
    path(
        "receiving-records/",
        api_views.ReceivingRecordListCreateAPIView.as_view(),
        name="receiving-records",
    ),
    path(
        "receiving-records/<int:pk>/cancel/",
        api_views.ReceivingRecordCancelAPIView.as_view(),
        name="receiving-record-cancel",
    ),
    path(
        "receiving-records/<int:pk>/",
        api_views.ReceivingRecordDetailAPIView.as_view(),
        name="receiving-record-detail",
    ),
    path("product-groups/", api_views.ProductGroupListAPIView.as_view(), name="product-groups"),
    path(
        "product-groups/<int:pk>/",
        api_views.ProductGroupDetailAPIView.as_view(),
        name="product-group-detail",
    ),
    path("suppliers/", api_views.SupplierListAPIView.as_view(), name="suppliers"),
    path("suppliers/<int:pk>/", api_views.SupplierDetailAPIView.as_view(), name="supplier-detail"),
    path("clients/", api_views.ClientListCreateAPIView.as_view(), name="clients"),
    path("clients/duplicates/", api_views.ClientDuplicatesAPIView.as_view(), name="client-duplicates"),
    path("clients/tasklogger-sync/", api_views.ClientTaskloggerSyncAPIView.as_view(), name="client-tasklogger-sync"),
    path("clients/duplicates/old/", api_views.ClientDuplicatesOldAPIView.as_view(), name="client-duplicates-old"),
    path(
        "clients/duplicates/dismiss/",
        api_views.ClientDuplicateDismissAPIView.as_view(),
        name="client-duplicate-dismiss",
    ),
    path("clients/<int:pk>/", api_views.ClientDetailAPIView.as_view(), name="client-detail"),
    path("clients/<int:pk>/merge/", api_views.ClientMergeAPIView.as_view(), name="client-merge"),
    path(
        "clients/<int:pk>/upgrades/",
        api_views.ClientUpgradeHistoryAPIView.as_view(),
        name="client-upgrade-history",
    ),
    path(
        "client-returns/returnable-units/",
        api_views.ReturnableUnitsAPIView.as_view(),
        name="client-return-returnable-units",
    ),
    path(
        "client-returns/returnable-generic-groups/",
        api_views.ReturnableGenericGroupsAPIView.as_view(),
        name="client-return-returnable-generic-groups",
    ),
    path(
        "product-units/<int:pk>/journey/",
        api_views.ProductUnitJourneyAPIView.as_view(),
        name="product-unit-journey",
    ),
    path("employees/", api_views.EmployeeListCreateAPIView.as_view(), name="employees"),
    path("employees/tasklogger-sync/", api_views.EmployeeTaskloggerSyncAPIView.as_view(), name="employees-tasklogger-sync"),
    path("employees/<int:pk>/merge/", api_views.EmployeeMergeAPIView.as_view(), name="employee-merge"),
    path("employees/<int:pk>/", api_views.EmployeeDetailAPIView.as_view(), name="employee-detail"),
    path(
        "internal-parties/",
        api_views.InternalPartyListAPIView.as_view(),
        name="internal-parties",
    ),
    path("brands/", api_views.BrandListAPIView.as_view(), name="brands"),
    path("categories/", api_views.CategoryListAPIView.as_view(), name="categories"),
]
