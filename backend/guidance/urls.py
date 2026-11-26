from django.urls import path

from . import views

app_name = "guidance"
urlpatterns = [
    path("", views.GuidanceContentView.as_view(), name="content"),
    path("tasks/", views.TaskListView.as_view(), name="tasks"),
    path("tasks/<int:pk>/", views.TaskDetailView.as_view(), name="task"),
]
