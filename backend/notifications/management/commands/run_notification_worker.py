import json
import time
from django.core.management.base import BaseCommand
from notifications.queue import DLQ_KEY, QUEUE_KEY, get_redis_client


class Command(BaseCommand):
    help = "Consume Redis notification queue with exponential backoff and DLQ."

    def handle(self, *args, **options):
        client = get_redis_client()
        if not client:
            self.stderr.write("REDIS_URL not configured or redis package missing.")
            return

        self.stdout.write("OpsFlow notification worker started...")
        while True:
            item = client.blpop(QUEUE_KEY, timeout=5)
            if not item:
                continue

            _, raw_job = item
            job = json.loads(raw_job)
            try:
                self._deliver(job)
            except Exception as exc:
                job["attempt"] = job.get("attempt", 0) + 1
                job["last_error"] = str(exc)
                if job["attempt"] <= job.get("max_retries", 3):
                    backoff = 2 ** job["attempt"]
                    self.stderr.write(f"Retry #{job['attempt']} in {backoff}s: {exc}")
                    time.sleep(backoff)
                    client.rpush(QUEUE_KEY, json.dumps(job))
                else:
                    self.stderr.write(f"Moved to DLQ: {job.get('event_type')}")
                    client.rpush(DLQ_KEY, json.dumps(job))

    def _deliver(self, job: dict):
        # Hook here: Slack/Discord webhook, email, or internal audit sink
        self.stdout.write(f"Delivered {job.get('event_type')} -> {job.get('payload')}")