"""RAG search, notes, roadmaps and the dashboard's recent activity."""
import sys
import types

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient


@pytest.fixture
def app_client(isolated_data, fake_rag, monkeypatch):
    from api.v1 import routers
    from dependencies import get_rag_pipeline, get_username
    from storage.json_store import JSONNoteRepository, JSONRoadmapRepository

    notes = JSONNoteRepository()
    notes._notes_dir = str(isolated_data / "notes")
    roadmaps = JSONRoadmapRepository()
    roadmaps._filepath = str(isolated_data / "progress.json")
    monkeypatch.setattr(routers, "_notes_repo", lambda: notes)
    monkeypatch.setattr(routers, "_roadmap_repo", lambda: roadmaps)

    app = FastAPI()
    for r in (routers.rag_router, routers.notes_router, routers.roadmap_router, routers.dashboard_router):
        app.include_router(r)
    app.dependency_overrides[get_username] = lambda: "learner"
    app.dependency_overrides[get_rag_pipeline] = lambda: fake_rag
    return TestClient(app)


# ── RAG search ────────────────────────────────────────────────────────────────

def test_graph_search_returns_the_passages_and_the_widened_query(app_client):
    body = app_client.post("/rag/search", json={"query": "self-attention", "topic": "Transformers",
                                                "method": "graph"}).json()
    assert body["ready"] is True and body["chunks"][0]["page"] == 42
    assert body["expanded_query"] == "self-attention Attention Mechanisms"


def test_plain_search_is_used_otherwise(app_client):
    body = app_client.post("/rag/search", json={"query": "self-attention"}).json()
    assert body["chunks"][0]["page"] == 7 and body["expanded_query"] == "self-attention"


def test_search_says_when_the_index_is_not_ready(app_client, fake_rag):
    fake_rag.is_ready = False
    assert app_client.post("/rag/search", json={"query": "x"}).json() == {
        "chunks": [], "query": "x", "method": "hybrid", "ready": False}


# ── Notes ─────────────────────────────────────────────────────────────────────

@pytest.fixture
def note_generator(monkeypatch):
    calls = []
    module = types.ModuleType("backend.note_generator")
    module.generate_knowledge_note = lambda topic, level, rag: calls.append((topic, level)) or f"# {topic} notes"
    monkeypatch.setitem(sys.modules, "backend.note_generator", module)
    return calls


def test_a_note_is_generated_once_then_listed_read_and_deleted(app_client, note_generator):
    assert app_client.post("/notes/generate", json={"topic": "GANs", "level": "Beginner"}).json() == {
        "status": "ready", "topic": "GANs"}
    assert app_client.post("/notes/generate", json={"topic": "GANs"}).json()["status"] == "exists"
    assert note_generator == [("GANs", "Beginner")]

    assert [n["topic"] for n in app_client.get("/notes/").json()] == ["Gans"]
    assert app_client.get("/notes/GANs").json()["content"] == "# GANs notes"

    app_client.delete("/notes/GANs")
    assert app_client.get("/notes/GANs").status_code == 404


def test_a_failed_note_reports_the_error(app_client, monkeypatch):
    module = types.ModuleType("backend.note_generator")

    def broken(topic, level, rag):
        raise RuntimeError("model offline")

    module.generate_knowledge_note = broken
    monkeypatch.setitem(sys.modules, "backend.note_generator", module)
    body = app_client.post("/notes/generate", json={"topic": "CNNs"}).json()
    assert body["status"] == "error" and "model offline" in body["error"]


# ── Roadmaps ──────────────────────────────────────────────────────────────────

def test_a_roadmap_starts_from_the_learners_gaps_and_advances(app_client):
    from backend import progress_tracker
    progress_tracker.update_assessment_score("learner", "Transformers", 19, 30, "Intermediate",
                                             ["Vectors & Embeddings"])

    first = app_client.get("/roadmap/Transformers").json()
    assert first["level"] == "Intermediate"
    steps = first["steps"]
    assert steps and [s["order"] for s in steps] == sorted(s["order"] for s in steps)
    assert any("Vectors & Embeddings" in s["name"] for s in steps)

    current = next(s for s in steps if s["is_current"])
    updated = app_client.post(f"/roadmap/Transformers/step/{current['name']}/complete").json()["steps"]
    done = next(s for s in updated if s["name"] == current["name"])
    assert done["status"] == "complete"
    assert sum(1 for s in updated if s["status"] == "current") <= 1

    again = app_client.get("/roadmap/Transformers").json()["steps"]  # loaded from disk, not regenerated
    assert next(s for s in again if s["name"] == current["name"])["status"] == "complete"


# ── Dashboard ─────────────────────────────────────────────────────────────────

def test_recent_activity_shows_each_attempts_score_and_time(app_client):
    from backend import progress_tracker
    progress_tracker.update_assessment_score("learner", "RNNs", 19, 30, "Intermediate", [])

    body = app_client.get("/dashboard/stats").json()
    item = body["recent_activity"][0]
    assert item["topic"] == "RNNs" and item["details"] == "Score: 63%" and item["timestamp"]
    assert body["mastery_by_topic"]["RNNs"] == 63
