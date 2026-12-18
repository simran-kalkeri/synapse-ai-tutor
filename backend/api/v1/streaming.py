"""Shared pieces for the routes that stream answers: SSE formatting, a bridge from
blocking generators to async ones, the learner's context, and passage retrieval."""
from __future__ import annotations

import asyncio
import json
import threading
from typing import Any, AsyncIterator, Callable, Iterator


def sse(event: dict) -> str:
    """One server-sent event."""
    return f"data: {json.dumps(event)}\n\n"


async def iterate_in_thread(make_iterator: Callable[[], Iterator[Any]]) -> AsyncIterator[Any]:
    """Run a blocking generator in a worker thread and yield its items as they arrive.

    Items are handed to the event loop with call_soon_threadsafe, so each one
    reaches the client as soon as the model produces it. An exception in the
    generator is re-raised here, and if the client goes away the worker stops
    at its next item.
    """
    loop = asyncio.get_running_loop()
    queue: asyncio.Queue = asyncio.Queue()
    stop = threading.Event()

    def _put(kind: str, value: Any = None) -> None:
        try:
            loop.call_soon_threadsafe(queue.put_nowait, (kind, value))
        except RuntimeError:
            pass  # the event loop has already closed

    def _run() -> None:
        iterator = None
        try:
            iterator = make_iterator()
            for item in iterator:
                if stop.is_set():
                    break
                _put("item", item)
        except BaseException as exc:  # noqa: BLE001 - handed to the consumer
            _put("error", exc)
        finally:
            close = getattr(iterator, "close", None)
            if close:
                try:
                    close()
                except Exception:
                    pass
            _put("end")

    loop.run_in_executor(None, _run)
    try:
        while True:
            kind, value = await queue.get()
            if kind == "item":
                yield value
            elif kind == "error":
                raise value
            else:
                return
    finally:
        stop.set()


def load_learner_context(username: str, topic: str) -> dict:
    """What the tutor knows about this learner on this topic. Every part is optional."""
    ctx = {
        "weak_topics": [], "strong_topics": [], "recent_mistakes": [], "recent_context": [],
        "gaps": [], "mastery": 0, "level": None,
    }
    try:
        from backend.student_memory import generate_student_summary, get_recent_messages  # type: ignore
        summary = generate_student_summary(username)
        ctx["weak_topics"] = summary.get("weak_topics", [])
        ctx["strong_topics"] = summary.get("strong_topics", [])
        ctx["recent_mistakes"] = summary.get("recent_mistakes", [])
        ctx["recent_context"] = get_recent_messages(username, topic) or []
    except Exception:
        pass
    try:
        from backend.progress_tracker import load_user_profile  # type: ignore
        topic_data = load_user_profile(username).get(topic, {})
        ctx["gaps"] = topic_data.get("knowledge_gaps", [])
        ctx["mastery"] = topic_data.get("mastery", 0)
        level = topic_data.get("level")
        if level and level != "Not Assessed":
            ctx["level"] = level  # the assessed level wins over what the client sends
    except Exception:
        pass
    return ctx


def retrieve_passages(rag_pipeline, question: str, topic: str, k: int = 5) -> list:
    """GraphRAG passages for the question, falling back to plain search."""
    if not rag_pipeline or not getattr(rag_pipeline, "is_ready", False):
        return []
    try:
        # graph_rag_search returns a dict; the passages are under "chunks"
        chunks = rag_pipeline.graph_rag_search(question, topic, k=k).get("chunks", [])
        if chunks:
            return chunks
    except Exception:
        pass
    try:
        return rag_pipeline.search(question, k=k) or []
    except Exception:
        return []
