import argparse
import asyncio
import base64
import os
import struct
from datetime import datetime, timezone

SERVICE_UUID = "5e1e0000-5157-4c2b-9c1a-6b3e6e0a51a1"
PACKET_UUID = "5e1e0001-5157-4c2b-9c1a-6b3e6e0a51a1"
PRESENCE = "00000000"
UNKNOWN = 0x7FFF


def decode_envelope(data: bytes) -> tuple[bytes, list[dict]]:
    if len(data) < 3:
        raise ValueError("truncated envelope")
    (packet_length,) = struct.unpack_from(">H", data, 0)
    if len(data) < 3 + packet_length:
        raise ValueError("truncated envelope")
    packet = data[2:2 + packet_length]
    count = data[2 + packet_length]
    entries = data[3 + packet_length:]
    if len(entries) != count * 12:
        raise ValueError("trail length does not match")
    trail = []
    for i in range(count):
        relay_id, seen_at, lat, lng = struct.unpack_from(">4sIhh", entries, i * 12)
        trail.append({
            "relay": relay_id.hex(),
            "seen_at": datetime.fromtimestamp(seen_at, timezone.utc).isoformat(),
            "lat": None if lat == UNKNOWN else lat / 100,
            "lng": None if lng == UNKNOWN else lng / 100,
        })
    return packet, trail


def relay_path(trail: list[dict], relay_id: str, now: datetime) -> list[dict]:
    return [*trail, {"relay": relay_id, "seen_at": now.isoformat(), "lat": None, "lng": None}]


async def run(api: str, email: str, password: str) -> None:
    import httpx
    from bleak import BleakClient, BleakScanner

    async with httpx.AsyncClient(base_url=api, timeout=10) as http:
        login = await http.post("/api/auth/login", json={"email": email, "password": password})
        login.raise_for_status()
        headers = {"Authorization": f"Bearer {login.json()['access_token']}"}
        relay_id = os.urandom(4).hex()
        seen: set[str] = set()
        queue: asyncio.Queue = asyncio.Queue()

        def on_advert(device, advertisement):
            data = advertisement.service_data.get(SERVICE_UUID)
            if not data or len(data) < 4:
                return
            digest = data[:4].hex()
            if digest == PRESENCE or digest in seen:
                return
            seen.add(digest)
            print(f"found SOS hash {digest} from {device.address} rssi {advertisement.rssi}")
            queue.put_nowait((device, digest))

        print(f"laptop relay {relay_id} scanning for SilentSignal phones. Ctrl+C to stop.")
        async with BleakScanner(detection_callback=on_advert, service_uuids=[SERVICE_UUID]):
            while True:
                device, digest = await queue.get()
                try:
                    async with BleakClient(device, timeout=15) as client:
                        envelope = bytes(await client.read_gatt_char(PACKET_UUID))
                    packet, trail = decode_envelope(envelope)
                    body = {
                        "packet_b64": base64.b64encode(packet).decode(),
                        "relay_path": relay_path(trail, relay_id, datetime.now(timezone.utc)),
                    }
                    result = await http.post("/api/beacon/relay", json=body, headers=headers)
                    print(f"uploaded {digest}: HTTP {result.status_code} {result.json()}")
                except Exception as exc:
                    seen.discard(digest)
                    print(f"read or upload failed for {digest}: {exc}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Use this laptop as an online Beacon Link relay")
    parser.add_argument("--api", default="http://127.0.0.1:8000")
    parser.add_argument("--email", required=True)
    parser.add_argument("--password", required=True)
    args = parser.parse_args()
    asyncio.run(run(args.api, args.email, args.password))


if __name__ == "__main__":
    main()
