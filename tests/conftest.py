"""Shared test setup.

Puts the app's import roots on sys.path in the order the running app sees them
(`cd backend && uvicorn main:app`): synapse_ai_tutor/ first, so `backend.*` is the
AI core, then backend/ for `api`, `schemas` and `dependencies`, then visual_engine/.
"""
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
for path in (ROOT / "visual_engine", ROOT / "backend", ROOT / "synapse_ai_tutor"):
    if str(path) not in sys.path:
        sys.path.insert(0, str(path))


import pytest  # noqa: E402


@pytest.fixture
def isolated_data(tmp_path, monkeypatch):
    """Point the learner's progress and memory files at a temp folder."""
    from backend import progress_tracker, student_memory

    monkeypatch.setattr(progress_tracker, "PROGRESS_FILE", str(tmp_path / "progress.json"))
    monkeypatch.setattr(student_memory, "MEMORY_FILE", tmp_path / "student_memory.json")
    return tmp_path


def read_events(response):
    """Parse a server-sent-events response body into a list of event dicts."""
    import json

    return [json.loads(line[len("data: "):]) for line in response.text.splitlines()
            if line.startswith("data: ")]


@pytest.fixture
def sse_events():
    return read_events


class FakeRag:
    """Stands in for backend.rag.RAGPipeline, returning one known passage."""
    is_ready = True
    passage = {"source": "deep-learning.pdf", "page": 42,
               "text": "Self-attention lets every token attend to every other token."}

    def graph_rag_search(self, question, topic, k=6):
        # Same shape as RAGPipeline.graph_rag_search
        return {"chunks": [dict(self.passage)], "expanded_query": f"{question} Attention Mechanisms",
                "matched_concepts": [], "neighbour_concepts": [], "retrieval_method": "GraphRAG",
                "graph_stats": {}}

    def search(self, query, k=5):
        return [dict(self.passage, page=7)]


@pytest.fixture
def fake_rag():
    return FakeRag()


@pytest.fixture
def fake_model(monkeypatch):
    """Replace the model with a scripted stream and record what it was asked."""
    from backend import llm_client

    calls = []
    script = {"pieces": ["Self-", "attention ", "weighs ", "every token."], "provider": "groq",
              "model": "llama-3.3-70b-versatile"}

    def fake_stream(prompt, system_prompt=None, model=None, temperature=0.7, max_tokens=2048,
                    provider=None, used=None):
        calls.append({"prompt": prompt, "system_prompt": system_prompt, "provider": provider})
        if used is not None:
            used["provider"], used["model"] = script["provider"], script["model"]
        yield from script["pieces"]

    monkeypatch.setattr(llm_client, "stream_response", fake_stream)
    return {"calls": calls, "script": script}
