from django.db import transaction
from django.utils import timezone
from .models import Incident, IncidentAuditLog
from .models import IncidentAuditLog, Notification, WorkspaceMembership


def log_incident_action(incident, action, detail, actor=None):
    return IncidentAuditLog.objects.create(
        incident=incident,
        actor=actor,
        action=action,
        detail=detail[:255],
    )


def escalate_overdue_incidents():
    now = timezone.now()
    active_statuses = [
        Incident.Status.OPEN,
        Incident.Status.IN_PROGRESS,
    ]

    overdue_qs = Incident.objects.filter(
        status__in=active_statuses,
        sla_due_at__isnull=False,
        sla_due_at__lt=now,
    )

    escalated_count = 0

    for incident in overdue_qs:
        with transaction.atomic():
            # Double-check inside atomic block so it doesn't escalate twice
            locked = Incident.objects.select_for_update().get(pk=incident.pk)
            if locked.status in active_statuses and locked.sla_due_at and locked.sla_due_at < timezone.now():
                locked.status = Incident.Status.ESCALATED
                if not locked.escalated_at:
                    locked.escalated_at = timezone.now()
                locked.save()

                log_incident_action(
                    incident=locked,
                    action="AUTO_ESCALATED",
                    detail=f"SLA deadline ({locked.sla_due_at.isoformat()}) crossed; marked ESCALATED.",
                    actor=None,
                )
                escalated_count += 1

    return escalated_count



def log_incident_action(incident, action, detail, actor=None):
    return IncidentAuditLog.objects.create(
        incident=incident,
        actor=actor,
        action=action,
        detail=detail[:255],
    )


def apply_p1_automation(incident, actor=None):
    """Auto-escalate P1 incidents once and notify workspace members."""
    if incident.severity != incident.Severity.P1:
        return False

    if incident.status in (incident.Status.RESOLVED, incident.Status.CLOSED):
        return False

    changed = False
    if incident.status != incident.Status.ESCALATED:
        incident.status = incident.Status.ESCALATED
        changed = True

    if not incident.escalated_at:
        incident.escalated_at = timezone.now()
        changed = True

    if changed:
        incident.save(update_fields=["status", "escalated_at", "updated_at"])
        label = incident.issue_key or f"#{incident.id}"
        log_incident_action(
            incident=incident,
            action="AUTO_ESCALATED",
            detail=f"Automation rule: {label} auto-escalated due to P1 severity.",
            actor=actor,
        )

        workspace = incident.workspace
        if workspace:
            recipient_ids = set(
                WorkspaceMembership.objects.filter(workspace=workspace).values_list(
                    "user_id", flat=True
                )
            )
            if workspace.owner_id:
                recipient_ids.add(workspace.owner_id)
            if actor:
                recipient_ids.discard(actor.id)

            if recipient_ids:
                Notification.objects.bulk_create(
                    [
                        Notification(
                            recipient_id=uid,
                            workspace=workspace,
                            kind=Notification.Kind.INCIDENT,
                            title=f"P1 Auto-Escalated: {label}",
                            detail=incident.title[:240],
                            target_incident_id=incident.id,
                        )
                        for uid in recipient_ids
                    ]
                )
    return changed