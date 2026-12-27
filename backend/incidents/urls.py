from django.urls import path
from .views import (
    CSRFTokenView,
    CurrentUserView,
    IncidentAnalyticsView,
    IncidentAuditLogListView,
    IncidentCommentListCreateView,
    IncidentDetailUpdateView,
    IncidentExportCsvView,
    IncidentLinkDeleteView,
    IncidentLinkListCreateView,
    IncidentListCreateView,
    LoginView,
    LogoutView,
    UserListView,
    WorkspaceListView,
    WorkspaceMemberDetailView,
    WorkspaceMemberListCreateView,
    WorkspaceMessageListCreateView,
    
    mark_notifications_read,
    toggle_message_reaction,
    workspace_notifications,
    GitHubWebhookView,
)

urlpatterns = [
    # Auth & Users
    path("auth/csrf/", CSRFTokenView.as_view(), name="auth-csrf"),
    path("auth/login/", LoginView.as_view(), name="auth-login"),
    path("auth/logout/", LogoutView.as_view(), name="auth-logout"),
    path("auth/me/", CurrentUserView.as_view(), name="auth-me"),
    path("users/", UserListView.as_view(), name="user-list"),

    # Workspaces, Members, Chat, Notifications
    path("workspaces/", WorkspaceListView.as_view(), name="workspace-list"),
    path("workspaces/<slug:slug>/members/", WorkspaceMemberListCreateView.as_view(), name="workspace-members"),
    path("workspaces/<slug:slug>/members/<int:member_id>/", WorkspaceMemberDetailView.as_view(), name="workspace-member-detail"),
    path("workspaces/<slug:slug>/messages/", WorkspaceMessageListCreateView.as_view(), name="workspace-messages"),
    path("workspaces/<slug:slug>/messages/<int:message_id>/reactions/", toggle_message_reaction, name="workspace-message-reaction"),
    path("workspaces/<slug:slug>/notifications/", workspace_notifications, name="workspace-notifications"),
    path("workspaces/<slug:slug>/notifications/read/", mark_notifications_read, name="workspace-notifications-read"),

    # Analytics & CSV Export (before <int:pk>/)
    path("incidents/analytics/", IncidentAnalyticsView.as_view(), name="incident-analytics"),
    path("incidents/export-csv/", IncidentExportCsvView.as_view(), name="incident-export-csv"),

    # Incidents, Links, Comments, Audit Logs
    path("incidents/", IncidentListCreateView.as_view(), name="incident-list-create"),
    path("incidents/<int:pk>/", IncidentDetailUpdateView.as_view(), name="incident-detail-update"),
    path("incidents/<int:pk>/links/", IncidentLinkListCreateView.as_view(), name="incident-links"),
    path("incidents/<int:pk>/links/<int:link_id>/", IncidentLinkDeleteView.as_view(), name="incident-link-delete"),
    path("incidents/<int:pk>/comments/", IncidentCommentListCreateView.as_view(), name="incident-comments"),
    path("incidents/<int:pk>/audit-logs/", IncidentAuditLogListView.as_view(), name="incident-audit-logs"),
    path("webhooks/github/", GitHubWebhookView.as_view(), name="github-webhook"),
]