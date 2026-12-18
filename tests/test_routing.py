"""Questions go to the model the router picks for their kind, on the provider the learner chose."""
import pytest

from ai.llm.router import select_model
from backend import llm_client

SMALL, LARGE = "llama-3.1-8b-instant", "llama-3.3-70b-versatile"

SIMPLE = "What is a CNN?"
CONCEPTUAL = "How does attention help a model handle long sentences?"
CODE = "Write a Python function for softmax"
RESEARCH = "Give a literature review of diffusion models"


@pytest.fixture
def calls(monkeypatch):
    """Record which (provider, model) answers; scripted failures go in `fail`."""
    seen, fail = [], set()

    def make(name):
        def call(prompt, system_prompt, temperature, max_tokens, model=None):
            used_model = model if name != "nvidia" else "nemotron"
            seen.append((name, used_model))
            if (name, used_model) in fail:
                raise ConnectionError("model unavailable")
            return f"answer from {used_model}"
        return call

    for name in ("groq", "nvidia", "ollama"):
        monkeypatch.setattr(llm_client, f"_call_{name}", make(name))
    monkeypatch.setattr(llm_client, "OLLAMA_ENABLED", False)
    monkeypatch.setattr(llm_client, "_nvidia_config", lambda: ("", "nemotron", "u"))
    return seen, fail


@pytest.mark.parametrize("question, model", [
    (SIMPLE, SMALL), (CONCEPTUAL, LARGE), (CODE, LARGE), (RESEARCH, LARGE),
])
def test_each_kind_of_question_gets_its_groq_model(calls, question, model):
    seen, _ = calls
    assert llm_client.generate_response(question) == f"answer from {model}"
    assert seen == [("groq", model)]


def test_choosing_groq_still_routes_by_question(calls):
    seen, _ = calls
    llm_client.generate_response(SIMPLE, provider="groq")
    llm_client.generate_response(CONCEPTUAL, provider="groq")
    assert seen == [("groq", SMALL), ("groq", LARGE)]


def test_research_questions_go_to_nvidia_when_it_is_set_up(calls, monkeypatch):
    seen, _ = calls
    monkeypatch.setattr(llm_client, "_nvidia_config", lambda: ("test-key", "nemotron", "u"))
    llm_client.generate_response(RESEARCH)
    assert seen == [("nvidia", "nemotron")]


def test_a_chosen_provider_wins_over_the_router(calls, monkeypatch):
    seen, _ = calls
    monkeypatch.setattr(llm_client, "_nvidia_config", lambda: ("test-key", "nemotron", "u"))
    llm_client.generate_response(RESEARCH, provider="groq")
    assert seen == [("groq", LARGE)]


def test_the_default_model_steps_in_if_the_routed_one_fails(calls):
    seen, fail = calls
    fail.add(("groq", SMALL))
    assert llm_client.generate_response(SIMPLE) == f"answer from {LARGE}"
    assert seen == [("groq", SMALL), ("groq", LARGE)]


def test_an_explicit_model_is_used_as_given(calls):
    seen, _ = calls
    llm_client.generate_response(SIMPLE, model="llama-3.3-70b-specdec")
    assert seen == [("groq", "llama-3.3-70b-specdec")]


def test_nothing_answering_returns_the_offline_marker(calls):
    _, fail = calls
    fail.update({("groq", SMALL), ("groq", LARGE)})
    assert llm_client.generate_response(SIMPLE) == "__LLM_OFFLINE__"


def test_streaming_reports_the_routed_model(monkeypatch):
    monkeypatch.setattr(llm_client, "OLLAMA_ENABLED", False)
    asked = []

    def fake_groq(prompt, system_prompt, temperature, max_tokens, model):
        asked.append(model)
        yield "ok"

    monkeypatch.setattr(llm_client, "_stream_groq", fake_groq)
    used = {}
    assert list(llm_client.stream_response(SIMPLE, provider="groq", used=used)) == ["ok"]
    assert asked == [SMALL] and used == {"requested_provider": "groq", "provider": "groq", "model": SMALL}


def test_select_model_keeps_the_tier_within_a_pinned_provider():
    assert select_model(SIMPLE, override_provider="groq") == (SMALL, "groq")
    assert select_model(RESEARCH, override_provider="groq") == (LARGE, "groq")
    assert select_model(RESEARCH)[1] == "nvidia"
    assert select_model(SIMPLE, override_provider="nvidia")[1] == "nvidia"
