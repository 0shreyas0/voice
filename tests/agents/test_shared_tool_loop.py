"""D.1 — the shared function-calling loop, exercised with a toy echo tool."""
import httpx
import pytest
from google.genai import types

from agents import shared_tool_loop
from agents.shared_tool_loop import AgentError, LLMUnavailable, run_agent
from tests.agents.fakes import FakeGenAI, live, text_response, tool_response, tool_results

ECHO_TOOL = {
    "name": "echo",
    "description": "Echo the given text back.",
    "input_schema": {"type": "object", "properties": {"text": {"type": "string"}}, "required": ["text"]},
}


def echo_dispatch(name, args):
    assert name == "echo"
    return args["text"]


def test_echo_tool_round_trip():
    first_response = tool_response(("echo", {"text": "hello"}))
    client = FakeGenAI([first_response, text_response("The tool said hello.")])
    messages = [{"role": "user", "content": "echo hello"}]

    reply = run_agent("system", [ECHO_TOOL], echo_dispatch, messages, client=client, model="test-model")

    assert reply == "The tool said hello."
    first, second = client.requests
    config = first["config"]
    assert first["model"] == "test-model" and config.system_instruction == "system"
    [decl] = config.tools[0].function_declarations
    assert (decl.name, decl.description, decl.parameters_json_schema) == ("echo", ECHO_TOOL["description"],
                                                                          ECHO_TOOL["input_schema"])
    assert config.automatic_function_calling.disable is True
    # second request = user turn + model function-call turn + user function-response turn
    assert [c.role for c in second["contents"]] == ["user", "model", "user"]
    # the model turn is sent back unchanged (thought signatures intact)
    assert second["contents"][1] is first_response.candidates[0].content
    assert second["contents"][1].parts[0].thought_signature.startswith(b"sig-")
    call = first_response.function_calls[0]
    assert tool_results(second) == [{"id": call.id, "name": "echo", "response": {"output": "hello"}}]
    assert messages == [{"role": "user", "content": "echo hello"}]  # caller's list untouched


def test_assistant_history_maps_to_model_role():
    client = FakeGenAI([text_response("ok")])
    run_agent("s", [], echo_dispatch, [{"role": "user", "content": "a"}, {"role": "assistant", "content": "b"},
                                      {"role": "user", "content": "c"}], client=client, model="m")
    contents = client.requests[0]["contents"]
    assert [(c.role, c.parts[0].text) for c in contents] == [("user", "a"), ("model", "b"), ("user", "c")]
    assert client.requests[0]["config"].tools is None


def test_parallel_tool_calls_return_in_one_user_turn():
    client = FakeGenAI([tool_response(("echo", {"text": "a"}), ("echo", {"text": "b"})), text_response("ok")])
    run_agent("s", [ECHO_TOOL], echo_dispatch, [{"role": "user", "content": "x"}], client=client, model="m")
    assert [r["response"] for r in tool_results(client.requests[1])] == [{"output": "a"}, {"output": "b"}]


def test_dict_tool_output_is_passed_through():
    client = FakeGenAI([tool_response(("echo", {"text": "a"})), text_response("ok")])
    run_agent("s", [ECHO_TOOL], lambda n, a: {"saved": True}, [{"role": "user", "content": "x"}],
              client=client, model="m")
    assert tool_results(client.requests[1])[0]["response"] == {"output": {"saved": True}}


def test_tool_error_is_returned_to_model_as_error():
    def broken(name, args):
        raise ValueError("duplicate phone")

    client = FakeGenAI([tool_response(("echo", {"text": "a"})), text_response("Sorry, that failed.")])
    reply = run_agent("s", [ECHO_TOOL], broken, [{"role": "user", "content": "x"}], client=client, model="m")

    assert reply == "Sorry, that failed."
    [result] = tool_results(client.requests[1])
    assert result["response"] == {"error": "duplicate phone"}


def test_final_reply_fn_ends_the_loop_without_another_call():
    seen = []
    client = FakeGenAI([tool_response(("echo", {"text": "a"}))])
    reply = run_agent("s", [ECHO_TOOL], echo_dispatch, [{"role": "user", "content": "x"}], client=client,
                      model="m", final_reply_fn=lambda outcomes: seen.append(outcomes) or "templated")
    assert reply == "templated" and len(client.requests) == 1
    assert seen == [[{"name": "echo", "args": {"text": "a"}, "output": "a"}]]


def test_final_reply_fn_returning_none_lets_the_model_answer():
    def broken(name, args):
        raise ValueError("400: too similar")

    seen = []
    client = FakeGenAI([tool_response(("echo", {"text": "a"})), text_response("Those are too similar.")])
    reply = run_agent("s", [ECHO_TOOL], broken, [{"role": "user", "content": "x"}], client=client, model="m",
                      final_reply_fn=lambda outcomes: seen.append(outcomes))
    assert reply == "Those are too similar." and len(client.requests) == 2
    assert seen == [[{"name": "echo", "args": {"text": "a"}, "error": "400: too similar"}]]


def test_max_turns_exceeded_raises():
    client = FakeGenAI(handler=lambda req: tool_response(("echo", {"text": "again"})))
    with pytest.raises(AgentError):
        run_agent("s", [ECHO_TOOL], echo_dispatch, [{"role": "user", "content": "x"}],
                  client=client, model="m", max_turns=3)
    assert len(client.requests) == 3


def test_llm_transport_error_becomes_agent_error():
    def hang(req):
        raise httpx.ReadTimeout("timed out")
    with pytest.raises(AgentError):
        run_agent("s", [], echo_dispatch, [{"role": "user", "content": "x"}], client=FakeGenAI(handler=hang), model="m")


def test_timeout_retries_and_extras_are_applied_per_request():
    client = FakeGenAI([text_response("hi")])
    run_agent("s", [], echo_dispatch, [{"role": "user", "content": "x"}], client=client, model="m",
              timeout=3.0, max_retries=0, max_tokens=512,
              request_extras={"thinking_config": types.ThinkingConfig(thinking_level="low")})
    config = client.requests[0]["config"]
    assert config.http_options.timeout == 10000  # milliseconds; 3s is raised to the API's 10s minimum
    assert config.http_options.retry_options.attempts == 1
    assert config.max_output_tokens == 512 and config.thinking_config.thinking_level.value.lower() == "low"


def test_default_model_comes_from_settings(monkeypatch):
    monkeypatch.setenv("GEMINI_MODEL", "gemini-3.8-flash")
    client = FakeGenAI([text_response("hi")])
    run_agent("s", [], echo_dispatch, [{"role": "user", "content": "x"}], client=client)
    assert client.requests[0]["model"] == "gemini-3.8-flash"


def test_make_client_without_key_raises(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "")
    monkeypatch.setenv("GOOGLE_API_KEY", "")
    with pytest.raises(LLMUnavailable):
        shared_tool_loop.make_client()


@live
def test_live_echo_tool_round_trip():
    seen = []

    def dispatch(name, args):
        seen.append(args["text"])
        return args["text"].upper()

    reply = run_agent("Use the echo tool exactly once, then report what it returned.", [ECHO_TOOL], dispatch,
                      [{"role": "user", "content": "Echo the word 'silent'."}])
    assert seen and "SILENT" in reply.upper()
