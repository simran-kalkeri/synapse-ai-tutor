"""There is one LLM client and one retrieval pipeline, and every route uses them."""
import importlib.util
import pathlib
import subprocess
import sys
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

ROOT = pathlib.Path(__file__).resolve().parents[1]


# ── One LLM client ────────────────────────────────────────────────────────────

@pytest.mark.parametrize("first", ["ai.llm", "backend.llm_client"])
def test_the_router_loads_whichever_module_is_imported_first(first):
    # ai.llm re-exports the client lazily; an eager re-export would be a circular
    # import that quietly switches the router off.
    code = (
        "import sys; sys.path[:0] = [r'%s', r'%s']\n"
        "import %s\n"
        "from backend import llm_client\n"
        "import ai.llm\n"
        "assert llm_client._ROUTER_AVAILABLE\n"
        "assert ai.llm.generate_response is llm_client.generate_response\n"
        "assert ai.llm.get_llm_status is llm_client.get_llm_status\n"
    ) % (ROOT / "synapse_ai_tutor", ROOT / "backend", first)
    result = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, cwd=ROOT)
    assert result.returncode == 0, result.stderr


@pytest.mark.parametrize("module", [
    "ai.llm.client", "ai.llm.prompts",
    "ai.rag.hybrid_retriever", "ai.rag.reranker", "ai.rag.compressor", "ai.rag.chunking",
])
def test_the_duplicate_modules_are_gone(module):
    assert importlib.util.find_spec(module) is None


def test_the_rag_package_points_at_the_one_pipeline():
    # Importing backend.rag needs PyMuPDF, FAISS and sentence-transformers, so check the source
    import ast

    tree = ast.parse((ROOT / "synapse_ai_tutor/ai/rag/pipeline.py").read_text(encoding="utf-8"))
    imports = {(n.module, a.name) for n in ast.walk(tree) if isinstance(n, ast.ImportFrom) for a in n.names}
    assert ("backend.rag", "RAGPipeline") in imports
    classes = [n.name for n in ast.walk(tree) if isinstance(n, ast.ClassDef)]
    assert classes == ["RAGPipeline"]  # only the stub used when backend.rag can't load


def test_nvidia_calls_the_configured_endpoint(monkeypatch):
    from backend import llm_client

    sent = {}

    def fake_post(url, headers, json, timeout):
        sent.update(url=url, auth=headers["Authorization"], model=json["model"], messages=json["messages"])
        return SimpleNamespace(status_code=200, text="",
                               json=lambda: {"choices": [{"message": {"content": " Nemotron says hi. "}}]})

    monkeypatch.setattr(llm_client, "_nvidia_config", lambda: ("test-key", "nvidia/test-model", "https://nim.test/v1"))
    monkeypatch.setattr(llm_client.requests, "post", fake_post)
    assert llm_client._call_nvidia("Hi", "Be brief.", 0.5, 100) == "Nemotron says hi."
    assert sent["url"] == "https://nim.test/v1/chat/completions" and sent["auth"] == "Bearer test-key"
    assert sent["model"] == "nvidia/test-model"
    assert sent["messages"] == [{"role": "system", "content": "Be brief."}, {"role": "user", "content": "Hi"}]


def test_nvidia_without_a_key_raises(monkeypatch):
    from backend import llm_client

    monkeypatch.setattr(llm_client, "_nvidia_config", lambda: ("", "m", "u"))
    with pytest.raises(ConnectionError, match="NVIDIA_API_KEY"):
        llm_client._call_nvidia("Hi", "", 0.5, 100)


def test_status_reports_what_is_configured(monkeypatch):
    from backend import llm_client

    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    monkeypatch.setattr(llm_client, "_nvidia_config", lambda: ("", "m", "u"))
    monkeypatch.setattr(llm_client, "OLLAMA_ENABLED", False)
    status = llm_client.get_llm_status()
    assert status["groq_configured"] is False and status["nvidia_configured"] is False
    assert status["groq_reachable"] is False and status["ollama_enabled"] is False


# ── One retrieval pipeline: the chat route ─────────────────────────────────────

def _chat_client(fake_rag):
    from api.v1 import routers
    from dependencies import get_rag_pipeline, get_username

    app = FastAPI()
    app.include_router(routers.chat_router)
    app.dependency_overrides[get_username] = lambda: "learner"
    app.dependency_overrides[get_rag_pipeline] = lambda: fake_rag
    return TestClient(app)


def test_chat_streams_from_graph_passages_with_citations(isolated_data, fake_rag, fake_model, sse_events):
    events = sse_events(_chat_client(fake_rag).post(
        "/chat/message", json={"message": "What is self-attention?", "topic": "Transformers"}))

    assert "attend to every other token" in fake_model["calls"][0]["system_prompt"]  # the GraphRAG passage
    chunks = [e["content"] for e in events if e["type"] == "chunk"]
    assert chunks == fake_model["script"]["pieces"]
    sources = next(e for e in events if e["type"] == "sources")["sources"]
    assert sources == [{"source": "deep-learning.pdf", "page": 42, "section": "", "citation_key": "[1]"}]
    assert events[-1]["type"] == "done"


def test_chat_remembers_the_exchange(isolated_data, fake_rag, fake_model):
    from backend.student_memory import get_recent_messages

    _chat_client(fake_rag).post("/chat/message", json={"message": "Why scale by sqrt(d)?", "topic": "Transformers"})
    assert [m["role"] for m in get_recent_messages("learner", "Transformers")] == ["user", "assistant"]


def test_citations_accept_passage_dicts_and_objects():
    from ai.rag.citation_generator import format_source_block, generate_citations

    as_dict = {"source": "a.pdf", "page": 3, "text": "x"}
    as_object = SimpleNamespace(source="b.pdf", page=5, text="y")
    text, citations = generate_citations("Answer.", [as_dict, as_object, dict(as_dict)])
    assert [(c.source, c.page, c.citation_key) for c in citations] == [("a.pdf", 3, "[1]"), ("b.pdf", 5, "[2]")]
    assert "*a.pdf*, p.3" in text
    assert "**b.pdf** (p.5)" in format_source_block([as_dict, as_object])
