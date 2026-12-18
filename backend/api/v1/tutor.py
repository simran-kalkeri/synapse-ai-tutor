"""
Tutor router — SSE-streamed adaptive tutoring responses.
POST /api/v1/tutor/explain  →  text/event-stream
"""
from __future__ import annotations

import asyncio
from typing import AsyncGenerator, Optional

from fastapi import APIRouter, Depends, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from api.v1.streaming import iterate_in_thread, load_learner_context, retrieve_passages, sse
from dependencies import get_username, get_rag_pipeline
from schemas import TutorRequest

router = APIRouter(prefix="/tutor", tags=["Tutor"])

# Available topics (from assessment engine)
TOPICS = [
    "Neural Networks", "CNNs", "RNNs", "Transformers", "LLMs",
    "Prompt Engineering", "Generative AI Fundamentals", "GANs",
    "Diffusion Models", "Fine-Tuning and RAG",
]


# Explanation-mode prompt prefixes
EXPLAIN_MODE_PROMPTS: dict[str, str] = {
    "eli5": (
        "Explain as if to a 5-year-old. Use very simple words, fun real-world analogies, "
        "short sentences, and no jargon whatsoever. Make it engaging and memorable."
    ),
    "high_school": (
        "Explain to a bright high school student. Use clear language with relatable examples, "
        "introduce key terms carefully, and avoid assuming prior university knowledge."
    ),
    "college": (
        "Explain at university/college level. Be technically precise, use correct terminology, "
        "and assume familiarity with foundational concepts."
    ),
    "researcher": (
        "Explain at a PhD/research level. Be rigorous, cite theoretical foundations, "
        "discuss edge cases and current limitations, and use field-standard notation."
    ),
    "exam": (
        "Give a concise exam-ready explanation. Lead with a clear one-sentence definition, "
        "then list key formulas or steps, and finish with a common exam pitfall to avoid."
    ),
    "interview": (
        "Structure this as a polished interview answer. Open with a high-level overview, "
        "go one level deep with a concrete example, then close with a broader implication. "
        "Be confident, structured, and demonstrate depth."
    ),
}


async def _stream_tutor_response(
    topic: str,
    question: str,
    level: str,
    username: str,
    rag_pipeline,
    model: str | None,
    explain_mode: str = "college",
    provider: str | None = None,
) -> AsyncGenerator[str, None]:
    """Yield SSE events, sending each piece of the answer as the model writes it."""
    loop = asyncio.get_running_loop()

    def _prepare():
        return (load_learner_context(username, topic),
                retrieve_passages(rag_pipeline, question, topic, k=5))

    learner, chunks = await loop.run_in_executor(None, _prepare)
    level = learner["level"] or level
    mode_instruction = EXPLAIN_MODE_PROMPTS.get(explain_mode, EXPLAIN_MODE_PROMPTS["college"])
    used: dict = {}

    from backend.llm_client import stream_tutoring_response, tutoring_sources  # type: ignore

    def _answer():
        return stream_tutoring_response(
            topic=topic,
            level=level,
            knowledge_gaps=learner["gaps"],
            retrieved_chunks=chunks,
            student_question=question,
            mastery=learner["mastery"],
            model=model,
            provider=provider,
            extra_system_instruction=mode_instruction,
            weak_topics=learner["weak_topics"],
            strong_topics=learner["strong_topics"],
            recent_mistakes=learner["recent_mistakes"],
            recent_context=learner["recent_context"],
            used=used,
        )

    full: list[str] = []
    try:
        async for piece in iterate_in_thread(_answer):
            full.append(piece)
            yield sse({"type": "chunk", "content": piece})
    except Exception as exc:
        note = f"\n\n*The answer stopped early: {exc}*"
        full.append(note)
        yield sse({"type": "chunk", "content": note})

    sources = tutoring_sources(chunks)
    if sources:
        yield sse({"type": "sources", "sources": [
            {"source": s["source"], "page": s["page"], "text": s["text"][:200]} for s in sources
        ]})

    yield sse({"type": "metadata", "metadata": {
        "llm_available": not used.get("fallback_used", False),
        "fallback_used": used.get("fallback_used", False),
        "topic": topic,
        "level": level,
        "requested_provider": provider,
        "provider": used.get("provider"),
        "model": used.get("model"),
    }})
    yield sse({"type": "done"})

    def _remember():
        try:
            from backend.student_memory import add_message  # type: ignore
            add_message(username, topic, "user", question)
            add_message(username, topic, "assistant", "".join(full)[:8000])
        except Exception:
            pass

    await loop.run_in_executor(None, _remember)


@router.post("/explain", summary="Stream adaptive tutoring response (SSE)")
async def explain(
    body: TutorRequest,
    request: Request,
    username: str = Depends(get_username),
    rag_pipeline=Depends(get_rag_pipeline),
):
    """
    Generate an adaptive tutoring response for a question.

    Supports explain_mode: eli5 | high_school | college | researcher | exam | interview
    Returns a Server-Sent Events stream with chunk/sources/metadata/done events.
    """
    explain_mode = getattr(body, "explain_mode", "college") or "college"
    return StreamingResponse(
        _stream_tutor_response(
            topic=body.topic,
            question=body.question,
            level=body.level,
            username=username,
            rag_pipeline=rag_pipeline,
            model=body.model,
            explain_mode=explain_mode,
            provider=getattr(body, "provider", None),
        ),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
            "Connection": "keep-alive",
        },
    )


@router.get("/topics", summary="List available topics")
async def get_topics():
    """Return the list of all available learning topics."""
    return {"topics": TOPICS}


@router.post("/topics/select", summary="Set current learning topic")
async def select_topic(
    body: dict,
    username: str = Depends(get_username),
):
    topic = body.get("topic", "")
    if topic not in TOPICS:
        from fastapi import HTTPException
        raise HTTPException(status_code=400, detail=f"Unknown topic: {topic}")
    return {"message": f"Topic set to '{topic}'", "topic": topic}


@router.get("/providers", summary="Model providers this server can use")
async def get_providers():
    """List the model providers and whether each is configured, for the tutor's model picker."""
    from backend.llm_client import _provider_order, available_providers  # type: ignore
    return {"providers": available_providers(), "default": _provider_order(None)[0]}


# ── Whiteboard: ask about what's on the board ───────────────────────────────────

class BoardRequest(BaseModel):
    topic: str = "General"
    question: str = Field("", max_length=2000)
    notes: list[str] = Field(default_factory=list, max_length=60)
    shapes: dict[str, int] = Field(default_factory=dict)
    provider: Optional[str] = None


BOARD_DEFAULT_QUESTION = "Explain what's on my board and point out anything wrong or missing."


def build_board_prompt(topic: str, level: str, notes: list[str], shapes: dict[str, int]) -> str:
    """System prompt for questions about the whiteboard. The model only sees the text notes."""
    lines = [f"{i}. {n.strip()[:500]}" for i, n in enumerate(notes, 1) if n.strip()]
    board_text = "\n".join(lines) if lines else "(no text on the board yet)"
    strokes, boxes, circles = (int(shapes.get(k, 0) or 0) for k in ("path", "rect", "circle"))
    return f"""You are Synapse, an AI tutor. A student studying {topic} at {level} level is working on a whiteboard and wants your help.

You can read only the text they wrote on the board. You cannot see their drawings: the board also has {strokes} freehand strokes, {boxes} boxes and {circles} circles.

Text on the board, top to bottom:
{board_text}

Answer their question about the board. Check the notes for mistakes and say plainly what is wrong and why. If something important is missing, say what. If the question is about a drawing, say that you can only read text and ask them to label it. Keep the answer short and use Markdown."""


@router.post("/board", summary="Ask about the whiteboard (SSE)")
async def ask_about_board(body: BoardRequest, username: str = Depends(get_username)):
    """Stream an answer about the text on the learner's whiteboard."""
    loop = asyncio.get_running_loop()

    async def _stream():
        learner = await loop.run_in_executor(None, load_learner_context, username, body.topic)
        level = learner["level"] or "Intermediate"
        system_prompt = build_board_prompt(body.topic, level, body.notes, body.shapes)
        question = body.question.strip() or BOARD_DEFAULT_QUESTION
        used: dict = {}

        from backend.llm_client import LLMUnavailable, stream_response  # type: ignore

        def _answer():
            return stream_response(question, system_prompt, provider=body.provider,
                                   temperature=0.5, max_tokens=1200, used=used)

        try:
            async for piece in iterate_in_thread(_answer):
                yield sse({"type": "chunk", "content": piece})
        except LLMUnavailable:
            yield sse({"type": "chunk", "content":
                       "No AI model is reachable right now. Check that GROQ_API_KEY is set in backend/.env."})
        except Exception as exc:
            yield sse({"type": "chunk", "content": f"\n\n*The answer stopped early: {exc}*"})

        yield sse({"type": "metadata", "metadata": {
            "requested_provider": body.provider,
            "provider": used.get("provider"),
            "model": used.get("model"),
        }})
        yield sse({"type": "done"})

    return StreamingResponse(_stream(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})
