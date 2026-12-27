from django.db import transaction
from django.utils import timezone
from notifications.queue import enqueue_notification
from .models import Incident, IncidentAuditLog, Notification, WorkspaceMembership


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

    for incident in overdue_qs.only("pk"):
        with transaction.atomic():
            locked = Incident.objects.select_for_update().get(pk=incident.pk)
            current_time = timezone.now()
            if (
                locked.status in active_statuses
                and locked.sla_due_at
                and locked.sla_due_at < current_time
            ):
                locked.status = Incident.Status.ESCALATED
                if not locked.escalated_at:
                    locked.escalated_at = current_time
                locked.save(update_fields=["status", "escalated_at", "updated_at"])

                log_incident_action(
                    incident=locked,
                    action="AUTO_ESCALATED",
                    detail=f"SLA deadline ({locked.sla_due_at.isoformat()}) crossed; marked ESCALATED.",
                    actor=None,
                )
                label = locked.issue_key or f"#{locked.id}"
                transaction.on_commit(
                    lambda inc_id=locked.id, ws_id=locked.workspace_id, lbl=label, title=locked.title: enqueue_notification(
                        "incident.sla_escalated",
                        {
                            "incident_id": inc_id,
                            "workspace_id": ws_id,
                            "issue_key": lbl,
                            "title": title,
                        },
                    )
                )
                escalated_count += 1

    return escalated_count


def apply_p1_automation(incident, actor=None):
    """Auto-escalate P1 incidents once, create in-app notifications, and enqueue async alerts."""
    if incident.severity != incident.Severity.P1:
        return False

    if incident.status in (incident.Status.RESOLVED, incident.Status.CLOSED):
        return False

    changed = False
    now = timezone.now()
    if incident.status != incident.Status.ESCALATED:
        incident.status = incident.Status.ESCALATED
        changed = True

    if not incident.escalated_at:
        incident.escalated_at = now
        changed = True

    if not changed:
        return False

    label = incident.issue_key or f"#{incident.id}"
    recipient_ids = set()
    workspace = incident.workspace

    if workspace:
        recipient_ids.update(
            WorkspaceMembership.objects.filter(workspace=workspace).values_list(
                "user_id", flat=True
            )
        )
        if workspace.owner_id:
            recipient_ids.add(workspace.owner_id)
        if actor:
            recipient_ids.discard(actor.id)

    with transaction.atomic():
        incident.save(update_fields=["status", "escalated_at", "updated_at"])

        log_incident_action(
            incident=incident,
            action="AUTO_ESCALATED",
            detail=f"Automation rule: {label} auto-escalated due to P1 severity.",
            actor=actor,
        )

        if workspace and recipient_ids:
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

        transaction.on_commit(
            lambda inc_id=incident.id, ws_id=incident.workspace_id, lbl=label, title=incident.title, recips=sorted(recipient_ids): enqueue_notification(
                "incident.p1_escalated",
                {
                    "incident_id": inc_id,
                    "workspace_id": ws_id,
                    "issue_key": lbl,
                    "title": title,
                    "recipient_ids": recips,
                },
            )
        )

    return True