import base64
import uuid

import pytest
from nacl.public import PrivateKey
from nacl.signing import SigningKey

from tests.detection.conftest import (  # noqa: F401
    client,
    detection_env,
    internal_headers,
    make_user,
    protected_user,
)


@pytest.fixture
def backend_key(monkeypatch):
    key = PrivateKey.generate()
    monkeypatch.setenv("BEACON_PRIVATE_KEY", base64.b64encode(bytes(key)).decode())
    return key


@pytest.fixture
def device(client, protected_user, backend_key):
    signer = SigningKey.generate()
    device_id = f"test-device-{uuid.uuid4()}"
    r = client.post("/api/beacon/devices", headers=protected_user["headers"],
                    json={"device_id": device_id, "public_key": base64.b64encode(bytes(signer.verify_key)).decode()})
    assert r.status_code == 201, r.text
    return {"id": device_id, "signer": signer, "user": protected_user}
