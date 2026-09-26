"""Throwaway alert-queue consumer (TODO C.9) — verifies M11 without the admin backend.

Tails the stream with plain XREAD (no consumer group, so it never interferes with the
admin backend's group) and prints each message as one JSON line: {"id": ..., "fields": {...}}.

Run:
    .venv/Scripts/python scripts/throwaway_consumer.py                 # new messages, forever
    .venv/Scripts/python scripts/throwaway_consumer.py --start 0 --count 1 --timeout 10

Exit code: 0 normally; 1 if --count was given and fewer messages arrived before --timeout.
"""
import argparse
import json
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import redis  # noqa: E402

from user_backend.config import get_settings  # noqa: E402

BLOCK_MS = 1000


def main() -> int:
    settings = get_settings()
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--url", default=settings.alert_queue_url, help="Redis URL (default ALERT_QUEUE_URL)")
    parser.add_argument("--stream", default=settings.alert_queue_stream, help="stream (default ALERT_QUEUE_STREAM)")
    parser.add_argument("--start", default="$", help="start id: '$' = only new messages (default), '0' = from beginning")
    parser.add_argument("--count", type=int, default=0, help="exit after N messages (0 = unlimited)")
    parser.add_argument("--timeout", type=float, default=0, help="exit after S seconds (0 = never)")
    args = parser.parse_args()

    r = redis.Redis.from_url(args.url, decode_responses=True, socket_connect_timeout=3, socket_timeout=5)
    last_id = args.start
    if last_id == "$":
        # Pin "$" to a concrete id so nothing added between XREAD calls is missed.
        newest = r.xrevrange(args.stream, count=1)
        last_id = newest[0][0] if newest else "0-0"

    deadline = time.monotonic() + args.timeout if args.timeout > 0 else None
    seen = 0
    while not args.count or seen < args.count:
        block = BLOCK_MS
        if deadline is not None:
            remaining_ms = int((deadline - time.monotonic()) * 1000)
            if remaining_ms <= 0:
                break
            block = min(block, remaining_ms)
        response = r.xread({args.stream: last_id}, count=1, block=block)
        for _stream, messages in response or []:
            for msg_id, fields in messages:
                print(json.dumps({"id": msg_id, "fields": fields}), flush=True)
                last_id = msg_id
                seen += 1
    return 1 if args.count and seen < args.count else 0


if __name__ == "__main__":
    sys.exit(main())
