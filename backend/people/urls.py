from django.urls import path

from . import views

app_name = "people"

urlpatterns = [
    path("people/", views.PeopleListView.as_view(), name="list"),
    path("people/<int:pk>/", views.PersonDetailView.as_view(), name="detail"),
    path("people/<int:pk>/invite/", views.InviteView.as_view(), name="invite"),
    path("people/<int:pk>/revoke/", views.RevokeView.as_view(), name="revoke"),
    path("invitations/lookup/", views.InvitationLookupView.as_view(), name="invitation-lookup"),
    path("invitations/accept/", views.InvitationRespondView.as_view(), name="invitation-accept"),
    path("invitations/decline/", views.InvitationDeclineView.as_view(), name="invitation-decline"),
    path("invitations/trusted-by/", views.TrustedByView.as_view(), name="trusted-by"),
]
