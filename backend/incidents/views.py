import csv
import hashlib
import hmac
import json
import re
from django.conf import settings
from django.core.cache import cache
from django.contrib.auth import authenticate, get_user_model, login, logout
from django.db import transaction
from django.db.models import Count, Q
from django.http import HttpResponse
from django.middleware.csrf import get_token
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.csrf import ensure_csrf_cookie
from rest_framework import permissions, status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import (
    Incident,
    IncidentAuditLog,
    IncidentComment,
    IssueLink,
    MessageReaction,
    Notification,
    Project,
    Workspace,
    WorkspaceMembership,
    WorkspaceMessage,
)
from .permissions import IncidentPermission
from .serializers import (
    IncidentAuditLogSerializer,
    IncidentCommentSerializer,
    IncidentSerializer,
    IssueLinkSerializer,
    NotificationSerializer,
    SubtaskSummarySerializer,
    UserSummarySerializer,
    WorkspaceMessageSerializer,
)
from .services import apply_p1_automation, escalate_overdue_incidents, log_incident_action

User = get_user_model()

ALLOWED_EMOJIS = {"👍", "❤️", "😂", "🔥", "✅", "👀"}
MENTION_RE = re.compile(r"@([A-Za-z0-9._-]+)")
KEY_PATTERN = re.compile(r"\b([A-Z]+-\d+)\b")


def _accessible_workspace_ids(user):
    member_ws = WorkspaceMembership.objects.filter(user=user).values_list(
        "workspace_id", flat=True
    )
    owned_ws = Workspace.objects.filter(owner=user).values_list("id", flat=True)
    return set(member_ws) | set(owned_ws)


def _user_can_access_workspace(user, workspace):
    if workspace is None:
        return False
    if workspace.owner_id == user.id:
        return True
    return WorkspaceMembership.objects.filter(workspace=workspace, user=user).exists()


def _workspace_role_for_user(user, workspace):
    if workspace is None:
        return None
    if workspace.owner_id == user.id:
        return "ADMIN"
    membership = WorkspaceMembership.objects.filter(
        workspace=workspace, user=user
    ).first()
    if not membership:
        return None
    return (membership.role or "").upper()


def _require_member(user, slug):
    workspace = get_object_or_404(Workspace, slug=slug)
    is_member = _user_can_access_workspace(user, workspace)
    return workspace, is_member


def _has_model_field(model, field_name):
    return any(f.name == field_name for f in model._meta.get_fields())


def _verify_github_signature(raw_body: bytes, signature_header: str, secret: str) -> bool:
    if not secret or not signature_header or not signature_header.startswith("sha256="):
        return False
    expected = hmac.new(secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()
    received = signature_header.split("=", 1)[1].strip()
    return hmac.compare_digest(expected, received)


def _extract_keys(payload: dict) -> list[str]:
    texts = []
    pr = payload.get("pull_request")
    if isinstance(pr, dict):
        texts.extend([pr.get("title") or "", pr.get("body") or ""])
    for commit in payload.get("commits") or []:
        if isinstance(commit, dict):
            texts.append(commit.get("message") or "")
    head_commit = payload.get("head_commit")
    if isinstance(head_commit, dict):
        texts.append(head_commit.get("message") or "")

    found = []
    for text in texts:
        for match in KEY_PATTERN.findall(text):
            if match not in found:
                found.append(match)
    return found


class IncidentListCreateView(APIView):
    permission_classes = [permissions.IsAuthenticated, IncidentPermission]

    def get(self, request):
        escalate_overdue_incidents()

        ws_ids = _accessible_workspace_ids(request.user)
        queryset = (
            Incident.objects.select_related("reporter", "assignee", "workspace", "project")
            .filter(
                Q(workspace_id__in=ws_ids)
                | Q(workspace__isnull=True, reporter=request.user)
            )
        )

        workspace_param = request.query_params.get("workspace")
        project_param = request.query_params.get("project")
        status_param = request.query_params.get("status")
        severity_param = request.query_params.get("severity")
        issue_type_param = request.query_params.get("issue_type")
        priority_param = request.query_params.get("priority")
        breached_param = request.query_params.get("breached")

        if workspace_param:
            queryset = queryset.filter(workspace__slug=workspace_param)
        if project_param:
            queryset = queryset.filter(project_id=project_param)
        if status_param:
            queryset = queryset.filter(status=status_param)
        if severity_param:
            queryset = queryset.filter(severity=severity_param)
        if issue_type_param and _has_model_field(Incident, "issue_type"):
            queryset = queryset.filter(issue_type=issue_type_param)
        if priority_param and _has_model_field(Incident, "priority"):
            queryset = queryset.filter(priority=priority_param)

        incidents = list(queryset)
        if breached_param == "true":
            incidents = [item for item in incidents if item.is_sla_breached]

        serializer = IncidentSerializer(incidents, many=True)
        return Response(serializer.data, status=status.HTTP_200_OK)

    def post(self, request):
        serializer = IncidentSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        workspace = serializer.validated_data.get("workspace")
        project = serializer.validated_data.get("project")

        if project and not workspace:
            workspace = project.workspace
        if project and workspace and project.workspace_id != workspace.id:
            raise ValidationError(
                {"project": "Project does not belong to the selected workspace."}
            )
        if workspace and not _user_can_access_workspace(request.user, workspace):
            raise PermissionDenied("You are not a member of this workspace.")

        incident = serializer.save(
            reporter=request.user, workspace=workspace, project=project
        )

        if _has_model_field(Incident, "issue_key") and not incident.issue_key:
            prefix = (
                workspace.slug.split("-")[0][:4].upper()
                if workspace and workspace.slug
                else "OPS"
            )
            incident.issue_key = f"{prefix}-{incident.id}"
            incident.save(update_fields=["issue_key"])

        log_incident_action(
            incident=incident,
            action="CREATED",
            detail=f"Incident created with severity {incident.severity} and status {incident.status}.",
            actor=request.user,
        )

        apply_p1_automation(incident, actor=request.user)
        incident.refresh_from_db()

        output_serializer = IncidentSerializer(incident)
        return Response(output_serializer.data, status=status.HTTP_201_CREATED)


class IncidentDetailUpdateView(APIView):
    permission_classes = [permissions.IsAuthenticated, IncidentPermission]

    def get(self, request, pk):
        escalate_overdue_incidents()
        incident = get_object_or_404(
            Incident.objects.select_related("reporter", "assignee", "workspace", "project"),
            pk=pk,
        )
        self.check_object_permissions(request, incident)
        serializer = IncidentSerializer(incident)
        return Response(serializer.data, status=status.HTTP_200_OK)

    def patch(self, request, pk):
        incident = get_object_or_404(
            Incident.objects.select_related("workspace", "project"), pk=pk
        )
        self.check_object_permissions(request, incident)

        has_version = _has_model_field(Incident, "version")
        raw_version = request.data.get("version")
        if has_version and raw_version is not None:
            try:
                expected_version = int(raw_version)
            except (TypeError, ValueError):
                raise ValidationError({"version": "Must be a valid integer."})

            if expected_version != incident.version:
                return Response(
                    {
                        "detail": "Conflict: this item was modified by someone else. Reload latest and retry.",
                        "current_version": incident.version,
                        "latest": IncidentSerializer(incident).data,
                    },
                    status=status.HTTP_409_CONFLICT,
                )

        old_status = incident.status
        old_assignee = incident.assignee

        serializer = IncidentSerializer(incident, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        updated_incident = serializer.save()

        if has_version:
            updated_incident.version = (updated_incident.version or 1) + 1
            updated_incident.save(update_fields=["version"])

        if old_status != updated_incident.status:
            log_incident_action(
                incident=updated_incident,
                action="STATUS_CHANGED",
                detail=f"Status changed from {old_status} to {updated_incident.status}.",
                actor=request.user,
            )

        if old_assignee != updated_incident.assignee:
            new_name = (
                updated_incident.assignee.username
                if updated_incident.assignee
                else "Unassigned"
            )
            old_name = old_assignee.username if old_assignee else "Unassigned"
            log_incident_action(
                incident=updated_incident,
                action="ASSIGNEE_CHANGED",
                detail=f"Assignee changed from {old_name} to {new_name}.",
                actor=request.user,
            )

        apply_p1_automation(updated_incident, actor=request.user)
        updated_incident.refresh_from_db()

        return Response(
            IncidentSerializer(updated_incident).data, status=status.HTTP_200_OK
        )

    def delete(self, request, pk):
        incident = get_object_or_404(
            Incident.objects.select_related("workspace", "project"), pk=pk
        )
        self.check_object_permissions(request, incident)

        log_incident_action(
            incident=incident,
            action="DELETED",
            detail=f"Incident #{incident.id} ('{incident.title}') deleted by {request.user.username}.",
            actor=request.user,
        )
        incident.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class IncidentCommentListCreateView(APIView):
    permission_classes = [permissions.IsAuthenticated, IncidentPermission]

    def get(self, request, pk):
        incident = get_object_or_404(
            Incident.objects.select_related("workspace", "project"), pk=pk
        )
        self.check_object_permissions(request, incident)
        comments = IncidentComment.objects.filter(incident=incident).select_related(
            "author"
        )
        serializer = IncidentCommentSerializer(comments, many=True)
        return Response(serializer.data, status=status.HTTP_200_OK)

    def post(self, request, pk):
        incident = get_object_or_404(
            Incident.objects.select_related("workspace", "project"), pk=pk
        )
        self.check_object_permissions(request, incident)
        serializer = IncidentCommentSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        comment = serializer.save(incident=incident, author=request.user)
        log_incident_action(
            incident=incident,
            action="COMMENT_ADDED",
            detail=f"Comment added by {request.user.username}.",
            actor=request.user,
        )

        return Response(
            IncidentCommentSerializer(comment).data, status=status.HTTP_201_CREATED
        )


class IncidentAuditLogListView(APIView):
    permission_classes = [permissions.IsAuthenticated, IncidentPermission]

    def get(self, request, pk):
        incident = get_object_or_404(
            Incident.objects.select_related("workspace", "project"), pk=pk
        )
        self.check_object_permissions(request, incident)
        logs = IncidentAuditLog.objects.filter(incident=incident).select_related("actor")
        serializer = IncidentAuditLogSerializer(logs, many=True)
        return Response(serializer.data, status=status.HTTP_200_OK)


@method_decorator(ensure_csrf_cookie, name="dispatch")
class CSRFTokenView(APIView):
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        return Response({"csrfToken": get_token(request)})


class LoginView(APIView):
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        username = request.data.get("username")
        password = request.data.get("password")
        user = authenticate(request, username=username, password=password)
        if not user:
            return Response(
                {"detail": "Invalid username or password."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        login(request, user)
        return Response(UserSummarySerializer(user).data, status=status.HTTP_200_OK)


class LogoutView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        logout(request)
        return Response({"detail": "Logged out."}, status=status.HTTP_200_OK)


class CurrentUserView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        return Response(UserSummarySerializer(request.user).data, status=status.HTTP_200_OK)


class UserListView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        ws_ids = _accessible_workspace_ids(request.user)
        workspace_param = request.query_params.get("workspace")

        memberships = WorkspaceMembership.objects.filter(workspace_id__in=ws_ids)
        if workspace_param:
            memberships = memberships.filter(workspace__slug=workspace_param)

        user_ids = memberships.values_list("user_id", flat=True).distinct()
        users = User.objects.filter(id__in=user_ids).order_by("username")
        return Response(
            UserSummarySerializer(users, many=True).data,
            status=status.HTTP_200_OK,
        )


class WorkspaceListView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        ws_ids = _accessible_workspace_ids(request.user)

        memberships = {
            m.workspace_id: m.role
            for m in WorkspaceMembership.objects.filter(
                user=request.user,
                workspace_id__in=ws_ids,
            )
        }

        workspaces = Workspace.objects.filter(id__in=ws_ids).order_by("name")
        data = [
            {
                "id": ws.id,
                "name": ws.name,
                "slug": ws.slug,
                "role": memberships.get(ws.id)
                or ("ADMIN" if ws.owner_id == request.user.id else "REPORTER"),
            }
            for ws in workspaces
        ]
        return Response(data, status=status.HTTP_200_OK)


class WorkspaceMemberListCreateView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, slug):
        workspace = get_object_or_404(Workspace, slug=slug)
        my_role = _workspace_role_for_user(request.user, workspace)
        if not my_role:
            raise PermissionDenied("You are not a member of this workspace.")

        memberships = (
            WorkspaceMembership.objects.filter(workspace=workspace)
            .select_related("user")
            .order_by("user__username")
        )
        data = [
            {
                "id": m.id,
                "user_id": m.user.id,
                "username": m.user.username,
                "email": m.user.email,
                "role": m.role,
            }
            for m in memberships
        ]
        return Response(data, status=status.HTTP_200_OK)

    def post(self, request, slug):
        workspace = get_object_or_404(Workspace, slug=slug)
        my_role = _workspace_role_for_user(request.user, workspace)
        if my_role != "ADMIN":
            raise PermissionDenied("Only workspace ADMIN can add members.")

        username = (request.data.get("username") or "").strip()
        email = (request.data.get("email") or "").strip()
        password = (request.data.get("password") or "").strip()
        role = (request.data.get("role") or "RESPONDER").upper()

        if not username:
            raise ValidationError({"username": "Username is required."})
        if role not in ("ADMIN", "RESPONDER", "REPORTER"):
            raise ValidationError({"role": "Invalid role."})

        target_user = User.objects.filter(username__iexact=username).first()
        if not target_user:
            if not password:
                return Response(
                    {
                        "detail": f"User '{username}' not found. Enter a password to create the account."
                    },
                    status=status.HTTP_404_NOT_FOUND,
                )
            target_user = User.objects.create_user(
                username=username,
                email=email,
                password=password,
            )
        elif email and not target_user.email:
            target_user.email = email
            target_user.save(update_fields=["email"])

        membership, created = WorkspaceMembership.objects.get_or_create(
            workspace=workspace,
            user=target_user,
            defaults={"role": role},
        )
        if not created:
            membership.role = role
            membership.save(update_fields=["role"])

        payload = {
            "id": membership.id,
            "user_id": target_user.id,
            "username": target_user.username,
            "email": target_user.email,
            "role": membership.role,
        }
        return Response(
            payload,
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )


class WorkspaceMemberDetailView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def patch(self, request, slug, member_id):
        workspace = get_object_or_404(Workspace, slug=slug)
        my_role = _workspace_role_for_user(request.user, workspace)
        if my_role != "ADMIN":
            raise PermissionDenied("Only workspace ADMIN can update members.")

        membership = get_object_or_404(
            WorkspaceMembership.objects.select_related("user"),
            pk=member_id,
            workspace=workspace,
        )
        role = (request.data.get("role") or "").upper()
        if role not in ("ADMIN", "RESPONDER", "REPORTER"):
            raise ValidationError({"role": "Invalid role."})

        membership.role = role
        membership.save(update_fields=["role"])
        return Response(
            {
                "id": membership.id,
                "user_id": membership.user.id,
                "username": membership.user.username,
                "email": membership.user.email,
                "role": membership.role,
            },
            status=status.HTTP_200_OK,
        )

    def delete(self, request, slug, member_id):
        workspace = get_object_or_404(Workspace, slug=slug)
        my_role = _workspace_role_for_user(request.user, workspace)
        if my_role != "ADMIN":
            raise PermissionDenied("Only workspace ADMIN can remove members.")

        membership = get_object_or_404(
            WorkspaceMembership, pk=member_id, workspace=workspace
        )
        if membership.user_id == request.user.id:
            return Response(
                {"detail": "You cannot remove yourself."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        membership.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class WorkspaceMessageListCreateView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def _get_workspace_and_role(self, request, slug):
        workspace = get_object_or_404(Workspace, slug=slug)
        role = _workspace_role_for_user(request.user, workspace)
        if not role:
            raise PermissionDenied("You are not a member of this workspace.")
        return workspace, role

    def get(self, request, slug):
        workspace, _ = self._get_workspace_and_role(request, slug)
        qs = (
            WorkspaceMessage.objects.filter(workspace=workspace)
            .select_related("author", "reply_to__author")
            .prefetch_related("reactions__user")
            .order_by("-created_at", "-id")[:100]
        )
        items = list(reversed(list(qs)))
        return Response(
            WorkspaceMessageSerializer(items, many=True).data,
            status=status.HTTP_200_OK,
        )

    def post(self, request, slug):
        workspace, _ = self._get_workspace_and_role(request, slug)
        body = (request.data.get("body") or "").strip()
        if not body:
            raise ValidationError({"body": "Message cannot be empty."})

        reply_to = None
        reply_to_id = request.data.get("reply_to_id")
        if reply_to_id is not None:
            reply_to = WorkspaceMessage.objects.filter(
                id=reply_to_id, workspace=workspace
            ).first()

        match = re.search(r"#(\d+)", body)
        incident_ref = request.data.get("incident_ref") or (
            int(match.group(1)) if match else None
        )

        msg = WorkspaceMessage.objects.create(
            workspace=workspace,
            author=request.user,
            reply_to=reply_to,
            body=body,
            incident_ref=incident_ref,
        )

        member_user_ids = set(
            WorkspaceMembership.objects.filter(workspace=workspace).values_list(
                "user_id", flat=True
            )
        )
        if workspace.owner_id:
            member_user_ids.add(workspace.owner_id)
        member_user_ids.discard(request.user.id)

        handles = set(MENTION_RE.findall(body))
        mentioned_ids = set()
        if handles:
            mentioned_ids = set(
                User.objects.filter(
                    id__in=member_user_ids, username__in=handles
                ).values_list("id", flat=True)
            )
            if mentioned_ids:
                Notification.objects.bulk_create(
                    [
                        Notification(
                            recipient_id=uid,
                            workspace=workspace,
                            kind=Notification.Kind.MENTION,
                            title=f"{request.user.username} mentioned you",
                            detail=body[:240],
                            target_incident_id=incident_ref,
                        )
                        for uid in mentioned_ids
                    ]
                )

        other_ids = member_user_ids - mentioned_ids
        if other_ids:
            Notification.objects.bulk_create(
                [
                    Notification(
                        recipient_id=uid,
                        workspace=workspace,
                        kind=Notification.Kind.MESSAGE,
                        title=f"New message from {request.user.username}",
                        detail=body[:240],
                        target_incident_id=incident_ref,
                    )
                    for uid in other_ids
                ]
            )

        msg = (
            WorkspaceMessage.objects.filter(pk=msg.pk)
            .select_related("author", "reply_to__author")
            .prefetch_related("reactions__user")
            .first()
        )
        return Response(
            WorkspaceMessageSerializer(msg).data, status=status.HTTP_201_CREATED
        )


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def toggle_message_reaction(request, slug, message_id):
    workspace, is_member = _require_member(request.user, slug)
    if not is_member:
        return Response({"detail": "Forbidden"}, status=status.HTTP_403_FORBIDDEN)

    msg = get_object_or_404(WorkspaceMessage, id=message_id, workspace=workspace)
    emoji = (request.data.get("emoji") or "").strip()
    if emoji not in ALLOWED_EMOJIS:
        return Response(
            {"detail": "Invalid emoji."}, status=status.HTTP_400_BAD_REQUEST
        )

    existing = MessageReaction.objects.filter(message=msg, user=request.user).first()
    if existing and existing.emoji == emoji:
        existing.delete()
    elif existing:
        existing.emoji = emoji
        existing.save(update_fields=["emoji"])
    else:
        MessageReaction.objects.create(message=msg, user=request.user, emoji=emoji)

    reactions = {
        r.user.username: r.emoji
        for r in msg.reactions.select_related("user").all()
    }
    return Response({"message_id": msg.id, "reactions": reactions})


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def workspace_notifications(request, slug):
    workspace, is_member = _require_member(request.user, slug)
    if not is_member:
        return Response({"detail": "Forbidden"}, status=status.HTTP_403_FORBIDDEN)

    qs = Notification.objects.filter(workspace=workspace, recipient=request.user)[:30]
    return Response(NotificationSerializer(qs, many=True).data)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def mark_notifications_read(request, slug):
    workspace, is_member = _require_member(request.user, slug)
    if not is_member:
        return Response({"detail": "Forbidden"}, status=status.HTTP_403_FORBIDDEN)

    Notification.objects.filter(
        workspace=workspace, recipient=request.user, is_read=False
    ).update(is_read=True)
    return Response({"status": "ok"})


class IncidentLinkListCreateView(APIView):
    permission_classes = [permissions.IsAuthenticated, IncidentPermission]

    def get(self, request, pk):
        incident = get_object_or_404(
            Incident.objects.select_related("workspace", "project"), pk=pk
        )
        self.check_object_permissions(request, incident)

        outgoing = IssueLink.objects.filter(source=incident).select_related(
            "source", "target"
        )
        incoming = IssueLink.objects.filter(target=incident).select_related(
            "source", "target"
        )
        subtasks = Incident.objects.filter(parent=incident).order_by("id")

        return Response(
            {
                "outgoing": IssueLinkSerializer(outgoing, many=True).data,
                "incoming": IssueLinkSerializer(incoming, many=True).data,
                "subtasks": SubtaskSummarySerializer(subtasks, many=True).data,
            },
            status=status.HTTP_200_OK,
        )

    def post(self, request, pk):
        source = get_object_or_404(
            Incident.objects.select_related("workspace", "project"), pk=pk
        )
        self.check_object_permissions(request, source)

        target_id = request.data.get("target")
        relation = (request.data.get("relation") or "").upper()

        if not target_id:
            raise ValidationError({"target": "Target issue ID is required."})
        if str(source.id) == str(target_id):
            raise ValidationError({"target": "An issue cannot link to itself."})
        if relation not in dict(IssueLink.Relation.choices):
            raise ValidationError({"relation": "Invalid relation type."})

        target = get_object_or_404(
            Incident.objects.select_related("workspace", "project"), pk=target_id
        )
        if source.workspace_id != target.workspace_id:
            raise ValidationError(
                {"target": "Both issues must belong to the same workspace."}
            )

        link, created = IssueLink.objects.get_or_create(
            source=source, target=target, relation=relation
        )
        if not created:
            return Response(
                {"detail": "This link already exists."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        log_incident_action(
            incident=source,
            action="LINK_ADDED",
            detail=f"Linked as {relation} -> {target.issue_key or f'#{target.id}'}.",
            actor=request.user,
        )

        return Response(
            IssueLinkSerializer(link).data, status=status.HTTP_201_CREATED
        )


class IncidentLinkDeleteView(APIView):
    permission_classes = [permissions.IsAuthenticated, IncidentPermission]

    def delete(self, request, pk, link_id):
        source = get_object_or_404(
            Incident.objects.select_related("workspace", "project"), pk=pk
        )
        self.check_object_permissions(request, source)

        link = get_object_or_404(
            IssueLink, Q(source=source) | Q(target=source), pk=link_id
        )
        link.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class IncidentAnalyticsView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        workspace_slug = request.query_params.get("workspace")
        ws_ids = _accessible_workspace_ids(request.user)
        qs = Incident.objects.filter(
            Q(workspace_id__in=ws_ids)
            | Q(workspace__isnull=True, reporter=request.user)
        )

        if workspace_slug:
            qs = qs.filter(workspace__slug=workspace_slug)

        total = qs.count()
        resolved_qs = qs.filter(resolved_at__isnull=False)
        resolved_count = resolved_qs.count()

        breached_count = sum(1 for item in qs if item.is_sla_breached)
        sla_compliance = (
            round(((total - breached_count) / total) * 100, 1) if total > 0 else 100.0
        )

        total_resolution_seconds = 0
        for item in resolved_qs:
            diff = (item.resolved_at - item.created_at).total_seconds()
            if diff > 0:
                total_resolution_seconds += diff
        mttr_hours = (
            round((total_resolution_seconds / resolved_count) / 3600, 2)
            if resolved_count > 0
            else 0.0
        )

        by_status = list(
            qs.values("status").annotate(count=Count("id")).order_by("-count")
        )
        by_severity = list(
            qs.values("severity").annotate(count=Count("id")).order_by("severity")
        )
        by_type = list(
            qs.values("issue_type").annotate(count=Count("id")).order_by("-count")
        )

        return Response(
            {
                "total": total,
                "resolved": resolved_count,
                "open": total - resolved_count,
                "breached": breached_count,
                "sla_compliance_pct": sla_compliance,
                "mttr_hours": mttr_hours,
                "by_status": by_status,
                "by_severity": by_severity,
                "by_type": by_type,
            },
            status=status.HTTP_200_OK,
        )


class IncidentExportCsvView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        workspace_slug = request.query_params.get("workspace")
        ws_ids = _accessible_workspace_ids(request.user)
        qs = (
            Incident.objects.select_related("assignee", "workspace")
            .filter(
                Q(workspace_id__in=ws_ids)
                | Q(workspace__isnull=True, reporter=request.user)
            )
            .order_by("-created_at")
        )

        if workspace_slug:
            qs = qs.filter(workspace__slug=workspace_slug)

        response = HttpResponse(content_type="text/csv")
        response["Content-Disposition"] = 'attachment; filename="opsflow_incidents.csv"'

        writer = csv.writer(response)
        writer.writerow([
            "Key",
            "Title",
            "Type",
            "Status",
            "Severity",
            "Priority",
            "Category",
            "Assignee",
            "SLA Breached",
            "Created At",
            "Resolved At",
        ])

        for item in qs:
            writer.writerow([
                item.issue_key or f"#{item.id}",
                item.title,
                item.issue_type,
                item.status,
                item.severity,
                item.priority,
                item.category,
                item.assignee.username if item.assignee else "Unassigned",
                "Yes" if item.is_sla_breached else "No",
                item.created_at.strftime("%Y-%m-%d %H:%M"),
                item.resolved_at.strftime("%Y-%m-%d %H:%M") if item.resolved_at else "",
            ])

        return response


@method_decorator(csrf_exempt, name="dispatch")
class GitHubWebhookView(APIView):
    permission_classes = [permissions.AllowAny]
    authentication_classes = []

    def post(self, request):
        raw_body = request.body or b""
        sig = request.headers.get("X-Hub-Signature-256", "")
        secret = getattr(settings, "GITHUB_WEBHOOK_SECRET", "")

        if not _verify_github_signature(raw_body, sig, secret):
            return Response(
                {"detail": "Invalid webhook signature."},
                status=status.HTTP_401_UNAUTHORIZED,
            )

        delivery_id = request.headers.get("X-GitHub-Delivery", "").strip()
        ttl = getattr(settings, "GITHUB_WEBHOOK_DEDUP_TTL_SECONDS", 86400)
        if delivery_id:
            cache_key = f"gh_delivery:{delivery_id}"
            if cache.get(cache_key):
                return Response({"status": "duplicate_ignored"}, status=status.HTTP_200_OK)
            cache.set(cache_key, True, timeout=ttl)

        try:
            payload = json.loads(raw_body.decode("utf-8"))
        except Exception:
            return Response(
                {"detail": "Invalid JSON payload."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        event = request.headers.get("X-GitHub-Event", "")
        keys = _extract_keys(payload)
        if not keys:
            return Response({"status": "no_issue_key"}, status=status.HTTP_200_OK)

        pr = payload.get("pull_request") or {}
        is_merged = (
            event == "pull_request"
            and payload.get("action") == "closed"
            and bool(pr.get("merged"))
        )
        is_opened = event == "pull_request" and payload.get("action") in {
            "opened",
            "reopened",
        }

        updated_keys = []
        with transaction.atomic():
            for key in keys:
                incident = (
                    Incident.objects.select_for_update()
                    .filter(issue_key__iexact=key)
                    .first()
                )
                if not incident:
                    continue

                old_status = incident.status
                changed = False
                if is_merged and incident.status != "RESOLVED":
                    incident.status = "RESOLVED"
                    changed = True
                elif is_opened and incident.status in {"OPEN", "ESCALATED"}:
                    incident.status = "IN_REVIEW"
                    changed = True

                if changed:
                    update_fields = ["status"]
                    if _has_model_field(Incident, "version"):
                        incident.version = (incident.version or 1) + 1
                        update_fields.append("version")
                    if (
                        is_merged
                        and _has_model_field(Incident, "resolved_at")
                        and not incident.resolved_at
                    ):
                        incident.resolved_at = timezone.now()
                        update_fields.append("resolved_at")

                    incident.save(update_fields=update_fields)
                    log_incident_action(
                        incident=incident,
                        action="GITHUB_WEBHOOK",
                        detail=(
                            f"{event}:{payload.get('action')} "
                            f"({old_status} -> {incident.status}, "
                            f"delivery={delivery_id or 'n/a'})"
                        ),
                        actor=None,
                    )
                    updated_keys.append(key)

        return Response(
            {"status": "processed", "updated": updated_keys},
            status=status.HTTP_200_OK,
        )