import hashlib
import hmac
import json
import os
import urllib.request

secret_str = os.environ.get(
    "GITHUB_WEBHOOK_SECRET",
    "afa840b08f2add5f3a2a5587ee5488e1555a9be36f448a6a033f0d6d1bd90b9d",
)
secret = secret_str.encode("utf-8")

payload = {
    "action": "closed",
    "pull_request": {
        "merged": True,
        "title": "fix: resolve BILL-9 escalation",
        "body": "Closes BILL-9",
    },
}
raw = json.dumps(payload).encode("utf-8")
sig = "sha256=" + hmac.new(secret, raw, hashlib.sha256).hexdigest()

headers = {
    "Content-Type": "application/json",
    "X-Hub-Signature-256": sig,
    "X-GitHub-Event": "pull_request",
    "X-GitHub-Delivery": "delivery-test-001",
}

for attempt in (1, 2):
    req = urllib.request.Request(
        "http://127.0.0.1:8000/api/webhooks/github/",
        data=raw,
        headers=headers,
        method="POST",
    )
    with urllib.request.urlopen(req) as resp:
        print(attempt, resp.status, resp.read().decode())