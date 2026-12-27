from rest_framework import serializers
from .models import (
    Incident,
    IncidentAuditLog,
    IncidentComment,
    IssueLink,
    MessageReaction,
    Notification,
    Project,
    User,
    Workspace,
    WorkspaceMessage,
)


class UserSummarySerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = ["id", "username", "role"]


class WorkspaceSummarySerializer(serializers.ModelSerializer):
    class Meta:
        model = Workspace
        fields = ["id", "name", "slug"]


class ProjectSummarySerializer(serializers.ModelSerializer):
    class Meta:
        model = Project
        fields = ["id", "name", "key", "workspace"]


class IncidentCommentSerializer(serializers.ModelSerializer):
    author = UserSummarySerializer(read_only=True)

    class Meta:
        model = IncidentComment
        fields = ["id", "incident", "author", "message", "created_at"]
        read_only_fields = ["id", "incident", "author", "created_at"]


class IncidentAuditLogSerializer(serializers.ModelSerializer):
    actor = UserSummarySerializer(read_only=True)

    class Meta:
        model = IncidentAuditLog
        fields = ["id", "incident", "actor", "action", "detail", "created_at"]
        read_only_fields = fields


class SubtaskSummarySerializer(serializers.ModelSerializer):
    class Meta:
        model = Incident
        fields = [
            f
            for f in ["id", "issue_key", "title", "status", "priority", "issue_type"]
            if f in {field.name for field in Incident._meta.get_fields()}
        ]


class IssueLinkSerializer(serializers.ModelSerializer):
    source_key = serializers.SerializerMethodField()
    source_title = serializers.CharField(source="source.title", read_only=True)
    target_key = serializers.SerializerMethodField()
    target_title = serializers.CharField(source="target.title", read_only=True)
    target_status = serializers.CharField(source="target.status", read_only=True)

    class Meta:
        model = IssueLink
        fields = [
            "id",
            "source",
            "source_key",
            "source_title",
            "target",
            "target_key",
            "target_title",
            "target_status",
            "relation",
            "created_at",
        ]
        read_only_fields = ["id", "created_at"]

    def get_source_key(self, obj):
        return getattr(obj.source, "issue_key", None) or f"#{obj.source_id}"

    def get_target_key(self, obj):
        return getattr(obj.target, "issue_key", None) or f"#{obj.target_id}"


class IncidentSerializer(serializers.ModelSerializer):
    workspace = WorkspaceSummarySerializer(read_only=True)
    workspace_id = serializers.PrimaryKeyRelatedField(
        queryset=Workspace.objects.all(),
        source="workspace",
        write_only=True,
        required=False,
        allow_null=True,
    )
    project = ProjectSummarySerializer(read_only=True)
    project_id = serializers.PrimaryKeyRelatedField(
        queryset=Project.objects.all(),
        source="project",
        write_only=True,
        required=False,
        allow_null=True,
    )
    reporter = UserSummarySerializer(read_only=True)
    assignee = UserSummarySerializer(read_only=True)
    assignee_id = serializers.PrimaryKeyRelatedField(
        queryset=User.objects.all(),
        source="assignee",
        write_only=True,
        required=False,
        allow_null=True,
    )
    is_sla_breached = serializers.BooleanField(read_only=True)

    class Meta:
        model = Incident
        fields = [
            "id",
            "workspace",
            "workspace_id",
            "project",
            "project_id",
            "issue_key",
            "issue_type",
            "priority",
            "parent",
            "title",
            "description",
            "category",
            "severity",
            "status",
            "steps_to_reproduce",
            "expected_behavior",
            "actual_behavior",
            "environment",
            "request_type",
            "approval_status",
            "version",
            "reporter",
            "assignee",
            "assignee_id",
            "sla_due_at",
            "escalated_at",
            "resolved_at",
            "is_sla_breached",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "workspace",
            "project",
            "issue_key",
            "reporter",
            "assignee",
            "sla_due_at",
            "escalated_at",
            "resolved_at",
            "is_sla_breached",
            "created_at",
            "updated_at",
        ]

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        model_fields = {f.name for f in self.Meta.model._meta.get_fields()}
        always_keep = {
            "workspace",
            "workspace_id",
            "project",
            "project_id",
            "reporter",
            "assignee",
            "assignee_id",
            "is_sla_breached",
        }
        for name in list(self.fields.keys()):
            if name not in always_keep and name not in model_fields:
                self.fields.pop(name, None)

    def validate(self, attrs):
        workspace = attrs.get("workspace")
        project = attrs.get("project")

        if self.instance is not None:
            if "workspace" not in attrs:
                workspace = self.instance.workspace
            if "project" not in attrs:
                project = self.instance.project

        if (
            project is not None
            and workspace is not None
            and project.workspace_id != workspace.id
        ):
            raise serializers.ValidationError(
                {
                    "project_id": "Selected project does not belong to the selected workspace."
                }
            )

        if project is not None and workspace is None:
            attrs["workspace"] = project.workspace

        return attrs


class ReplyPreviewSerializer(serializers.ModelSerializer):
    author = serializers.CharField(source="author.username", read_only=True)

    class Meta:
        model = WorkspaceMessage
        fields = ["id", "author", "body"]


class WorkspaceMessageSerializer(serializers.ModelSerializer):
    author = serializers.SerializerMethodField()
    reply_to_id = serializers.IntegerField(
        write_only=True, required=False, allow_null=True
    )
    reply_to = ReplyPreviewSerializer(read_only=True)
    reactions = serializers.SerializerMethodField()

    class Meta:
        model = WorkspaceMessage
        fields = [
            "id",
            "author",
            "body",
            "incident_ref",
            "reply_to",
            "reply_to_id",
            "reactions",
            "created_at",
        ]
        read_only_fields = ["id", "author", "reply_to", "reactions", "created_at"]

    def get_author(self, obj):
        return {"id": obj.author_id, "username": obj.author.username}

    def get_reactions(self, obj):
        return {
            r.user.username: r.emoji
            for r in obj.reactions.select_related("user").all()
        }


class NotificationSerializer(serializers.ModelSerializer):
    class Meta:
        model = Notification
        fields = [
            "id",
            "kind",
            "title",
            "detail",
            "target_incident_id",
            "is_read",
            "created_at",
        ]