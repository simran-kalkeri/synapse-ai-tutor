"""
Agentic Tutor — simplified ReAct loop that plans, retrieves, and generates multi-step responses.
"""
from __future__ import annotations
import asyncio
from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse, StreamingResponse
from api.v1.streaming import iterate_in_thread, load_learner_context, retrieve_passages, sse
from dependencies import get_username, get_rag_pipeline

router = APIRouter(prefix="/agent", tags=["Agentic Tutor"])

TOOLS = {
    "retrieve": "Search the knowledge base for relevant information",
    "generate_quiz": "Generate a quick comprehension check quiz question",
    "generate_analogy": "Create a real-world analogy to explain the concept",
    "generate_summary": "Create a bullet-point summary of the concept",
    "check_prerequisites": "List the prerequisites needed to understand this concept",
}


def _plan_steps(question: str, topic: str) -> list[str]:
    """Decide which steps to take based on the question type."""
    q_lower = question.lower()
    steps = ["retrieve"]  # Always retrieve context first
    if any(kw in q_lower for kw in ["explain", "what is", "how does", "describe"]):
        steps.append("generate_analogy")
    if any(kw in q_lower for kw in ["test", "quiz", "check", "practice", "question"]):
        steps.append("generate_quiz")
    if any(kw in q_lower for kw in ["summarize", "summary", "overview", "key points"]):
        steps.append("generate_summary")
    if any(kw in q_lower for kw in ["before", "prerequisite", "need to know", "start"]):
        steps.append("check_prerequisites")
    return steps


@router.post("/tutor")
async def agentic_tutor(
    body: dict,
    username: str = Depends(get_username),
    rag_pipeline=Depends(get_rag_pipeline)
):
    """Multi-step agentic tutoring with planning, retrieval, and generation."""
    question = body.get("question", "")
    topic = body.get("topic", "General")
    explain_mode = body.get("explain_mode", "college")
    provider = body.get("provider") or None   # "groq" | "nvidia" | "ollama" | None (server default)
    level_hint = body.get("level") or "Intermediate"

    if len(question) > 4000:
        return JSONResponse(
            status_code=400,
            content={"detail": "Question too long (max 4000 characters)."}
        )

    # ── What the tutor knows about this learner (read before saving the new question)
    learner = load_learner_context(username, topic)

    # Save the user's question immediately
    try:
        from backend.student_memory import add_message  # type: ignore
        add_message(username, topic, "user", question)
    except Exception:
        pass

    async def _stream():
        loop = asyncio.get_running_loop()
        steps = _plan_steps(question, topic)

        # Send plan to client
        yield sse({"type": "plan", "steps": steps})

        context_chunks = []
        tool_results = {}

        for step in steps:
            yield sse({"type": "thinking", "step": step})

            if step == "retrieve":
                chunks = await loop.run_in_executor(
                    None, retrieve_passages, rag_pipeline, question, topic, 5
                )
                context_chunks = chunks
                tool_results["retrieve"] = f"Retrieved {len(chunks)} relevant passages."

            elif step == "generate_analogy":
                def _analogy():
                    from backend.llm_client import generate_response  # type: ignore
                    return generate_response(
                        f"Create one clear, memorable real-world analogy for: {question} (topic: {topic})",
                        system_prompt="You create brilliant, memorable analogies. Be creative and concise. Return only the analogy.",
                        max_tokens=200, provider=provider,
                    )
                analogy = await loop.run_in_executor(None, _analogy)
                tool_results["generate_analogy"] = analogy
                yield sse({"type": "analogy", "content": analogy})

            elif step == "generate_quiz":
                def _quiz():
                    from backend.llm_client import generate_response  # type: ignore
                    return generate_response(
                        f"Create 1 multiple-choice question (with 4 options, mark correct with *) to test understanding of: {question} (topic: {topic})",
                        system_prompt="Create concise, educational MCQ questions. Format: Question\nA) ...\nB) ...\n*C) correct answer\nD) ...",
                        max_tokens=300, provider=provider,
                    )
                quiz = await loop.run_in_executor(None, _quiz)
                tool_results["generate_quiz"] = quiz
                yield sse({"type": "quiz", "content": quiz})

            elif step == "generate_summary":
                def _summary():
                    from backend.llm_client import generate_response  # type: ignore
                    ctx = "\n".join(c.get("text", "")[:200] for c in context_chunks[:2])
                    return generate_response(
                        f"Summarize the key points about: {question}",
                        system_prompt=f"Create a concise bullet-point summary. Context:\n{ctx}",
                        max_tokens=400, provider=provider,
                    )
                summary = await loop.run_in_executor(None, _summary)
                tool_results["generate_summary"] = summary
                yield sse({"type": "summary", "content": summary})

            elif step == "check_prerequisites":
                def _prereqs():
                    from backend.llm_client import generate_response  # type: ignore
                    return generate_response(
                        f"List the 3-5 key prerequisite concepts needed before learning: {question} (topic: {topic})",
                        system_prompt="List prerequisites concisely. Format as: 1. Concept — brief reason",
                        max_tokens=200, provider=provider,
                    )
                prereqs = await loop.run_in_executor(None, _prereqs)
                tool_results["check_prerequisites"] = prereqs
                yield sse({"type": "prerequisites", "content": prereqs})

        # Final answer: the full adaptive tutoring prompt, streamed as the model writes it
        from api.v1.tutor import EXPLAIN_MODE_PROMPTS
        from backend.llm_client import stream_tutoring_response, tutoring_sources  # type: ignore

        mode_instruction = EXPLAIN_MODE_PROMPTS.get(explain_mode, EXPLAIN_MODE_PROMPTS["college"])
        analogy = tool_results.get("generate_analogy", "")
        if analogy and not analogy.startswith("__LLM_"):
            mode_instruction += f"\nUse this analogy in the Analogy section: {analogy}"
        level = learner["level"] or level_hint
        used: dict = {}

        def _answer():
            return stream_tutoring_response(
                topic=topic,
                level=level,
                knowledge_gaps=learner["gaps"],
                retrieved_chunks=context_chunks,
                student_question=question,
                mastery=learner["mastery"],
                provider=provider,
                extra_system_instruction=mode_instruction,
                weak_topics=learner["weak_topics"],
                strong_topics=learner["strong_topics"],
                recent_mistakes=learner["recent_mistakes"],
                recent_context=learner["recent_context"],
                used=used,
            )

        full_response: list[str] = []
        try:
            async for piece in iterate_in_thread(_answer):
                full_response.append(piece)
                yield sse({"type": "chunk", "content": piece})
        except Exception as exc:
            note = f"\n\n*The answer stopped early: {exc}*"
            full_response.append(note)
            yield sse({"type": "chunk", "content": note})

        sources = tutoring_sources(context_chunks)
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

        # Save the assistant response to conversation history
        def _remember():
            try:
                from backend.student_memory import add_message  # type: ignore
                add_message(username, topic, "assistant", "".join(full_response)[:8000])
            except Exception:
                pass
        await loop.run_in_executor(None, _remember)

        yield sse({"type": "done", "steps_completed": steps})

    return StreamingResponse(
        _stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"}
    )
