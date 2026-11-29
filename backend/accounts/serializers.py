from django.contrib.auth import password_validation
from rest_framework import serializers

from .models import User, normalize_email


class UserSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = ["id", "email", "display_name", "role"]
        read_only_fields = fields


class RegisterSerializer(serializers.Serializer):
    email = serializers.EmailField(max_length=254)
    display_name = serializers.CharField(max_length=80, trim_whitespace=True)
    password = serializers.CharField(max_length=128, write_only=True, trim_whitespace=False)

    def validate_email(self, value):
        email = normalize_email(value)
        if User.objects.filter(email=email).exists():
            raise serializers.ValidationError("Ya hay una cuenta con este correo. Prueba a iniciar sesión.")
        return email

    def validate(self, attrs):
        candidate = User(email=attrs["email"], display_name=attrs["display_name"])
        try:
            password_validation.validate_password(attrs["password"], user=candidate)
        except Exception as exc:  # ValidationError de Django: se traduce al formato de DRF
            raise serializers.ValidationError({"password": list(getattr(exc, "messages", [str(exc)]))})
        return attrs

    def create(self, validated_data):
        # Desde la app solo se crean titulares; los demás roles los crea el comando de la demo.
        return User.objects.create_user(
            email=validated_data["email"],
            password=validated_data["password"],
            display_name=validated_data["display_name"],
            role=User.Role.TITULAR,
        )


class LoginSerializer(serializers.Serializer):
    email = serializers.EmailField(max_length=254)
    password = serializers.CharField(max_length=128, write_only=True, trim_whitespace=False)

    def validate_email(self, value):
        return normalize_email(value)


class PasswordResetRequestSerializer(serializers.Serializer):
    email = serializers.EmailField(max_length=254)

    def validate_email(self, value):
        return normalize_email(value)


class ProfileSerializer(serializers.Serializer):
    display_name = serializers.CharField(max_length=80, trim_whitespace=True, allow_blank=False)


class PasswordChangeSerializer(serializers.Serializer):
    current_password = serializers.CharField(max_length=128, write_only=True, trim_whitespace=False)
    new_password = serializers.CharField(max_length=128, write_only=True, trim_whitespace=False)


class RecoverSerializer(serializers.Serializer):
    email = serializers.EmailField(max_length=254)
    recovery_code = serializers.CharField(max_length=60, trim_whitespace=True)
    new_password = serializers.CharField(max_length=128, write_only=True, trim_whitespace=False)

    def validate_email(self, value):
        return normalize_email(value)


class CurrentPasswordSerializer(serializers.Serializer):
    current_password = serializers.CharField(max_length=128, write_only=True, trim_whitespace=False)


class PasswordResetConfirmSerializer(serializers.Serializer):
    code = serializers.CharField(max_length=200, trim_whitespace=True)
    new_password = serializers.CharField(max_length=128, write_only=True, trim_whitespace=False)


class MfaCodeSerializer(serializers.Serializer):
    code = serializers.CharField(max_length=20, trim_whitespace=True)


class MfaLoginSerializer(serializers.Serializer):
    challenge = serializers.CharField(max_length=500)
    code = serializers.CharField(max_length=20, trim_whitespace=True)


class MfaDisableSerializer(serializers.Serializer):
    current_password = serializers.CharField(max_length=128, write_only=True, trim_whitespace=False)
    code = serializers.CharField(max_length=20, trim_whitespace=True)


class EmailVerificationConfirmSerializer(serializers.Serializer):
    code = serializers.CharField(max_length=20, trim_whitespace=True)
