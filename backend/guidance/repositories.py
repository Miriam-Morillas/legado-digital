"""Repositorio del asistente de orientación (capa de datos, SPEC §13.1): la lista de tareas de cada cuenta."""

from .models import GuidanceTask


def tasks_of(user):
    return GuidanceTask.objects.filter(user=user)


def get_or_create_task(user, topic: str):
    return GuidanceTask.objects.get_or_create(user=user, topic=topic)
