from django.db import transaction
from rest_framework import serializers

from documents import crypto
from documents.models import Document
from inventory.models import InventoryItem
from people.models import TrustedPerson

from .models import Package, PackageItem, PackageSecret

MAX_ITEMS = 100
MAX_MESSAGE = 10_000


def message_aad(package: Package) -> bytes:
    return crypto.associated_data("package-message", package.pk, package.owner_id, package.message_version)


def read_message(package: Package) -> str:
    """Descifra el mensaje. Lanza crypto.KeyringError / IntegrityError: nunca devuelve texto parcial."""
    if not package.message_blob:
        return ""
    return crypto.decrypt(bytes(package.message_blob), message_aad(package)).decode("utf-8")


def secret_aad(package: Package, version: int) -> bytes:
    return crypto.associated_data("package-secret", package.pk, package.owner_id, version)


def read_secret(package: Package) -> str:
    """Solo para la entrega: el titular no puede volver a leer su nota por la API."""
    secret = package.secret
    return crypto.decrypt(bytes(secret.blob), secret_aad(package, secret.version)).decode("utf-8")


def write_message(package: Package, text: str) -> None:
    package.message_version += 1  # en los datos asociados: un mensaje antiguo no se puede volver a colocar
    package.message_blob = crypto.encrypt(text.encode("utf-8"), message_aad(package)) if text else b""


class PackageSerializer(serializers.Serializer):
    """Escritura: ids propios del titular. Lectura: lo que recibiría el destinatario, con nombres legibles."""

    title = serializers.CharField(max_length=120)
    recipient = serializers.IntegerField(allow_null=True, required=False)
    message = serializers.CharField(max_length=MAX_MESSAGE, allow_blank=True, required=False, trim_whitespace=False)
    documents = serializers.ListField(child=serializers.IntegerField(), required=False, max_length=MAX_ITEMS)
    inventory_items = serializers.ListField(child=serializers.IntegerField(), required=False, max_length=MAX_ITEMS)
    # Nota de un solo uso (opcional): se escribe pero no se vuelve a leer.
    secret_label = serializers.CharField(max_length=80, required=False, allow_blank=True)
    secret_note = serializers.CharField(max_length=2000, required=False, allow_blank=True, trim_whitespace=False, write_only=True)
    remove_secret = serializers.BooleanField(required=False)

    @property
    def owner(self):
        return self.context["request"].user

    def validate_title(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("Escribe un título.")
        return value

    def validate_recipient(self, value):
        if value is None:
            return None
        person = TrustedPerson.objects.filter(owner=self.owner, pk=value).first()
        if person is None:
            raise serializers.ValidationError("Esa persona no está entre tus personas de confianza.")
        if not person.can_receive:
            raise serializers.ValidationError(
                "Esta persona no tiene marcado «Puede recibir paquetes». Cámbialo en «Personas de confianza» si quieres."
            )
        return person

    def _owned(self, model, ids, label):
        ids = list(dict.fromkeys(ids))
        found = list(model.objects.filter(owner=self.owner, pk__in=ids))
        if len(found) != len(ids):
            # Mismo mensaje exista o sea de otra persona: no se revela nada ajeno.
            raise serializers.ValidationError(f"Algún {label} elegido no existe o no es tuyo.")
        return found

    def validate(self, attrs):
        if attrs.get("secret_note") and not (attrs.get("secret_label") or "").strip():
            raise serializers.ValidationError({"secret_label": ["Pon un título a la nota (por ejemplo, «Acceso al router»)."]})
        return attrs

    def validate_documents(self, value):
        return self._owned(Document, value, "documento")

    def validate_inventory_items(self, value):
        return self._owned(InventoryItem, value, "elemento de Mi legado")

    @transaction.atomic
    def create(self, data):
        package = Package.objects.create(owner=self.owner, title=data["title"], recipient=data.get("recipient"))
        write_message(package, data.get("message", ""))
        package.save(update_fields=["message_blob", "message_version"])
        self._set_items(package, data)
        self._set_secret(package, data)
        return package

    @transaction.atomic
    def update(self, package, data):
        if "title" in data:
            package.title = data["title"]
        if "recipient" in data:
            package.recipient = data["recipient"]
        if "message" in data:
            write_message(package, data["message"])
        package.save()
        self._set_items(package, data)
        self._set_secret(package, data)
        return package

    @staticmethod
    def _set_secret(package, data):
        if data.get("remove_secret"):
            PackageSecret.objects.filter(package=package).delete()
            return
        note = data.get("secret_note") or ""
        label = (data.get("secret_label") or "").strip()
        existing = PackageSecret.objects.filter(package=package).first()
        if note:
            version = (existing.version + 1) if existing else 1
            blob = crypto.encrypt(note.encode("utf-8"), secret_aad(package, version))
            PackageSecret.objects.update_or_create(package=package, defaults={"label": label, "blob": blob, "version": version})
        elif existing and label:
            existing.label = label
            existing.save(update_fields=["label", "updated_at"])

    @staticmethod
    def _set_items(package, data):
        if "documents" in data:
            package.items.filter(document__isnull=False).delete()
            PackageItem.objects.bulk_create(PackageItem(package=package, document=d) for d in data["documents"])
        if "inventory_items" in data:
            package.items.filter(inventory_item__isnull=False).delete()
            PackageItem.objects.bulk_create(PackageItem(package=package, inventory_item=i) for i in data["inventory_items"])

    def to_representation(self, package):
        # Si la vista ya cargó los elementos (lista), se reutilizan; si no, se piden de una vez con sus objetos.
        if "items" in getattr(package, "_prefetched_objects_cache", {}):
            items = list(package.items.all())
        else:
            items = list(package.items.select_related("document", "inventory_item"))
        recipient = package.recipient
        body = {
            "id": package.id,
            "title": package.title,
            "recipient": None
            if recipient is None
            else {
                "id": recipient.id,
                "name": recipient.name,
                "status": recipient.status,
                "status_label": recipient.get_status_display(),
                "can_receive": recipient.can_receive,
            },
            "has_message": bool(package.message_blob),
            "secret": {"label": package.secret.label} if hasattr(package, "secret") else None,
            "documents": [
                {"id": i.document.id, "title": i.document.title, "kind_label": i.document.get_kind_display()}
                for i in items
                if i.document_id
            ],
            "inventory_items": [
                {
                    "id": i.inventory_item.id,
                    "name": i.inventory_item.name,
                    "category_label": i.inventory_item.get_category_display(),
                    "action_label": i.inventory_item.get_action_display(),
                }
                for i in items
                if i.inventory_item_id
            ],
            "created_at": package.created_at.isoformat(),
            "updated_at": package.updated_at.isoformat(),
        }
        if self.context.get("with_message"):
            body["message"] = read_message(package)
        return body
