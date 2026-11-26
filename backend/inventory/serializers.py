import re

from django.utils import timezone
from rest_framework import serializers

from .models import InventoryItem

# Indicios de que alguien está escribiendo una contraseña o una frase semilla donde no debe (M19).
SECRET_HINTS = re.compile(r"\b(contraseña|password|pass|clave|pin|semilla|seed)\s*[:=]", re.IGNORECASE)


class InventoryItemSerializer(serializers.ModelSerializer):
    category_label = serializers.CharField(source="get_category_display", read_only=True)
    action_label = serializers.CharField(source="get_action_display", read_only=True)

    class Meta:
        model = InventoryItem
        fields = [
            "id",
            "name",
            "category",
            "category_label",
            "service_url",
            "instructions",
            "action",
            "action_label",
            "responsible",
            "access_hint",
            "last_reviewed_on",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "created_at", "updated_at"]

    def validate_name(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("Escribe un nombre.")
        return value

    def validate_service_url(self, value):
        # El URLField de DRF admite ftp:// y otros esquemas: aquí solo direcciones web.
        if value and not value.lower().startswith(("http://", "https://")):
            raise serializers.ValidationError("La dirección debe empezar por http:// o https://.")
        return value

    def validate_last_reviewed_on(self, value):
        if value and value > timezone.localdate():
            raise serializers.ValidationError("La fecha de revisión no puede ser futura.")
        return value

    def _no_secrets(self, value):
        if value and SECRET_HINTS.search(value):
            raise serializers.ValidationError(
                "Parece que incluye una contraseña o una clave. No las guardes aquí: indica solo dónde están "
                "(por ejemplo, en tu gestor de contraseñas)."
            )
        return value

    def validate_access_hint(self, value):
        return self._no_secrets(value.strip())

    def validate_instructions(self, value):
        return self._no_secrets(value)
