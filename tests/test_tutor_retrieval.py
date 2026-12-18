"""The tutor route hands GraphRAG passages to the model as a list."""
import asyncio
import json
import sys
import types


class FakeRag:
    is_ready = True

    def graph_rag_search(self, question, topic, k=6):
        # Same shape as backend.rag.RAGPipeline.graph_rag_search
        return {
            "chunks": [{"source": "deep-learning.pdf", "page": 42,
                        "text": "Self-attention lets every token attend to every other token."}],
            "expanded_query": question,
            "matched_concepts": [],
            "neighbour_concepts": [],
            "retrieval_method": "GraphRAG",
            "graph_stats": {},
        }

    def search(self, query, k=5):
        return []


def test_graph_passages_reach_the_model_and_come_back_as_sources(tmp_path, monkeypatch):
    from backend import progress_tracker
    monkeypatch.setattr(progress_tracker, "PROGRESS_FILE", str(tmp_path / "progress.json"))

    memory = types.ModuleType("backend.student_memory")
    memory.generate_student_summary = lambda username: {}
    memory.get_recent_messages = lambda username, topic: []
    memory.add_message = lambda *args, **kwargs: None
    monkeypatch.setitem(sys.modules, "backend.student_memory", memory)

    seen = {}

    def fake_generate(**kwargs):
        seen.update(kwargs)
        chunks = kwargs["retrieved_chunks"]
        # backend.llm_client reads the passages exactly like this
        sources = [{"source": c["source"], "page": c["page"], "text": c["text"]} for c in chunks[:5]]
        return {"full_response": "Self-attention weighs every token against every other.",
                "sources": sources}

    llm = types.ModuleType("backend.llm_client")
    llm.generate_tutoring_response = fake_generate
    monkeypatch.setitem(sys.modules, "backend.llm_client", llm)

    from api.v1 import tutor

    async def collect():
        return [event async for event in tutor._stream_tutor_response(
            topic="Transformers", question="What is self-attention?", level="Intermediate",
            username="learner", rag_pipeline=FakeRag(), model=None)]

    events = [json.loads(e[len("data: "):]) for e in asyncio.run(collect())]

    assert isinstance(seen["retrieved_chunks"], list)
    assert seen["retrieved_chunks"][0]["page"] == 42

    text = "".join(e["content"] for e in events if e["type"] == "chunk")
    assert "Error generating response" not in text
    sources = [e for e in events if e["type"] == "sources"]
    assert sources and sources[0]["sources"][0]["source"] == "deep-learning.pdf"
    assert events[-1]["type"] == "done"
