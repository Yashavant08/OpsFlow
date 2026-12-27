from datetime import timedelta
from django.conf import settings
from django.contrib.auth.models import AbstractUser
from django.db import models
from django.utils import timezone


class User(AbstractUser):
    class Role(models.TextChoices):
        REPORTER = "REPORTER", "Reporter"
        RESPONDER = "RESPONDER", "Responder"
        ADMIN = "ADMIN", "Admin"

    role = models.CharField(
        max_length=20,
        choices=Role.choices,
        default=Role.REPORTER,
    )


class Workspace(models.Model):
    name = models.CharField(max_length=120)
    slug = models.SlugField(max_length=140, unique=True)
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="owned_workspaces",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["name"]

    def __str__(self):
        return f"{self.name} ({self.slug})"


class WorkspaceMembership(models.Model):
    workspace = models.ForeignKey(
        Workspace,
        on_delete=models.CASCADE,
        related_name="memberships",
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="workspace_memberships",
    )
    role = models.CharField(
        max_length=20,
        choices=User.Role.choices,
        default=User.Role.REPORTER,
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["workspace", "user"],
                name="unique_workspace_member",
            )
        ]

    def __str__(self):
        return f"{self.user.username} -> {self.workspace.slug} [{self.role}]"


# Backward-compatible alias for views importing WorkspaceMember
WorkspaceMember = WorkspaceMembership


class Project(models.Model):
    workspace = models.ForeignKey(
        Workspace,
        on_delete=models.CASCADE,
        related_name="projects",
    )
    name = models.CharField(max_length=120)
    key = models.CharField(max_length=16)
    members = models.ManyToManyField(
        settings.AUTH_USER_MODEL,
        blank=True,
        related_name="projects",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["name"]
        constraints = [
            models.UniqueConstraint(
                fields=["workspace", "key"],
                name="unique_project_key_per_workspace",
            )
        ]

    def __str__(self):
        return f"[{self.workspace.slug}] {self.key} - {self.name}"


class IssueType(models.TextChoices):
    INCIDENT = "INCIDENT", "Incident"
    BUG = "BUG", "Bug"
    TASK = "TASK", "Task"
    SERVICE_REQUEST = "SERVICE_REQUEST", "Service Request"


class IssuePriority(models.TextChoices):
    P1 = "P1", "P1 - Critical"
    P2 = "P2", "P2 - High"
    P3 = "P3", "P3 - Medium"
    P4 = "P4", "P4 - Low"


class ApprovalStatus(models.TextChoices):
    NOT_REQUIRED = "NOT_REQUIRED", "Not Required"
    PENDING = "PENDING", "Pending"
    APPROVED = "APPROVED", "Approved"
    REJECTED = "REJECTED", "Rejected"


class Incident(models.Model):
    class Category(models.TextChoices):
        NETWORK = "NETWORK", "Network / Internet"
        HARDWARE = "HARDWARE", "Hardware / System"
        SOFTWARE = "SOFTWARE", "Software / Portal"
        FACILITY = "FACILITY", "Facility / General"

    class Severity(models.TextChoices):
        P1 = "P1", "P1 - Critical (30 mins)"
        P2 = "P2", "P2 - High (2 hours)"
        P3 = "P3", "P3 - Medium (4 hours)"
        P4 = "P4", "P4 - Low (24 hours)"

    class Status(models.TextChoices):
        OPEN = "OPEN", "Open"
        IN_PROGRESS = "IN_PROGRESS", "In Progress"
        ESCALATED = "ESCALATED", "Escalated"
        RESOLVED = "RESOLVED", "Resolved"
        CLOSED = "CLOSED", "Closed"

    SLA_MINUTES = {
        Severity.P1: 30,
        Severity.P2: 120,
        Severity.P3: 240,
        Severity.P4: 1440,
    }

    workspace = models.ForeignKey(
        Workspace,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="incidents",
    )
    project = models.ForeignKey(
        Project,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="incidents",
    )
    parent = models.ForeignKey(
        "self",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="subtasks",
    )

    issue_key = models.CharField(max_length=32, blank=True, default="")
    issue_type = models.CharField(
        max_length=24,
        choices=IssueType.choices,
        default=IssueType.INCIDENT,
    )
    priority = models.CharField(
        max_length=10,
        choices=IssuePriority.choices,
        default=IssuePriority.P2,
    )

    title = models.CharField(max_length=200)
    description = models.TextField()
    category = models.CharField(
        max_length=20,
        choices=Category.choices,
        default=Category.SOFTWARE,
    )
    severity = models.CharField(
        max_length=10,
        choices=Severity.choices,
        default=Severity.P3,
    )
    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.OPEN,
    )

    steps_to_reproduce = models.TextField(blank=True, default="")
    expected_behavior = models.TextField(blank=True, default="")
    actual_behavior = models.TextField(blank=True, default="")
    environment = models.CharField(max_length=255, blank=True, default="")
    request_type = models.CharField(max_length=120, blank=True, default="")
    approval_status = models.CharField(
        max_length=24,
        choices=ApprovalStatus.choices,
        default=ApprovalStatus.NOT_REQUIRED,
    )

    version = models.PositiveIntegerField(default=1)

    reporter = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="reported_incidents",
    )
    assignee = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="assigned_incidents",
    )

    sla_due_at = models.DateTimeField(blank=True, null=True)
    escalated_at = models.DateTimeField(blank=True, null=True)
    resolved_at = models.DateTimeField(blank=True, null=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["workspace", "status", "severity"]),
            models.Index(fields=["status", "severity"]),
            models.Index(fields=["sla_due_at"]),
        ]

    def save(self, *args, **kwargs):
        if self.project_id and not self.workspace_id:
            self.workspace = self.project.workspace

        if not self.pk and not self.sla_due_at:
            minutes = self.SLA_MINUTES.get(self.severity, 240)
            base_time = self.created_at or timezone.now()
            self.sla_due_at = base_time + timedelta(minutes=minutes)

        if self.status == self.Status.RESOLVED and not self.resolved_at:
            self.resolved_at = timezone.now()

        super().save(*args, **kwargs)

    @property
    def is_sla_breached(self):
        if self.status in [self.Status.RESOLVED, self.Status.CLOSED]:
            return False
        return bool(self.sla_due_at and timezone.now() > self.sla_due_at)

    def __str__(self):
        label = self.issue_key or f"#{self.id}"
        return f"{label} - {self.title} ({self.severity})"


class IncidentComment(models.Model):
    incident = models.ForeignKey(
        Incident,
        on_delete=models.CASCADE,
        related_name="comments",
    )
    author = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="incident_comments",
    )
    message = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at"]

    def __str__(self):
        return f"Comment by {self.author.username} on #{self.incident.id}"


class IncidentAuditLog(models.Model):
    incident = models.ForeignKey(
        Incident,
        on_delete=models.CASCADE,
        related_name="audit_logs",
    )
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="audit_actions",
    )
    action = models.CharField(max_length=50)
    detail = models.CharField(max_length=255)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"[{self.action}] Incident #{self.incident.id}"


class WorkspaceMessage(models.Model):
    workspace = models.ForeignKey(
        Workspace,
        on_delete=models.CASCADE,
        related_name="messages",
    )
    author = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="workspace_messages",
    )
    reply_to = models.ForeignKey(
        "self",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="replies",
    )
    body = models.TextField()
    incident_ref = models.PositiveIntegerField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at", "id"]

    def __str__(self):
        return f"[{self.workspace.slug}] {self.author.username}: {self.body[:30]}"


class MessageReaction(models.Model):
    message = models.ForeignKey(
        WorkspaceMessage,
        on_delete=models.CASCADE,
        related_name="reactions",
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="message_reactions",
    )
    emoji = models.CharField(max_length=16)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["message", "user"],
                name="unique_user_reaction_per_message",
            )
        ]

    def __str__(self):
        return f"{self.user.username} {self.emoji} on #{self.message_id}"


class Notification(models.Model):
    class Kind(models.TextChoices):
        MENTION = "MENTION", "Mention"
        MESSAGE = "MESSAGE", "Message"
        INCIDENT = "INCIDENT", "Incident"

    recipient = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="notifications",
    )
    workspace = models.ForeignKey(
        Workspace,
        on_delete=models.CASCADE,
        related_name="notifications",
    )
    kind = models.CharField(
        max_length=16,
        choices=Kind.choices,
        default=Kind.MESSAGE,
    )
    title = models.CharField(max_length=160)
    detail = models.TextField(blank=True)
    target_incident_id = models.IntegerField(null=True, blank=True)
    is_read = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"[{self.kind}] -> {self.recipient.username}: {self.title}"


class IssueLink(models.Model):
    class Relation(models.TextChoices):
        BLOCKS = "BLOCKS", "Blocks"
        DUPLICATES = "DUPLICATES", "Duplicates"
        RELATES_TO = "RELATES_TO", "Relates to"

    source = models.ForeignKey(
        "Incident", on_delete=models.CASCADE, related_name="outgoing_links"
    )
    target = models.ForeignKey(
        "Incident", on_delete=models.CASCADE, related_name="incoming_links"
    )
    relation = models.CharField(max_length=16, choices=Relation.choices)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ("source", "target", "relation")