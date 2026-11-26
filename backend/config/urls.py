from django.urls import include, path

urlpatterns = [
    path("api/v1/", include("core.urls")),
    path("api/v1/auth/", include("accounts.urls")),
    path("api/v1/inventory/", include("inventory.urls")),
    path("api/v1/", include("people.urls")),
    path("api/v1/documents/", include("documents.urls")),
    path("api/v1/packages/", include("packages.urls")),
    path("api/v1/", include("continuity.urls")),
    path("api/v1/", include("contracts.urls")),
    path("api/v1/", include("exports.urls")),
    path("api/v1/", include("planning.urls")),
    path("api/v1/alerts/", include("alerts.urls")),
    path("api/v1/guidance/", include("guidance.urls")),
]

handler404 = "core.errors.not_found"
handler500 = "core.errors.server_error"
