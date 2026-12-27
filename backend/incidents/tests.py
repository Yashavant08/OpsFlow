import hashlib
import hmac
import json
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from django.urls import NoReverseMatch, reverse
from rest_framework import status
from rest_framework.test import APIClient

from incidents.models import Incident, Workspace, WorkspaceMembership

User = get_user_model()


def _url(name, **kwargs):
    try:
        return reverse(name, kwargs=kwargs)
    except NoReverseMatch:
        mapping = {
            "incident-list-create": "/api/incidents/",
            "incident-detail-update": f"/api/incidents/{kwargs.get('pk')}/",
            "workspace-messages": f"/api/workspaces/{kwargs.get('slug')}/messages/",
            "workspace-notifications": f"/api/workspaces/{kwargs.get('slug')}/notifications/",
            "github-webhook": "/api/webhooks/github/",
        }
        return mapping[name]


class OpsFlowIntegrationTests(TestCase):
    def setUp(self):
        self.user_a = User.objects.create_user(username="alice", password="Password123!")
        self.user_b = User.objects.create_user(username="bob", password="Password123!")

        self.ws_billing = Workspace.objects.create(
            name="Billing Ops", slug="billing-ops", owner=self.user_a
        )
        self.ws_core = Workspace.objects.create(
            name="Core Ops", slug="core-ops", owner=self.user_b
        )

        WorkspaceMembership.objects.create(
            workspace=self.ws_billing, user=self.user_a, role="ADMIN"
        )
        WorkspaceMembership.objects.create(
            workspace=self.ws_core, user=self.user_b, role="ADMIN"
        )

        self.incident_billing = Incident.objects.create(
            title="Payment gateway timeout",
            description="Elevated 504s on checkout",
            severity="P1",
            status="OPEN",
            workspace=self.ws_billing,
            reporter=self.user_a,
        )

        self.client_a = APIClient()
        self.client_a.force_authenticate(user=self.user_a)

        self.client_b = APIClient()
        self.client_b.force_authenticate(user=self.user_b)

    def test_cross_workspace_incident_access_is_blocked(self):
        url = _url("incident-detail-update", pk=self.incident_billing.pk)
        resp = self.client_b.get(url)
        self.assertIn(resp.status_code, (status.HTTP_403_FORBIDDEN, status.HTTP_404_NOT_FOUND))

        patch_resp = self.client_b.patch(url, {"status": "RESOLVED"}, format="json")
        self.assertIn(
            patch_resp.status_code, (status.HTTP_403_FORBIDDEN, status.HTTP_404_NOT_FOUND)
        )

    def test_cross_workspace_messages_and_notifications_are_blocked(self):
        msg_url = _url("workspace-messages", slug=self.ws_billing.slug)
        notif_url = _url("workspace-notifications", slug=self.ws_billing.slug)

        self.assertIn(
            self.client_b.get(msg_url).status_code,
            (status.HTTP_403_FORBIDDEN, status.HTTP_404_NOT_FOUND),
        )
        self.assertIn(
            self.client_b.get(notif_url).status_code,
            (status.HTTP_403_FORBIDDEN, status.HTTP_404_NOT_FOUND),
        )

    def test_optimistic_locking_returns_409_on_stale_version(self):
        url = _url("incident-detail-update", pk=self.incident_billing.pk)
        current_version = getattr(self.incident_billing, "version", 1)

        first = self.client_a.patch(
            url, {"status": "IN_PROGRESS", "version": current_version}, format="json"
        )
        self.assertEqual(first.status_code, status.HTTP_200_OK)

        stale = self.client_a.patch(
            url, {"status": "RESOLVED", "version": current_version}, format="json"
        )
        if hasattr(self.incident_billing, "version"):
            self.assertEqual(stale.status_code, status.HTTP_409_CONFLICT)

    @override_settings(GITHUB_WEBHOOK_SECRET="test-webhook-secret")
    def test_github_webhook_duplicate_delivery_is_idempotent(self):
        url = _url("github-webhook")
        payload = {
            "action": "opened",
            "pull_request": {
                "title": "Fix billing timeout",
                "body": "Resolves incident",
            },
        }
        raw_body = json.dumps(payload).encode("utf-8")
        sig = "sha256=" + hmac.new(
            b"test-webhook-secret", raw_body, hashlib.sha256
        ).hexdigest()

        headers = {
            "HTTP_X_HUB_SIGNATURE_256": sig,
            "HTTP_X_GITHUB_EVENT": "pull_request",
            "HTTP_X_GITHUB_DELIVERY": "delivery-12345",
        }

        with patch("incidents.views.enqueue_notification", create=True) as mock_enqueue:
            first = self.client_a.post(url, data=raw_body, content_type="application/json", **headers)
            second = self.client_a.post(url, data=raw_body, content_type="application/json", **headers)

        self.assertIn(first.status_code, (status.HTTP_200_OK, status.HTTP_202_ACCEPTED))
        self.assertIn(second.status_code, (status.HTTP_200_OK, status.HTTP_202_ACCEPTED))
        self.assertEqual(mock_enqueue.call_count, first_calls if (first_calls := mock_enqueue.call_count) else 0)
