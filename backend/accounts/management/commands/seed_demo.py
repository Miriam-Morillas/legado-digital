"""Cuentas y datos ficticios de la demo (SPEC §5). Explícito, idempotente y bloqueado en producción.

Uso: python manage.py seed_demo [--reset-passwords]

La contraseña común de las cuentas ficticias se lee de DEMO_PASSWORD o, si no existe, se genera una vez y se
guarda en var/cuentas-demo.txt (fuera del repositorio). Volver a ejecutar el comando no cambia contraseñas
salvo con --reset-passwords, ni duplica datos.
"""

import secrets
from datetime import date
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from django.utils import timezone

from accounts.models import User
from inventory.models import InventoryItem
from contracts.models import InsurerMember, Organization, Policy, ServiceContract
from documents.crypto import Keyring
from packages.models import Package, PackageItem
from packages.serializers import write_message
from people.models import TrustedPerson

DOMAIN = "demo.legado.test"  # .test es un dominio reservado: estos correos no pueden existir de verdad

ACCOUNTS = [
    ("ana", "Ana Ruiz (ficticia)", User.Role.TITULAR),
    ("bruno", "Bruno Sanz (ficticio)", User.Role.TITULAR),
    ("luis", "Luis Ruiz (ficticio)", User.Role.TITULAR),
    ("marta", "Marta Gil (ficticia)", User.Role.TITULAR),
    ("revisora", "Revisora de la demo", User.Role.REVISOR),
    ("aseguradora", "Aseguradora Ficticia S.A.", User.Role.ASEGURADORA),
]

ITEMS = {
    "ana": [
        dict(
            name="Álbum familiar en la nube",
            category="fotografias",
            service_url="https://fotos.example.test/",
            instructions="Descargar las carpetas «Viajes» y «Familia» y compartirlas con Luis.",
            action="conservar",
            responsible="Luis",
            access_hint="En mi gestor de contraseñas, carpeta «Familia».",
            last_reviewed_on=date(2026, 10, 1),
        ),
        dict(
            name="Plataforma de vídeo por suscripción",
            category="suscripciones",
            service_url="https://video.example.test/",
            instructions="Dar de baja la suscripción mensual. Marta conoce el método de pago.",
            action="solicitar_cierre",
            responsible="Marta",
            last_reviewed_on=date(2026, 9, 15),
        ),
        dict(
            name="Diario personal",
            category="documentos",
            instructions="Es privado: no debe entregarse a nadie.",
            action="mantener_sin_compartir",
        ),
        dict(name="Red social de fotos", category="redes_sociales", service_url="https://social.example.test/"),
    ],
    "bruno": [
        dict(
            name="Correo personal de Bruno",
            category="correo",
            service_url="https://correo.example.test/",
            instructions="Conservar dos años y después solicitar el cierre.",
            action="conservar",
        ),
    ],
}


class Command(BaseCommand):
    help = "Crea o actualiza las cuentas y datos ficticios de la demo (nunca en producción)."

    def add_arguments(self, parser):
        parser.add_argument("--reset-passwords", action="store_true", help="Vuelve a poner la contraseña de la demo.")

    def handle(self, *args, reset_passwords=False, **options):
        if settings.IS_PRODUCTION:
            raise CommandError("seed_demo no se puede usar con DJANGO_ENV=production.")
        if settings.LEGADO_MODE == "real":
            raise CommandError("seed_demo no se usa en la versión real: esa base de datos es para cuentas de verdad.")
        password, source = self._password()
        created = 0
        with transaction.atomic():
            users = {}
            for key, name, role in ACCOUNTS:
                user = User.objects.filter(email=f"{key}@{DOMAIN}").first()
                if user is None:
                    user = User.objects.create_user(f"{key}@{DOMAIN}", password, display_name=name, role=role)
                    created += 1
                else:
                    changed = user.display_name != name or user.role != role
                    user.display_name, user.role = name, role
                    if reset_passwords:
                        user.set_password(password)
                        user.auth_token_set.all().delete()
                        changed = True
                    if changed:
                        user.save()
                users[key] = user
            items = 0
            for key, rows in ITEMS.items():
                for row in rows:
                    _, was_created = InventoryItem.objects.get_or_create(
                        owner=users[key], name=row["name"], defaults=row
                    )
                    items += was_created
            # Caso de la demo (SPEC §11): Luis ya aceptó la invitación de Ana; a Marta aún no la ha invitado.
            TrustedPerson.objects.get_or_create(
                owner=users["ana"],
                email=users["luis"].email,
                defaults=dict(
                    name="Luis",
                    relationship="Hijo",
                    can_receive=True,
                    status=TrustedPerson.Status.ACEPTADA,
                    linked_user=users["luis"],
                    responded_at=timezone.now(),
                ),
            )
            marta, _ = TrustedPerson.objects.get_or_create(
                owner=users["ana"],
                email=users["marta"].email,
                defaults=dict(name="Marta", relationship="Amiga", can_receive=True),
            )
            luis = TrustedPerson.objects.get(owner=users["ana"], email=users["luis"].email)
            # Paquetes de la demo: Luis recibe el álbum; Marta, las instrucciones de la suscripción.
            # El «Diario personal» queda fuera de todo paquete.
            # Modalidades (M15): la aseguradora ficticia y su representante; Bruno tiene el servicio incluido en su póliza.
            org, _ = Organization.objects.get_or_create(name="Aseguradora Ficticia S.A.")
            InsurerMember.objects.get_or_create(user=users["aseguradora"], defaults={"organization": org})
            bruno_contract, _ = ServiceContract.objects.get_or_create(holder=users["bruno"])
            if not Policy.objects.filter(organization=org, reference="POL-DEMO-0001").exists():
                bruno_contract.modality, bruno_contract.organization = "aseguradora", org
                bruno_contract.status, bruno_contract.activated_at = "activo", timezone.now()
                bruno_contract.save()
                Policy.objects.create(
                    organization=org, reference="POL-DEMO-0001", code_hash=secrets.token_hex(32),
                    created_at=timezone.now(), contract=bruno_contract,
                )
            Keyring.from_settings().create()  # idempotente: el mensaje del paquete se cifra
            for person, title, item_name, message in (
                (luis, "Para Luis", "Álbum familiar en la nube", "Luis, aquí tienes las fotos de la familia. Cuídalas."),
                (marta, "Para Marta", "Plataforma de vídeo por suscripción", "Marta, gracias por encargarte de la baja."),
            ):
                if not Package.objects.filter(owner=users["ana"], title=title).exists():
                    package = Package.objects.create(owner=users["ana"], recipient=person, title=title)
                    write_message(package, message)
                    package.save(update_fields=["message_blob", "message_version"])
                    item = InventoryItem.objects.get(owner=users["ana"], name=item_name)
                    PackageItem.objects.create(package=package, inventory_item=item)

        self.stdout.write(self.style.SUCCESS(f"Cuentas de la demo: {created} nuevas, {len(ACCOUNTS) - created} ya existían."))
        self.stdout.write(f"Elementos de inventario nuevos: {items}.")
        self.stdout.write(f"Correos: {', '.join(f'{k}@{DOMAIN}' for k, _, _ in ACCOUNTS)}")
        self.stdout.write(f"Contraseña común de la demo: {source}.")

    def _password(self) -> tuple[str, str]:
        from_env = getattr(settings, "DEMO_PASSWORD", None)
        if from_env:
            return from_env, "la de la variable DEMO_PASSWORD"
        path = Path(settings.BASE_DIR) / "var" / "cuentas-demo.txt"
        if path.exists():
            for line in path.read_text(encoding="utf-8").splitlines():
                if line.startswith("contraseña: "):
                    return line.removeprefix("contraseña: ").strip(), f"está en {path}"
        password = "demo-" + secrets.token_urlsafe(12)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(
            "Cuentas ficticias de la demo de Legado Digital. Solo para pruebas en este equipo.\n"
            f"correos: {', '.join(f'{k}@{DOMAIN}' for k, _, _ in ACCOUNTS)}\n"
            f"contraseña: {password}\n",
            encoding="utf-8",
        )
        return password, f"generada y guardada en {path}"
