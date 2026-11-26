"""API del asistente «Necesito orientación» (E01). Orientar no concede acceso a ningún legado ni cambia ningún caso."""

from rest_framework import serializers, status
from rest_framework.generics import get_object_or_404
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from . import content
from .models import GuidanceTask


def task_data(t: GuidanceTask) -> dict:
    topic = content.load()["topics"][t.topic]
    return {"id": t.pk, "topic": t.topic, "title": topic["title"], "status": t.status, "status_label": t.get_status_display(), "updated_at": t.updated_at.isoformat()}


class GuidanceContentView(APIView):
    permission_classes = [IsAuthenticated]
    http_method_names = ["get", "head", "options"]

    def get(self, request):
        return Response(content.load())


class TaskCreateSerializer(serializers.Serializer):
    topic = serializers.CharField(max_length=40)

    def validate_topic(self, value):
        if value not in content.load()["topics"]:
            raise serializers.ValidationError("Ese trámite no existe.")
        return value


class TaskStatusSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=GuidanceTask.Status.choices)


class TaskListView(APIView):
    permission_classes = [IsAuthenticated]
    http_method_names = ["get", "post", "head", "options"]

    def get(self, request):
        return Response([task_data(t) for t in GuidanceTask.objects.filter(user=request.user)])

    def post(self, request):
        s = TaskCreateSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        task, created = GuidanceTask.objects.get_or_create(user=request.user, topic=s.validated_data["topic"])
        return Response(task_data(task), status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)


class TaskDetailView(APIView):
    """Cada persona solo ve y cambia su propia lista: un id ajeno responde 404."""

    permission_classes = [IsAuthenticated]
    http_method_names = ["patch", "delete", "options"]

    def patch(self, request, pk):
        task = get_object_or_404(GuidanceTask, pk=pk, user=request.user)
        s = TaskStatusSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        task.status = s.validated_data["status"]
        task.save(update_fields=["status", "updated_at"])
        return Response(task_data(task))

    def delete(self, request, pk):
        get_object_or_404(GuidanceTask, pk=pk, user=request.user).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
