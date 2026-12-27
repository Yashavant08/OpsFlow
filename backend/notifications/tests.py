from unittest.mock import MagicMock, patch
from django.test import TestCase
from notifications.queue import enqueue_notification


class NotificationQueueTests(TestCase):
    def test_enqueue_returns_false_without_redis_url(self):
        with patch.dict("os.environ", {}, clear=False):
            with patch("notifications.queue.os.getenv", return_value=None):
                self.assertFalse(enqueue_notification("incident.p1_escalated", {"id": 1}))

    def test_enqueue_pushes_job_to_redis_list(self):
        fake_client = MagicMock()
        with patch("notifications.queue.get_redis_client", return_value=fake_client):
            ok = enqueue_notification("incident.sla_escalated", {"issue_key": "BILL-9"})
        self.assertTrue(ok)
        fake_client.rpush.assert_called_once()