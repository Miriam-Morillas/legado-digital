from rest_framework import serializers

from .models import TrustedPerson

# Mientras hay una invitación en curso o aceptada, el correo no se puede cambiar: rompería el vínculo validado.
EMAIL_LOCKED = {TrustedPerson.Status.INVITADA, TrustedPerson.Status.ACEPTADA}


class TrustedPersonSerializer(serializers.ModelSerializer):
    status_label = serializers.CharField(source="get_status_display", read_only=True)
    has_account = serializers.SerializerMethodField()

    class Meta:
        model = TrustedPerson
        fields = [
            "id",
            "name",
            "email",
            "relationship",
            "can_receive",
            "status",
            "status_label",
            "has_account",
            "responded_at",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "status", "status_label", "has_account", "responded_at", "created_at", "updated_at"]

    def get_has_account(self, obj) -> bool:
        return obj.linked_user_id is not None

    def validate_name(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("Escribe un nombre.")
        return value

    def validate_relationship(self, value):
        return value.strip()

    def validate_can_receive(self, value):
        if self.instance is not None and not value and self.instance.packages.exists():
            raise serializers.ValidationError(
                "Tiene paquetes preparados. Quítala de esos paquetes antes de desmarcar «Puede recibir paquetes»."
            )
        return value

    def validate_email(self, value):
        email = value.strip().lower()
        owner = self.context["request"].user
        if email == owner.email:
            raise serializers.ValidationError("No puedes añadirte a ti mismo como persona de confianza.")
        if self.instance is not None and self.instance.email != email and self.instance.status in EMAIL_LOCKED:
            raise serializers.ValidationError(
                "No se puede cambiar el correo con una invitación enviada o aceptada. Revócala antes."
            )
        clash = TrustedPerson.objects.filter(owner=owner, email=email)
        if self.instance is not None:
            clash = clash.exclude(pk=self.instance.pk)
        if clash.exists():
            raise serializers.ValidationError("Ya tienes una persona de confianza con este correo.")
        return email


class CodeSerializer(serializers.Serializer):
    code = serializers.CharField(max_length=40, trim_whitespace=True)
