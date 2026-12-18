"""Answers reach the client as the model writes them, from the provider the learner picked."""
import asyncio
import threading
import time

import pytest

from api.v1.streaming import iterate_in_thread
from backend import llm_client


# ── The thread-to-async bridge ────────────────────────────────────────────────

def test_each_piece_is_sent_before_the_model_finishes():
    seen_first = threading.Event()

    def model():
        yield "first"
        seen_first.wait(5)  # only continues once the client has received "first"
        yield "second"

    async def client():
        got = []
        async for piece in iterate_in_thread(model):
            got.append(piece)
            if piece == "first":
                seen_first.set()
        return got

    start = time.monotonic()
    assert asyncio.run(client()) == ["first", "second"]
    assert time.monotonic() - start < 4  # buffering the whole answer would wait out the 5 s


def test_a_model_error_reaches_the_route():
    def model():
        yield "part"
        raise ValueError("connection dropped")

    async def client():
        got = []
        with pytest.raises(ValueError, match="connection dropped"):
            async for piece in iterate_in_thread(model):
                got.append(piece)
        return got

    assert asyncio.run(client()) == ["part"]


def test_the_model_stops_when_the_client_leaves():
    produced = []

    def model():
        while True:
            produced.append(1)
            time.sleep(0.005)
            yield "x"

    async def client():
        stream = iterate_in_thread(model)
        for _ in range(3):
            await stream.__anext__()
        await stream.aclose()
        await asyncio.sleep(0.2)
        settled = len(produced)
        await asyncio.sleep(0.2)
        return settled, len(produced)

    settled, later = asyncio.run(client())
    assert later == settled


# ── Choosing and falling back between providers ────────────────────────────────

@pytest.fixture
def providers(monkeypatch):
    """Scripted providers; each entry is a list of pieces, or an exception to raise."""
    script = {"groq": ["g1", "g2"], "nvidia": ["n1"], "ollama": ["o1"]}
    called = []

    def make(name):
        def stream(prompt, system_prompt, temperature, max_tokens, model):
            called.append(name)
            for item in script[name]:
                if isinstance(item, Exception):
                    raise item
                yield item
        return stream

    for name in script:
        monkeypatch.setattr(llm_client, f"_stream_{name}", make(name))
    monkeypatch.setattr(llm_client, "OLLAMA_ENABLED", False)
    return script, called


def test_the_chosen_provider_answers(providers):
    used = {}
    assert list(llm_client.stream_response("q", provider="nvidia", used=used)) == ["n1"]
    assert used["provider"] == "nvidia" and used["requested_provider"] == "nvidia"


def test_falls_back_if_the_chosen_provider_fails_before_answering(providers):
    script, called = providers
    script["nvidia"] = [ConnectionError("no key")]
    used = {}
    assert list(llm_client.stream_response("q", provider="nvidia", used=used)) == ["g1", "g2"]
    assert called == ["nvidia", "groq"]
    assert used["provider"] == "groq" and used["requested_provider"] == "nvidia"


def test_a_failure_part_way_through_is_reported_not_hidden(providers):
    script, called = providers
    script["groq"] = ["g1", ConnectionError("reset")]
    got = []
    with pytest.raises(llm_client.LLMStreamError):
        for piece in llm_client.stream_response("q"):
            got.append(piece)
    assert got == ["g1"] and called == ["groq"]  # no second answer spliced onto the first


def test_no_provider_raises_unavailable(providers):
    script, _ = providers
    script["groq"] = [ConnectionError("GROQ_API_KEY is not set")]
    with pytest.raises(llm_client.LLMUnavailable, match="GROQ_API_KEY"):
        list(llm_client.stream_response("q"))


def test_default_order_puts_ollama_first_when_enabled(providers, monkeypatch):
    _, called = providers
    monkeypatch.setattr(llm_client, "OLLAMA_ENABLED", True)
    assert list(llm_client.stream_response("q")) == ["o1"]
    assert called == ["ollama"]


def test_available_providers_follow_the_configuration(monkeypatch):
    monkeypatch.setenv("GROQ_API_KEY", "test-key")
    monkeypatch.setattr(llm_client, "_nvidia_config", lambda: ("", "m", "u"))
    monkeypatch.setattr(llm_client, "OLLAMA_ENABLED", False)
    status = {p["id"]: p["available"] for p in llm_client.available_providers()}
    assert status == {"groq": True, "nvidia": False, "ollama": False}


# ── The tutoring prompt and its fallback ───────────────────────────────────────

def test_tutoring_stream_falls_back_to_textbook_passages(monkeypatch):
    def unavailable(*args, **kwargs):
        raise llm_client.LLMUnavailable("no provider")
        yield  # pragma: no cover

    monkeypatch.setattr(llm_client, "stream_response", unavailable)
    used = {}
    text = "".join(llm_client.stream_tutoring_response(
        topic="Transformers", level="Beginner", knowledge_gaps=["Vectors & Embeddings"],
        retrieved_chunks=[{"source": "book.pdf", "page": 3, "text": "Attention is all you need."}],
        student_question="What is attention?", used=used))
    assert used["fallback_used"] is True
    assert "Attention is all you need." in text and "## Practice Questions" in text


def test_blocking_and_streaming_paths_send_the_same_prompt(monkeypatch):
    prompts = []
    monkeypatch.setattr(llm_client, "generate_response",
                        lambda prompt, system_prompt=None, **kw: prompts.append(system_prompt) or "## Explanation\nok")

    def record(prompt, system_prompt=None, **kw):
        prompts.append(system_prompt)
        yield "ok"

    monkeypatch.setattr(llm_client, "stream_response", record)
    args = dict(topic="RNNs", level="Advanced", knowledge_gaps=["Backpropagation"],
                retrieved_chunks=[{"source": "b.pdf", "page": 1, "text": "Recurrent nets."}],
                student_question="Why do gradients vanish?", mastery=40,
                extra_system_instruction="Be rigorous.")
    result = llm_client.generate_tutoring_response(**args)
    list(llm_client.stream_tutoring_response(**args))
    assert prompts[0] == prompts[1]
    assert "Level: Advanced" in prompts[0] and "Backpropagation" in prompts[0]
    assert "Be rigorous." in prompts[0] and "b.pdf (Page 1)" in prompts[0]
    assert result["sources"] == [{"source": "b.pdf", "page": 1, "text": "Recurrent nets."}]
