from django.urls import path

from . import views

app_name = "continuity"

urlpatterns = [
    path("continuity/", views.ContinuityView.as_view(), name="plan"),
    path("continuity/confirm/", views.ConfirmView.as_view(), name="confirm"),
    path("review/cases/", views.ReviewListView.as_view(), name="review-list"),
    path("review/cases/<int:pk>/take/", views.ReviewActionView.as_view(action="take"), name="review-take"),
    path("review/cases/<int:pk>/approve/", views.ReviewActionView.as_view(action="approve"), name="review-approve"),
    path("review/cases/<int:pk>/reject/", views.ReviewActionView.as_view(action="reject"), name="review-reject"),
    path("received/", views.ReceivedListView.as_view(), name="received-list"),
    path("received/<int:pk>/", views.ReceivedDetailView.as_view(), name="received-detail"),
    path("received/<int:pk>/unlock/", views.ReceivedUnlockView.as_view(), name="received-unlock"),
    path("received/<int:pk>/secret/reveal/", views.ReceivedSecretView.as_view(), name="received-secret"),
    path("received/<int:pk>/documents/<int:doc_pk>/download/", views.ReceivedDocumentView.as_view(), name="received-document"),
]
