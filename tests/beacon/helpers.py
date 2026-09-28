import json
import os
import struct

from nacl.public import PublicKey, SealedBox

TYPE_CODES = {"sos": 1, "cancel": 2}


def build_packet(backend_public: bytes, signing_key, *, created_at: int, type_: str = "sos", msg_id: bytes | None = None,
                 ttl: int = 6, hop_count: int = 0, user_id: str = "user", alert_id: str = "alert",
                 device_id: str = "device", reason: str = "manual", test: bool = False,
                 overrides: dict | None = None) -> tuple[bytes, dict]:
    msg_id = msg_id or os.urandom(16)
    payload = {"v": 1, "t": type_, "mid": msg_id.hex(), "ca": created_at, "dev": device_id, "uid": user_id,
               "aid": alert_id, "lat": 19.0176, "lng": 72.8562, "acc": 10, "fix": created_at, "bat": 50, "test": test}
    if type_ == "sos":
        payload["r"] = reason
    payload.update(overrides or {})
    body = json.dumps(payload, separators=(",", ":")).encode()
    ciphertext = SealedBox(PublicKey(backend_public)).encrypt(body + signing_key.sign(body).signature)
    header = struct.pack(">BB16sIBB", 1, TYPE_CODES[type_], msg_id, created_at, ttl, hop_count)
    return header + ciphertext, payload
