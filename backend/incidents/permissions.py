from rest_framework.permissions import SAFE_METHODS, BasePermission
from .models import WorkspaceMembership


class IncidentPermission(BasePermission):
    message = "You do not have permission to perform this action for your role."

    def has_permission(self, request, view):
        user = request.user
        return bool(user and user.is_authenticated)

    def _get_workspace(self, obj):
        return getattr(obj, "workspace", None) or (
            obj.project.workspace if getattr(obj, "project", None) else None
        )

    def _effective_role(self, request, obj):
        user = request.user
        workspace = self._get_workspace(obj)
        if workspace is not None:
            membership = WorkspaceMembership.objects.filter(
                workspace=workspace,
                user=user,
            ).first()
            if membership:
                return membership.role.upper()
            if getattr(workspace, "owner_id", None) == user.id:
                return "ADMIN"
            return None

        # Workspace-less legacy incident only
        if getattr(obj, "reporter_id", None) == user.id:
            return (getattr(user, "role", "") or "REPORTER").upper()
        return None

    def _is_project_member(self, user, obj):
        project = getattr(obj, "project", None)
        if project is None:
            return False
        return project.members.filter(pk=user.pk).exists()

    def has_object_permission(self, request, view, obj):
        user = request.user
        if not user or not user.is_authenticated:
            return False

        role = self._effective_role(request, obj)
        if role is None:
            self.message = "You are not a member of this workspace."
            return False

        if request.method in SAFE_METHODS:
            return True

        data = getattr(request, "data", {}) or {}

        if request.method == "DELETE" and role != "ADMIN":
            self.message = "Only ADMIN can delete incidents."
            return False

        if ("assignee" in data or "assignee_id" in data) and role != "ADMIN":
            self.message = "Only ADMIN can assign or reassign incidents."
            return False

        if data.get("status") == "CLOSED" and role != "ADMIN":
            self.message = "Only ADMIN can close incidents."
            return False

        if role == "ADMIN":
            return True

        if role == "RESPONDER":
            is_assignee = obj.assignee_id == user.id
            is_team_member = self._is_project_member(user, obj)
            if not (is_assignee or is_team_member):
                self.message = (
                    "RESPONDER must be the assignee or a project team member to modify this incident."
                )
                return False
            return True

        self.message = "REPORTER cannot modify incident status or details."
        return False