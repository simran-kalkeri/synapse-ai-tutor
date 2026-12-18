"""The whiteboard's Ask AI endpoint and the tutor's provider list."""
from fastapi import FastAPI
from fastapi.testclient import TestClient


def _client():
    from api.v1 import tutor
    from dependencies import get_username

    app = FastAPI()
    app.include_router(tutor.router)
    app.dependency_overrides[get_username] = lambda: "learner"
    return TestClient(app)


def test_the_board_text_and_shapes_reach_the_model(isolated_data, fake_model, sse_events):
    resp = _client().post("/tutor/board", json={
        "topic": "Neural Networks", "question": "Is my formula right?",
        "notes": ["ReLU(x) = max(0, x)", "sigmoid(x) = 1 / (1 + e^x)"],
        "shapes": {"path": 4, "rect": 2, "circle": 0}, "provider": "groq"})
    call = fake_model["calls"][0]
    assert call["prompt"] == "Is my formula right?" and call["provider"] == "groq"
    assert "1. ReLU(x) = max(0, x)\n2. sigmoid(x) = 1 / (1 + e^x)" in call["system_prompt"]
    assert "4 freehand strokes, 2 boxes and 0 circles" in call["system_prompt"]
    events = sse_events(resp)
    assert "".join(e["content"] for e in events if e["type"] == "chunk") == "Self-attention weighs every token."
    assert events[-1]["type"] == "done"


def test_a_blank_question_asks_for_a_review(isolated_data, fake_model):
    from api.v1.tutor import BOARD_DEFAULT_QUESTION

    _client().post("/tutor/board", json={"notes": ["x"]})
    assert fake_model["calls"][0]["prompt"] == BOARD_DEFAULT_QUESTION


def test_an_empty_board_says_so(isolated_data, fake_model):
    _client().post("/tutor/board", json={"question": "What should I draw?"})
    assert "(no text on the board yet)" in fake_model["calls"][0]["system_prompt"]


def test_too_many_notes_are_rejected(isolated_data, fake_model):
    resp = _client().post("/tutor/board", json={"notes": ["n"] * 61})
    assert resp.status_code == 422 and fake_model["calls"] == []


def test_no_model_gives_a_clear_message(isolated_data, monkeypatch, sse_events):
    from backend import llm_client

    def unavailable(*args, **kwargs):
        raise llm_client.LLMUnavailable("no provider")
        yield  # pragma: no cover

    monkeypatch.setattr(llm_client, "stream_response", unavailable)
    events = sse_events(_client().post("/tutor/board", json={"notes": ["x"]}))
    assert "GROQ_API_KEY" in "".join(e["content"] for e in events if e["type"] == "chunk")


def test_providers_lists_what_is_configured(monkeypatch):
    from backend import llm_client

    monkeypatch.setenv("GROQ_API_KEY", "test-key")
    monkeypatch.setattr(llm_client, "_nvidia_config", lambda: ("test-key", "m", "u"))
    monkeypatch.setattr(llm_client, "OLLAMA_ENABLED", False)
    body = _client().get("/tutor/providers").json()
    assert {p["id"]: p["available"] for p in body["providers"]} == {"groq": True, "nvidia": True, "ollama": False}
    assert body["default"] == "groq"
