from django.urls import path

from . import views

app_name = "contracts"

urlpatterns = [
    path("service/", views.MyContractView.as_view(), name="mine"),
    path("service/simulate-payment/", views.SimulatePaymentView.as_view(), name="simulate-payment"),
    path("service/activate-policy/", views.ActivatePolicyView.as_view(), name="activate-policy"),
    path("insurer/policies/", views.InsurerPoliciesView.as_view(), name="insurer-policies"),
]
