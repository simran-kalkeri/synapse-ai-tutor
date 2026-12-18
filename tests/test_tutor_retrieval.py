"""The /tutor/explain route streams an answer built from GraphRAG passages and the learner's profile."""
from fastapi import FastAPI
from fastapi.testclient import TestClient


def _client(fake_rag):
    from api.v1 import tutor
    from dependencies import get_rag_pipeline, get_username

    app = FastAPI()
    app.include_router(tutor.router)
    app.dependency_overrides[get_username] = lambda: "learner"
    app.dependency_overrides[get_rag_pipeline] = lambda: fake_rag
    return TestClient(app)


def test_graph_passages_reach_the_model_and_come_back_as_sources(isolated_data, fake_rag, fake_model, sse_events):
    resp = _client(fake_rag).post("/tutor/explain", json={
        "topic": "Transformers", "question": "What is self-attention?", "level": "Intermediate"})
    events = sse_events(resp)

    prompt = fake_model["calls"][0]["system_prompt"]
    assert "deep-learning.pdf (Page 42)" in prompt  # the GraphRAG passage, not the plain-search one

    chunks = [e["content"] for e in events if e["type"] == "chunk"]
    assert chunks == fake_model["script"]["pieces"]  # each piece forwarded as written
    sources = next(e for e in events if e["type"] == "sources")["sources"]
    assert sources[0]["source"] == "deep-learning.pdf" and sources[0]["page"] == 42
    meta = next(e for e in events if e["type"] == "metadata")["metadata"]
    assert meta["provider"] == "groq" and meta["fallback_used"] is False
    assert events[-1]["type"] == "done"


def test_the_learners_assessed_level_and_gaps_shape_the_prompt(isolated_data, fake_rag, fake_model, sse_events):
    from backend import progress_tracker
    progress_tracker.update_assessment_score("learner", "Transformers", 9, 30, "Beginner",
                                             ["Vectors & Embeddings", "Sequence Modeling"])

    _client(fake_rag).post("/tutor/explain", json={
        "topic": "Transformers", "question": "What is self-attention?", "level": "Advanced",
        "explain_mode": "exam"})

    prompt = fake_model["calls"][0]["system_prompt"]
    assert "Level: Beginner" in prompt  # the assessed level wins over the one the client sent
    assert "Vectors & Embeddings" in prompt and "Current Mastery: 30%" in prompt
    assert "concise exam-ready explanation" in prompt


def test_the_exchange_is_remembered(isolated_data, fake_rag, fake_model):
    from backend.student_memory import get_recent_messages

    _client(fake_rag).post("/tutor/explain", json={"topic": "Transformers", "question": "Why scale by sqrt(d)?"})
    roles = [(m["role"], m["content"]) for m in get_recent_messages("learner", "Transformers")]
    assert roles == [("user", "Why scale by sqrt(d)?"), ("assistant", "".join(fake_model["script"]["pieces"]))]
