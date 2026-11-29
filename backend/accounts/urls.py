from django.urls import path

from . import views

app_name = "accounts"

urlpatterns = [
    path("register/", views.RegisterView.as_view(), name="register"),
    path("login/", views.LoginView.as_view(), name="login"),
    path("login/mfa/", views.LoginMfaView.as_view(), name="login-mfa"),
    path("login/mfa/recovery/", views.MfaRecoveryRequestView.as_view(), name="mfa-recovery-request"),
    path("mfa/recovery/cancel/", views.MfaRecoveryCancelView.as_view(), name="mfa-recovery-cancel"),
    path("mfa/recovery/requests/", views.MfaRecoveryReviewListView.as_view(), name="mfa-recovery-list"),
    path("mfa/recovery/requests/<int:pk>/approve/", views.MfaRecoveryDecisionView.as_view(approve=True), name="mfa-recovery-approve"),
    path("mfa/recovery/requests/<int:pk>/reject/", views.MfaRecoveryDecisionView.as_view(approve=False), name="mfa-recovery-reject"),
    path("mfa/", views.MfaStatusView.as_view(), name="mfa"),
    path("mfa/setup/", views.MfaSetupView.as_view(), name="mfa-setup"),
    path("mfa/confirm/", views.MfaConfirmView.as_view(), name="mfa-confirm"),
    path("mfa/disable/", views.MfaDisableView.as_view(), name="mfa-disable"),
    path("mfa/backup-codes/", views.MfaBackupCodesView.as_view(), name="mfa-backup-codes"),
    path("logout/", views.LogoutView.as_view(), name="logout"),
    path("logout-all/", views.LogoutAllView.as_view(), name="logout-all"),
    path("me/", views.MeView.as_view(), name="me"),
    path("password/", views.PasswordChangeView.as_view(), name="password-change"),
    path("email/verification/", views.EmailVerificationRequestView.as_view(), name="email-verification"),
    path("email/verification/confirm/", views.EmailVerificationConfirmView.as_view(), name="email-verification-confirm"),
    path("recover/", views.RecoverView.as_view(), name="recover"),
    path("verify-password/", views.VerifyPasswordView.as_view(), name="verify-password"),
    path("recovery-code/", views.RecoveryCodeView.as_view(), name="recovery-code"),
    path("password-reset/", views.PasswordResetRequestView.as_view(), name="password-reset"),
    path("password-reset/confirm/", views.PasswordResetConfirmView.as_view(), name="password-reset-confirm"),
]
