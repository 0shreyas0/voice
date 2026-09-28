import base64

from nacl.public import PrivateKey


def main() -> None:
    key = PrivateKey.generate()
    print(f"BEACON_PRIVATE_KEY={base64.b64encode(bytes(key)).decode()}")
    print(f"# BEACON_PUBLIC_KEY={base64.b64encode(bytes(key.public_key)).decode()}")


if __name__ == "__main__":
    main()
