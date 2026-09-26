"""B.6, B.7, B.9 — config: collision-checked words, sensitivity, masked GET."""
from user_backend import repo

CONFIG_KEYS = {"codeword_set", "cancelword_set", "codeword_masked", "cancelword_masked", "sensitivity_level"}


def put(client, user, path, body):
    return client.put(f"/api/config/{path}", headers=user["headers"], json=body)


def test_default_config(client, user):
    r = client.get("/api/config", headers=user["headers"])
    assert r.status_code == 200
    assert r.json() == {
        "codeword_set": False,
        "cancelword_set": False,
        "codeword_masked": None,
        "cancelword_masked": None,
        "sensitivity_level": "medium",
    }


def test_set_words_normalized_and_masked(client, user):
    r = put(client, user, "codeword", {"phrase": "  Blue   UMBRELLA "})
    assert r.status_code == 200
    assert set(r.json()) == CONFIG_KEYS
    assert r.json()["codeword_masked"] == "b*** ********"

    r = put(client, user, "cancelword", {"phrase": "All clear now"})
    assert r.status_code == 200

    config = client.get("/api/config", headers=user["headers"]).json()
    assert config["codeword_set"] and config["cancelword_set"]
    assert config["codeword_masked"] == "b*** ********"
    assert config["cancelword_masked"] == "a** ***** ***"
    assert "blue" not in str(config) and "clear" not in str(config)  # never returned in plaintext

    stored = repo.get_safety_config(user["id"])  # repo exposes plaintext for the detection path
    assert stored["codeword"] == "blue umbrella" and stored["cancelword"] == "all clear now"


def test_colliding_pair_400_with_reason(client, user):
    assert put(client, user, "codeword", {"phrase": "is dinner ready"}).status_code == 200
    r = put(client, user, "cancelword", {"phrase": "not right now"})
    assert r.status_code == 400
    reason = r.json()["detail"]
    assert isinstance(reason, str) and "ready" in reason and "right" in reason
    assert repo.get_safety_config(user["id"])["cancelword"] is None  # nothing saved


def test_codeword_checked_against_existing_cancelword(client, user):
    assert put(client, user, "cancelword", {"phrase": "not right now"}).status_code == 200
    r = put(client, user, "codeword", {"phrase": "is dinner ready"})
    assert r.status_code == 400 and "ready" in r.json()["detail"]
    assert repo.get_safety_config(user["id"])["codeword"] is None


def test_generic_word_400(client, user):
    r = put(client, user, "codeword", {"phrase": "help"})
    assert r.status_code == 400 and "help" in r.json()["detail"]
    assert put(client, user, "cancelword", {"phrase": "stop"}).status_code == 400


def test_replacing_a_word_is_allowed(client, user):
    assert put(client, user, "codeword", {"phrase": "blue umbrella"}).status_code == 200
    assert put(client, user, "cancelword", {"phrase": "all clear now"}).status_code == 200
    assert put(client, user, "codeword", {"phrase": "purple elephant"}).status_code == 200
    assert repo.get_safety_config(user["id"])["codeword"] == "purple elephant"


def test_phrase_validation_422(client, user):
    assert put(client, user, "codeword", {"phrase": ""}).status_code == 422
    assert put(client, user, "codeword", {"phrase": "    "}).status_code == 422
    assert put(client, user, "codeword", {"phrase": "x" * 61}).status_code == 422
    assert put(client, user, "cancelword", {}).status_code == 422
    assert put(client, user, "codeword", {"phrase": "zebra " * 10}).status_code == 200  # 59 chars after trim


def test_sensitivity(client, user):
    r = put(client, user, "sensitivity", {"level": "high"})
    assert r.status_code == 200 and r.json()["sensitivity_level"] == "high"
    assert client.get("/api/config", headers=user["headers"]).json()["sensitivity_level"] == "high"


def test_sensitivity_outside_enum_422(client, user):
    assert put(client, user, "sensitivity", {"level": "extreme"}).status_code == 422
    assert put(client, user, "sensitivity", {"level": "HIGH"}).status_code == 422
    assert put(client, user, "sensitivity", {}).status_code == 422
    assert client.get("/api/config", headers=user["headers"]).json()["sensitivity_level"] == "medium"
