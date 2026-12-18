"""The agent tutor, which the React tutor page uses, streams the full adaptive answer."""
from fastapi import FastAPI
from fastapi.testclient import TestClient


def _client(fake_rag):
    from api.v1 import agent
    from dependencies import get_rag_pipeline, get_username

    app = FastAPI()
    app.include_router(agent.router)
    app.dependency_overrides[get_username] = lambda: "learner"
    app.dependency_overrides[get_rag_pipeline] = lambda: fake_rag
    return TestClient(app)


def _ask(fake_rag, monkeypatch, **body):
    from backend import llm_client

    helper_calls = []
    monkeypatch.setattr(llm_client, "generate_response",
                        lambda prompt, **kw: helper_calls.append(kw) or "Like a spotlight on a stage.")
    resp = _client(fake_rag).post("/agent/tutor", json={
        "question": "Explain what self-attention is", "topic": "Transformers", **body})
    return resp, helper_calls


def test_tokens_arrive_exactly_as_the_model_wrote_them(isolated_data, fake_rag, fake_model, monkeypatch, sse_events):
    resp, _ = _ask(fake_rag, monkeypatch)
    events = sse_events(resp)
    text = "".join(e["content"] for e in events if e["type"] == "chunk")
    assert text == "Self-attention weighs every token."  # no spaces inserted between pieces


def test_events_include_plan_sources_metadata_and_done(isolated_data, fake_rag, fake_model, monkeypatch, sse_events):
    resp, _ = _ask(fake_rag, monkeypatch)
    types = [e["type"] for e in sse_events(resp)]
    assert types[0] == "plan" and types[-1] == "done"
    for kind in ("analogy", "chunk", "sources", "metadata"):
        assert kind in types
    assert types.index("sources") > max(i for i, t in enumerate(types) if t == "chunk")


def test_the_chosen_provider_is_used_everywhere(isolated_data, fake_rag, fake_model, monkeypatch, sse_events):
    fake_model["script"]["provider"] = "nvidia"
    resp, helper_calls = _ask(fake_rag, monkeypatch, provider="nvidia")
    assert fake_model["calls"][0]["provider"] == "nvidia"
    assert helper_calls and all(c.get("provider") == "nvidia" for c in helper_calls)
    meta = next(e for e in sse_events(resp) if e["type"] == "metadata")["metadata"]
    assert meta["requested_provider"] == "nvidia" and meta["provider"] == "nvidia"


def test_the_answer_uses_the_full_tutoring_prompt(isolated_data, fake_rag, fake_model, monkeypatch):
    from api.v1.tutor import EXPLAIN_MODE_PROMPTS

    _ask(fake_rag, monkeypatch, explain_mode="eli5")
    prompt = fake_model["calls"][0]["system_prompt"]
    assert EXPLAIN_MODE_PROMPTS["eli5"] in prompt
    assert "Use this analogy in the Analogy section: Like a spotlight on a stage." in prompt
    assert "deep-learning.pdf (Page 42)" in prompt  # retrieved through GraphRAG
    assert "## Practice Questions" in prompt  # the four sections the tutor page's tabs read


def test_both_sides_of_the_conversation_are_saved(isolated_data, fake_rag, fake_model, monkeypatch):
    from backend.student_memory import get_recent_messages

    _ask(fake_rag, monkeypatch)
    msgs = get_recent_messages("learner", "Transformers")
    assert [m["role"] for m in msgs] == ["user", "assistant"]
    assert msgs[1]["content"] == "Self-attention weighs every token."
