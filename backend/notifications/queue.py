import json
import os
import time
import urllib.request
from django.utils import timezone

QUEUE_KEY = "opsflow:notifications:queue"
DLQ_KEY = "opsflow:notifications:dlq"


def get_redis_client():
    redis_url = os.getenv("REDIS_URL")
    if not redis_url:
        return None
    try:
        import redis
        return redis.Redis.from_url(redis_url, decode_responses=True)
    except Exception:
        return None


def enqueue_notification(event_type: str, payload: dict, max_retries: int = 3) -> bool:
    job = {
        "event_type": event_type,
        "payload": payload,
        "attempt": 0,
        "max_retries": max_retries,
        "enqueued_at": timezone.now().isoformat(),
    }
    client = get_redis_client()
    if not client:
        return False
    client.rpush(QUEUE_KEY, json.dumps(job))
    return True