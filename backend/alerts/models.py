"""Avisos públicos de INCIBE (SPEC §11 quater, E02). Solo se guardan extractos breves con su enlace y autoría."""

from django.db import models


class Source(models.TextChoices):
    CIUDADANIA = "ciudadania", "INCIBE · Avisos para la ciudadanía"
    CERT = "cert", "INCIBE-CERT · Avisos técnicos"


class Alert(models.Model):
    source = models.CharField(max_length=20, choices=Source.choices)
    guid = models.CharField(max_length=200)
    title = models.CharField(max_length=300)
    link = models.URLField(max_length=500)
    published_at = models.DateTimeField()
    identifier = models.CharField(max_length=40, blank=True)  # p. ej., INCIBE-2026-764
    affected = models.TextField(blank=True)  # «Recursos afectados», recortado
    summary = models.TextField(blank=True)  # «Descripción», recortada
    solution = models.TextField(blank=True)  # «Solución», recortada
    first_seen_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-published_at"]
        constraints = [models.UniqueConstraint(fields=["source", "guid"], name="alerts_unique_per_source")]

    def __str__(self):
        return self.title


class FeedSync(models.Model):
    """Estado de la última sincronización de cada canal: un fallo se muestra como tal."""

    source = models.CharField(max_length=20, choices=Source.choices, unique=True)
    last_attempt_at = models.DateTimeField(null=True)
    last_success_at = models.DateTimeField(null=True)
    last_error = models.CharField(max_length=200, blank=True)
    items_seen = models.PositiveIntegerField(default=0)
