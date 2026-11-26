from django.urls import path

from . import views

app_name = "planning"

urlpatterns = [
    path("people/<int:person_pk>/preview/", views.PreviewView.as_view(), name="preview"),
    path("readiness/", views.ReadinessView.as_view(), name="readiness"),
    path("guide/", views.OwnerGuideView.as_view(), name="guide"),
    path("received/<int:pk>/guide/", views.RecipientGuideView.as_view(), name="recipient-guide"),
]
