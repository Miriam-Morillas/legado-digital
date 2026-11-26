from django.urls import path

from . import views

app_name = "core"

urlpatterns = [
    path("health/", views.HealthView.as_view(), name="health"),
    path("activity/events/", views.MyEventsView.as_view(), name="my-events"),
]
