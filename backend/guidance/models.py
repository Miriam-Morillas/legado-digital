"""Lista de trámites personal del asistente de orientación (E01). Marcar «hecho» es una anotación del usuario."""

from django.conf import settings
from django.db import models


class GuidanceTask(models.Model):
    class Status(models.TextChoices):
        PENDIENTE = "pendiente", "Pendiente"
        EN_CURSO = "en_curso", "En curso"
        HECHO = "hecho", "Hecho"

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="guidance_tasks")
    topic = models.CharField(max_length=40)
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.PENDIENTE)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["created_at"]
        constraints = [
            models.UniqueConstraint(fields=["user", "topic"], name="guidance_one_task_per_topic"),
            models.CheckConstraint(condition=models.Q(status__in=["pendiente", "en_curso", "hecho"]), name="guidance_status_valid"),
        ]
