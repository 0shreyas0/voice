"""D.2 — Onboarding Agent: valid saves are confirmed without a second Gemini call; a colliding pair
-> backend 400 surfaced -> the model warns (2 calls)."""
from agents import onboarding_agent
from tests.agents.fakes import FakeGenAI, MockBackend, live, text_response, tool_response, tool_results

COLLISION_DETAIL = "Code word and cancel word sound too similar ('ready' / 'right'); choose more distinct phrases."


def _backend():
    """Stateful mock backend. Rejects the demo collision pair the way the real collision_check does,
    and serves GET /api/config + GET /api/contacts from what was saved."""
    state = {"codeword": None, "cancelword": None, "sensitivity": "medium", "contacts": []}

    def config():
        mask = lambda p: None if p is None else p[0] + "".join(" " if ch == " " else "*" for ch in p[1:])
        return {"codeword_set": state["codeword"] is not None, "cancelword_set": state["cancelword"] is not None,
                "codeword_masked": mask(state["codeword"]), "cancelword_masked": mask(state["cancelword"]),
                "sensitivity_level": state["sensitivity"]}

    def set_word(key):
        def handler(body):
            other = state["cancelword" if key == "codeword" else "codeword"]
            if {body["phrase"], other} == {"is dinner ready", "not right now"}:
                return 400, {"detail": COLLISION_DETAIL}
            state[key] = body["phrase"]
            return 200, config()
        return handler

    def set_sensitivity(body):
        state["sensitivity"] = body["level"]
        return 200, config()

    def add_contact(body):
        contact = {"id": f"c-{len(state['contacts']) + 1}", "name": body["name"], "phone": body["phone"],
                   "role": body.get("role", "other"), "priority_order": 0, "created_at": "2026-09-26T12:00:00+00:00"}
        state["contacts"].append(contact)
        return 201, contact

    return MockBackend({
        ("PUT", "/api/config/codeword"): set_word("codeword"),
        ("PUT", "/api/config/cancelword"): set_word("cancelword"),
        ("PUT", "/api/config/sensitivity"): set_sensitivity,
        ("POST", "/api/contacts"): add_contact,
        ("GET", "/api/config"): lambda b: (200, config()),
        ("GET", "/api/contacts"): lambda b: (200, state["contacts"]),
    })


def test_valid_pair_saves_and_confirms_in_one_call():
    mock = _backend()
    client = FakeGenAI([
        tool_response(("set_codeword", {"phrase": "purple giraffe"}), ("set_cancelword", {"phrase": "pineapple sunrise"})),
    ])
    messages = [{"role": "user", "content": "Code word 'purple giraffe', cancel word 'pineapple sunrise'."}]

    reply = onboarding_agent.chat(mock.client(token="user-token"), messages, client=client)

    assert len(client.requests) == 1  # the confirmation is templated, not a second Gemini call
    assert reply == "Your code word is saved.\nYour cancel word is saved.\nStill to set up: a trusted contact."
    assert mock.bodies("PUT", "/api/config/codeword") == [{"phrase": "purple giraffe"}]
    assert mock.bodies("PUT", "/api/config/cancelword") == [{"phrase": "pineapple sunrise"}]
    assert all(c[3]["authorization"] == "Bearer user-token" for c in mock.calls)  # acts as the user


def test_sequential_intent_the_model_did_not_finish_is_listed():
    mock = _backend()
    client = FakeGenAI([tool_response(("set_codeword", {"phrase": "purple giraffe"}))])
    reply = onboarding_agent.chat(mock.client(token="t"), [{"role": "user", "content": "x"}], client=client)
    assert len(client.requests) == 1
    assert reply == "Your code word is saved.\nStill to set up: a cancel word, a trusted contact."


def test_contact_and_sensitivity_confirmation_and_complete_setup():
    mock = _backend()
    mock.routes[("GET", "/api/config")] = (200, {"codeword_set": True, "cancelword_set": True,
                                                 "codeword_masked": "p*****", "cancelword_masked": "p*****",
                                                 "sensitivity_level": "high"})
    client = FakeGenAI([
        tool_response(("add_contact", {"name": "Priya", "phone": "+15555550100", "role": "primary"}),
                      ("add_contact", {"name": "Bo", "phone": "+15555550101"}),
                      ("set_sensitivity", {"level": "high"})),
    ])
    reply = onboarding_agent.chat(mock.client(token="t"), [{"role": "user", "content": "x"}], client=client)

    assert len(client.requests) == 1
    assert reply == "Added Priya as a primary contact.\nAdded Bo as a trusted contact.\nSensitivity set to high."
    assert mock.bodies("POST", "/api/contacts") == [{"name": "Priya", "phone": "+15555550100", "role": "primary"},
                                                    {"name": "Bo", "phone": "+15555550101"}]
    assert mock.bodies("PUT", "/api/config/sensitivity") == [{"level": "high"}]


def test_colliding_pair_backend_400_is_surfaced_and_agent_warns_in_two_calls():
    mock = _backend()
    warning = ("'not right now' sounds too close to 'is dinner ready' (ready/right). "
               "How about 'all clear', 'purple giraffe' or 'green light'?")
    client = FakeGenAI([
        tool_response(("set_codeword", {"phrase": "is dinner ready"}), ("set_cancelword", {"phrase": "not right now"})),
        text_response(warning),
    ])
    messages = [{"role": "user", "content": "My code word is 'is dinner ready', my cancel word is 'not right now'."}]

    reply = onboarding_agent.chat(mock.client(token="t"), messages, client=client)

    assert reply == warning and len(client.requests) == 2
    ok, rejected = tool_results(client.requests[1])
    assert "output" in ok["response"]
    assert rejected["response"] == {"error": f"400: {COLLISION_DETAIL}"}  # backend reason reaches the model


def test_validation_errors_are_flattened_for_the_model():
    mock = MockBackend({("POST", "/api/contacts"): (422, {"detail": [
        {"loc": ["body", "phone"], "msg": "invalid phone number", "type": "value_error"}]})})
    client = FakeGenAI([tool_response(("add_contact", {"name": "Bo", "phone": "12"})), text_response("x")])
    onboarding_agent.chat(mock.client(token="t"), [{"role": "user", "content": "x"}], client=client)
    assert len(client.requests) == 2
    [result] = tool_results(client.requests[1])
    assert result["response"] == {"error": "422: phone: invalid phone number"}


def test_text_only_reply_is_one_call():
    mock = _backend()
    client = FakeGenAI([text_response("Hi! What code word would you like?")])
    reply = onboarding_agent.chat(mock.client(token="t"), [{"role": "user", "content": "hi"}], client=client)
    assert reply == "Hi! What code word would you like?" and len(client.requests) == 1 and mock.calls == []


def test_checklist_failure_still_confirms_the_saves():
    mock = _backend()
    mock.routes[("GET", "/api/config")] = (500, {"detail": "boom"})
    client = FakeGenAI([tool_response(("set_sensitivity", {"level": "low"}))])
    reply = onboarding_agent.chat(mock.client(token="t"), [{"role": "user", "content": "x"}], client=client)
    assert reply == "Sensitivity set to low." and len(client.requests) == 1


@live
def test_live_valid_pair_saves():
    mock = _backend()
    reply = onboarding_agent.chat(mock.client(token="t"), [{"role": "user", "content":
        "Please set my code word to 'purple giraffe' and my cancel word to 'pineapple sunrise'."}])
    assert mock.bodies("PUT", "/api/config/codeword") == [{"phrase": "purple giraffe"}]
    # If Gemini makes the two saves in separate rounds, the first round's confirmation ends the turn
    # and lists the cancel word as still to set up.
    saved_cancel = mock.bodies("PUT", "/api/config/cancelword") == [{"phrase": "pineapple sunrise"}]
    assert saved_cancel or "Still to set up: a cancel word" in reply, reply


@live
def test_live_colliding_pair_warns():
    mock = _backend()
    reply = onboarding_agent.chat(mock.client(token="t"), [{"role": "user", "content":
        "My code word is 'is dinner ready' and my cancel word is 'not right now'."}])
    # The pair must never both be saved. The user is warned — by the model itself, via the backend's
    # 400, or (if only the code word was saved this round) by the "Still to set up" line.
    config = mock.client(token="t").get_config()
    assert not (config["codeword_set"] and config["cancelword_set"])
    # §5.1 allows either warning: too similar to each other, or too generic for everyday speech.
    warned = any(word in reply.lower() for word in ("similar", "confus", "sound", "close", "alike", "collision",
                                                    "common", "generic", "everyday", "accident"))
    assert warned or "Still to set up: a cancel word" in reply, reply
