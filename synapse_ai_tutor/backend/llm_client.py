"""
LLM client for Synapse AI Tutor: the one place that talks to model providers.

Providers: Groq (default), NVIDIA NIM and a local Ollama server. A router
(ai/llm/router.py) picks the model for each kind of question; see _route.
Blocking calls go through generate_response, streaming through stream_response.
"""

import os
import requests

# ── Configuration ────────────────────────────────────────────────────────────
# Groq (primary)
def _get_groq_key() -> str:
    """Get Groq API key from environment variable."""
    return os.getenv("GROQ_API_KEY", "")


GROQ_MODEL = os.getenv("GROQ_MODEL", "llama-3.3-70b-versatile")

# LLM Router — auto-selects model based on query type
try:
    from ai.llm.router import select_model as _select_model  # type: ignore
    _ROUTER_AVAILABLE = True
except ImportError:
    _ROUTER_AVAILABLE = False
    _select_model = None  # type: ignore

# Ollama (fallback)
OLLAMA_ENABLED = os.getenv("OLLAMA_ENABLED", "false").lower() in ("true", "1", "yes")
DEFAULT_MODEL = os.getenv("OLLAMA_MODEL", "llama3")

# Timeouts
CONNECT_TIMEOUT = 5
GENERATE_TIMEOUT = 120


def get_ollama_base_url() -> str:
    """Get the Ollama base URL from environment variable."""
    return os.getenv("OLLAMA_BASE_URL", "http://localhost:11434")


def check_connection() -> bool:
    """Check if any LLM provider is reachable. Ollama first, then Groq."""
    # Try Ollama (primary)
    if OLLAMA_ENABLED:
        try:
            base_url = get_ollama_base_url()
            response = requests.get(f"{base_url}/api/tags", timeout=CONNECT_TIMEOUT)
            if response.status_code == 200:
                return True
        except Exception:
            pass

    # Try Groq (fallback)
    groq_key = _get_groq_key()
    if groq_key:
        try:
            from groq import Groq
            client = Groq(api_key=groq_key)
            client.models.list()
            return True
        except Exception:
            pass

    return False


def get_available_models() -> list:
    """Get list of available models."""
    models = []
    # Ollama models (primary)
    if OLLAMA_ENABLED:
        try:
            base_url = get_ollama_base_url()
            response = requests.get(f"{base_url}/api/tags", timeout=CONNECT_TIMEOUT)
            if response.status_code == 200:
                data = response.json()
                models.extend([m["name"] for m in data.get("models", [])])
        except Exception:
            pass

    # Groq models (fallback)
    groq_key = _get_groq_key()
    if groq_key:
        models.append(GROQ_MODEL)

    return models


def _call_groq(prompt: str, system_prompt: str, temperature: float, max_tokens: int, model: str = None) -> str:
    """Call Groq API. Returns text or raises Exception."""
    from groq import Groq

    groq_key = _get_groq_key()
    if not groq_key:
        raise ConnectionError("Groq API key not configured")

    client = Groq(api_key=groq_key)
    messages = []
    if system_prompt:
        messages.append({"role": "system", "content": system_prompt})
    messages.append({"role": "user", "content": prompt})

    response = client.chat.completions.create(
        model=model or GROQ_MODEL,
        messages=messages,
        temperature=temperature,
        max_tokens=max_tokens,
    )
    return response.choices[0].message.content.strip()


def _call_ollama(prompt: str, system_prompt: str, temperature: float, max_tokens: int, model: str = None) -> str:
    """Call Ollama API. Returns text or raises Exception."""
    messages = []
    if system_prompt:
        messages.append({"role": "system", "content": system_prompt})
    messages.append({"role": "user", "content": prompt})

    payload = {
        "model": model or DEFAULT_MODEL,
        "messages": messages,
        "stream": False,
        "options": {
            "temperature": temperature,
            "num_predict": max_tokens
        }
    }

    base_url = get_ollama_base_url()
    response = requests.post(
        f"{base_url}/api/chat",
        json=payload,
        timeout=GENERATE_TIMEOUT
    )

    if response.status_code == 200:
        data = response.json()
        return data.get("message", {}).get("content", "No response generated.")
    else:
        raise ConnectionError(f"Ollama returned status {response.status_code}")


def _call_nvidia(prompt: str, system_prompt: str, temperature: float, max_tokens: int) -> str:
    """Call NVIDIA NIM's OpenAI-compatible chat endpoint. Returns text or raises."""
    key, model, base = _nvidia_config()
    if not key:
        raise ConnectionError("NVIDIA_API_KEY is not set")
    resp = requests.post(
        f"{base}/chat/completions",
        headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"},
        json={"model": model, "messages": _messages(prompt, system_prompt),
              "temperature": temperature, "max_tokens": max_tokens},
        timeout=GENERATE_TIMEOUT,
    )
    if resp.status_code != 200:
        raise ConnectionError(f"NVIDIA NIM returned {resp.status_code}: {resp.text[:200]}")
    return (resp.json()["choices"][0]["message"]["content"] or "").strip()


def get_llm_status() -> dict:
    """Which providers are configured and reachable, for health checks."""
    key, nvidia_model, nvidia_base = _nvidia_config()
    status = {
        "groq_configured": bool(_get_groq_key()),
        "groq_model": GROQ_MODEL,
        "nvidia_configured": bool(key),
        "nvidia_model": nvidia_model if key else None,
        "ollama_enabled": OLLAMA_ENABLED,
        "ollama_model": DEFAULT_MODEL if OLLAMA_ENABLED else None,
        "ollama_reachable": False,
        "groq_reachable": False,
        "nvidia_reachable": False,
    }
    if OLLAMA_ENABLED:
        try:
            r = requests.get(f"{get_ollama_base_url()}/api/tags", timeout=CONNECT_TIMEOUT)
            status["ollama_reachable"] = r.status_code == 200
        except Exception:
            pass
    if status["groq_configured"]:
        try:
            from groq import Groq
            Groq(api_key=_get_groq_key()).models.list()
            status["groq_reachable"] = True
        except Exception:
            pass
    if key:
        try:
            r = requests.get(f"{nvidia_base}/models", headers={"Authorization": f"Bearer {key}"},
                             timeout=CONNECT_TIMEOUT)
            status["nvidia_reachable"] = r.status_code == 200
        except Exception:
            pass
    return status


def _route(prompt: str, model: str = None, provider: str = None) -> list:
    """The (provider, model) pairs to try for this prompt, in order.

    The router picks a model for the kind of question: simple factual questions
    go to Llama 3.1 8B, code, maths and conceptual ones to Llama 3.3 70B, and
    research-style ones to NVIDIA NIM when it is configured. A provider the
    learner chose comes first and keeps the router's tier within it. If the
    routed Groq model fails, the default Groq model is tried next.
    """
    routed_provider, groq_model = None, None
    if not model and _ROUTER_AVAILABLE and _select_model is not None:
        try:
            pinned = provider if provider in ("groq", "nvidia") else None
            r_model, r_provider = _select_model(prompt, override_provider=pinned)
            routed_provider = r_provider
            if r_provider == "groq":
                groq_model = r_model
        except Exception:
            pass  # routing is an optimisation; fall back to the defaults

    first = provider
    if not first and routed_provider == "nvidia" and _nvidia_config()[0]:
        first = "nvidia"

    attempts = []
    for name in _provider_order(first):
        if name == "groq":
            chosen = model or groq_model or GROQ_MODEL
            attempts.append(("groq", chosen))
            if chosen != GROQ_MODEL and not model:
                attempts.append(("groq", GROQ_MODEL))
        elif name == "nvidia":
            attempts.append(("nvidia", _nvidia_config()[1]))
        else:
            attempts.append(("ollama", model or DEFAULT_MODEL))
    return attempts


def generate_response(
    prompt: str,
    system_prompt: str = None,
    model: str = None,
    temperature: float = 0.7,
    max_tokens: int = 2048,
    provider: str = None,
) -> str:
    """
    Generate a response from the LLM, trying the routed providers in order
    (see _route). Returns the text, or "__LLM_OFFLINE__" if none answers.
    """
    for name, name_model in _route(prompt, model, provider):
        try:
            if name == "nvidia":
                text = _call_nvidia(prompt, system_prompt or "", temperature, max_tokens)
            elif name == "ollama":
                text = _call_ollama(prompt, system_prompt or "", temperature, max_tokens, name_model)
            else:
                text = _call_groq(prompt, system_prompt or "", temperature, max_tokens, name_model)
        except Exception:
            continue
        if text:
            return text
    return "__LLM_OFFLINE__"


# ── Streaming ────────────────────────────────────────────────────────────────

class LLMUnavailable(Exception):
    """No provider produced any text."""


class LLMStreamError(Exception):
    """A provider failed after it had already sent part of its answer."""


PROVIDER_LABELS = {
    "groq": "Groq · Llama 3",
    "nvidia": "NVIDIA NIM · Nemotron",
    "ollama": "Ollama (local)",
}


def _nvidia_config() -> tuple:
    """(api_key, model, base_url) for NVIDIA NIM, from the environment or settings."""
    key = os.getenv("NVIDIA_API_KEY", "")
    model = os.getenv("NVIDIA_MODEL", "")
    base = os.getenv("NVIDIA_BASE_URL", "")
    if not key or not model or not base:
        try:
            from config.settings import get_settings  # type: ignore
            s = get_settings()
            key = key or (s.NVIDIA_API_KEY or "")
            model = model or s.NVIDIA_MODEL
            base = base or s.NVIDIA_BASE_URL
        except Exception:
            pass
    return (key, model or "nvidia/nemotron-3-ultra-550b-a55b",
            base or "https://integrate.api.nvidia.com/v1")


def available_providers() -> list:
    """Which providers this server can use, for the tutor's model picker."""
    return [
        {"id": "groq", "label": PROVIDER_LABELS["groq"], "available": bool(_get_groq_key())},
        {"id": "nvidia", "label": PROVIDER_LABELS["nvidia"], "available": bool(_nvidia_config()[0])},
        {"id": "ollama", "label": PROVIDER_LABELS["ollama"], "available": OLLAMA_ENABLED},
    ]


def _messages(prompt: str, system_prompt: str) -> list:
    messages = []
    if system_prompt:
        messages.append({"role": "system", "content": system_prompt})
    messages.append({"role": "user", "content": prompt})
    return messages


def _stream_groq(prompt, system_prompt, temperature, max_tokens, model):
    from groq import Groq
    key = _get_groq_key()
    if not key:
        raise ConnectionError("GROQ_API_KEY is not set")
    stream = Groq(api_key=key).chat.completions.create(
        model=model, messages=_messages(prompt, system_prompt),
        temperature=temperature, max_tokens=max_tokens, stream=True,
    )
    for chunk in stream:
        delta = chunk.choices[0].delta if chunk.choices else None
        if delta and delta.content:
            yield delta.content


def _stream_ollama(prompt, system_prompt, temperature, max_tokens, model):
    import json as _json
    payload = {
        "model": model, "messages": _messages(prompt, system_prompt), "stream": True,
        "options": {"temperature": temperature, "num_predict": max_tokens},
    }
    resp = requests.post(f"{get_ollama_base_url()}/api/chat", json=payload,
                         stream=True, timeout=GENERATE_TIMEOUT)
    resp.raise_for_status()
    for line in resp.iter_lines(decode_unicode=True):
        if not line:
            continue
        try:
            content = _json.loads(line).get("message", {}).get("content", "")
        except _json.JSONDecodeError:
            continue
        if content:
            yield content


def _stream_nvidia(prompt, system_prompt, temperature, max_tokens, model):
    import json as _json
    key, _default_model, base = _nvidia_config()
    if not key:
        raise ConnectionError("NVIDIA_API_KEY is not set")
    resp = requests.post(
        f"{base}/chat/completions",
        headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"},
        json={"model": model, "messages": _messages(prompt, system_prompt),
              "temperature": temperature, "max_tokens": max_tokens, "stream": True},
        stream=True, timeout=GENERATE_TIMEOUT,
    )
    if resp.status_code != 200:
        raise ConnectionError(f"NVIDIA NIM returned {resp.status_code}")
    for line in resp.iter_lines(decode_unicode=True):
        if not line or not line.startswith("data:"):
            continue
        data = line[5:].strip()
        if data == "[DONE]":
            break
        try:
            choices = _json.loads(data).get("choices") or [{}]
        except _json.JSONDecodeError:
            continue
        content = (choices[0].get("delta") or {}).get("content")
        if content:
            yield content


def _provider_order(provider: str = None) -> list:
    """The chosen provider first, then the default order: Ollama (if enabled), then Groq."""
    default = (["ollama"] if OLLAMA_ENABLED else []) + ["groq"]
    if provider in ("groq", "nvidia", "ollama"):
        return [provider] + [p for p in default if p != provider]
    return default


def stream_response(
    prompt: str,
    system_prompt: str = None,
    model: str = None,
    temperature: float = 0.7,
    max_tokens: int = 2048,
    provider: str = None,
    used: dict = None,
):
    """Yield the answer in pieces as the model writes it.

    Tries the routed providers and models in order (see _route) and moves on to
    the next only if one fails before sending any text. `used`, if given, is filled with the provider and
    model that actually answered. Raises LLMUnavailable when no provider
    answers, and LLMStreamError when one stops part-way through.
    """
    used = used if used is not None else {}
    used["requested_provider"] = provider
    streams = {"groq": _stream_groq, "nvidia": _stream_nvidia, "ollama": _stream_ollama}
    errors = []
    for name, name_model in _route(prompt, model, provider):
        produced = False
        try:
            for piece in streams[name](prompt, system_prompt or "", temperature, max_tokens, name_model):
                if not piece:
                    continue
                if not produced:
                    produced = True
                    used["provider"], used["model"] = name, name_model
                yield piece
            if produced:
                return
            errors.append(f"{name} ({name_model}): empty response")
        except Exception as exc:
            if produced:
                raise LLMStreamError(f"{name} stopped part-way: {exc}") from exc
            errors.append(f"{name} ({name_model}): {exc}")
    raise LLMUnavailable("; ".join(errors) or "no provider configured")


def generate_response_streaming(
    prompt: str,
    system_prompt: str = None,
    model: str = None,
    temperature: float = 0.7,
    max_tokens: int = 2048,
    provider: str = None,
):
    """Older interface: like stream_response, but yields "__LLM_OFFLINE__" instead of raising."""
    try:
        yield from stream_response(prompt, system_prompt, model, temperature, max_tokens, provider)
    except LLMUnavailable:
        yield "__LLM_OFFLINE__"


def stream_tutoring_response(
    topic: str,
    level: str,
    knowledge_gaps: list,
    retrieved_chunks: list,
    student_question: str,
    mastery: int = 0,
    model: str = None,
    provider: str = None,
    extra_system_instruction: str = None,
    weak_topics: list = None,
    strong_topics: list = None,
    recent_mistakes: list = None,
    recent_context: list = None,
    used: dict = None,
):
    """Streaming version of generate_tutoring_response: yields the answer as it is written.

    If no model is reachable it yields the textbook-only fallback answer instead
    and sets used["fallback_used"].
    """
    used = used if used is not None else {}
    system_prompt, _sources = build_tutoring_prompt(
        topic, level, knowledge_gaps, retrieved_chunks,
        mastery=mastery,
        extra_system_instruction=extra_system_instruction,
        weak_topics=weak_topics,
        strong_topics=strong_topics,
        recent_mistakes=recent_mistakes,
        recent_context=recent_context,
    )
    used.setdefault("fallback_used", False)
    try:
        yield from stream_response(
            student_question, system_prompt, model=model, provider=provider,
            temperature=0.7, max_tokens=3000, used=used,
        )
    except LLMUnavailable:
        used["fallback_used"] = True
        yield _build_fallback_response(
            topic, level, knowledge_gaps or [], retrieved_chunks or [], student_question, "__LLM_OFFLINE__"
        )


def tutoring_sources(retrieved_chunks: list) -> list:
    """The passages the tutor cites, in the shape the API returns them."""
    return [
        {"source": c["source"], "page": c["page"], "text": c["text"][:300]}
        for c in (retrieved_chunks or [])[:5]
    ]


def build_tutoring_prompt(
    topic: str,
    level: str,
    knowledge_gaps: list,
    retrieved_chunks: list,
    mastery: int = 0,
    extra_system_instruction: str = None,
    weak_topics: list = None,
    strong_topics: list = None,
    recent_mistakes: list = None,
    recent_context: list = None,
) -> tuple:
    """Build the adaptive tutoring system prompt.

    Returns (system_prompt, sources). Shared by the blocking and streaming paths
    so both ask the model exactly the same thing.
    """
    knowledge_gaps = knowledge_gaps or []
    retrieved_chunks = retrieved_chunks or []
    mastery = mastery or 0
    # Build context from retrieved chunks (always available)
    context_text = ""
    sources = []
    for i, chunk in enumerate(retrieved_chunks[:5], 1):
        context_text += f"\n--- Source {i}: {chunk['source']} (Page {chunk['page']}) ---\n"
        context_text += chunk['text'] + "\n"
        sources.append({
            "source": chunk['source'],
            "page": chunk['page'],
            "text": chunk['text'][:300]
        })

    # Level-adaptive system prompt
    level_instructions = _get_level_instructions(level)

    gaps_text = ""
    if knowledge_gaps:
        gaps_text = f"\nKnowledge Gaps to Address: {', '.join(knowledge_gaps[:6])}\n"

    mastery_text = f"\nCurrent Mastery: {mastery}%" if mastery > 0 else ""

    # Student Digital Twin personalisation (optional)
    twin_text = ""
    if weak_topics:
        twin_text += f"\nWeak Topics (reinforce these): {', '.join(weak_topics[:5])}"
    if strong_topics:
        twin_text += f"\nStrong Topics (already mastered): {', '.join(strong_topics[:5])}"
    if recent_mistakes:
        twin_text += f"\nRecent Mistakes (address proactively): {', '.join(recent_mistakes[:6])}"

    # Recent conversation context for continuity
    context_block = ""
    if recent_context:
        ctx_lines = []
        for msg in recent_context[-4:]:
            role = "Student" if msg.get("role") == "user" else "Tutor"
            ctx_lines.append(f"{role}: {msg.get('content', '')[:200]}")
        if ctx_lines:
            context_block = "\n=== Recent Conversation ===\n" + "\n".join(ctx_lines) + "\n"

    # Explain-mode tone block (prepended before everything else)
    mode_block = ""
    if extra_system_instruction:
        mode_block = f"=== Response Tone ===\n{extra_system_instruction}\n\n"

    system_prompt = f"""{mode_block}You are Synapse, an expert adaptive AI tutor.

=== Student Profile ===
Topic: {topic}
Level: {level}{mastery_text}{gaps_text}{twin_text}

=== Adaptive Teaching Rules ===
{level_instructions}
{context_block}
=== Reference Material (from textbooks) ===
{context_text if context_text else "No textbook content retrieved for this query."}

=== Response Structure ===
Your response MUST include these four sections with exact headers:

## Explanation
A clear, level-appropriate explanation of the concept.

## Analogy
A relatable real-world analogy that makes the concept intuitive.

## Worked Example
A concrete step-by-step example (include code or math where appropriate for the level).

## Practice Questions
2-3 practice questions the student can answer to test understanding.

Be thorough, encouraging, and fully adapted to {level} level."""

    return system_prompt, sources


def generate_tutoring_response(
    topic: str,
    level: str,
    knowledge_gaps: list,
    retrieved_chunks: list,
    student_question: str,
    mastery: int = 0,
    model: str = None,
    provider: str = None,                    # 'groq' | 'nvidia' | None (auto)
    extra_system_instruction: str = None,    # explain-mode prefix (eli5, researcher, etc.)
    # Student Digital Twin — all optional, safe to omit
    weak_topics: list = None,
    strong_topics: list = None,
    recent_mistakes: list = None,
    recent_context: list = None,
) -> dict:
    """
    Generate a comprehensive adaptive tutoring response.

    Injects topic, level, mastery, knowledge gaps, and optional student
    memory (weak/strong topics, recent mistakes, conversation context)
    into the system prompt for personalised tutoring.

    Returns:
        dict with keys: explanation, analogy, example, practice_questions,
                        full_response, sources, llm_available, fallback_used
    """
    system_prompt, sources = build_tutoring_prompt(
        topic, level, knowledge_gaps, retrieved_chunks,
        mastery=mastery,
        extra_system_instruction=extra_system_instruction,
        weak_topics=weak_topics,
        strong_topics=strong_topics,
        recent_mistakes=recent_mistakes,
        recent_context=recent_context,
    )

    raw = generate_response(
        prompt=student_question,
        system_prompt=system_prompt,
        model=model,
        provider=provider,
        temperature=0.7,
        max_tokens=3000
    )



    # ── Fallback Handling ────────────────────────────────────────────────────
    fallback_used = False
    llm_available = True

    if raw.startswith("__LLM_OFFLINE__") or raw.startswith("__LLM_TIMEOUT__") or raw.startswith("__LLM_ERROR__"):
        llm_available = False
        fallback_used = True
        raw = _build_fallback_response(topic, level, knowledge_gaps, retrieved_chunks, student_question, raw)

    result = _parse_tutoring_response(raw)
    result["raw_response"] = raw
    result["sources"] = sources
    result["llm_available"] = llm_available
    result["fallback_used"] = fallback_used

    return result


def _build_fallback_response(topic, level, knowledge_gaps, chunks, question, error_code):
    """
    Build a RAG-only fallback response when the LLM is unavailable.
    Uses retrieved textbook content to answer the question.
    """
    reason = {
        "__LLM_OFFLINE__": "The AI model server is currently offline.",
        "__LLM_TIMEOUT__": "The AI model server timed out.",
    }.get(error_code.split(":")[0].strip(), "The AI model encountered an error.")

    retrieved_text = ""
    if chunks:
        retrieved_text = "\n\n".join([
            f"From {c['source']} (Page {c['page']}):\n{c['text'][:400]}"
            for c in chunks[:3]
        ])
    else:
        retrieved_text = "No textbook content was retrieved for this query."

    gaps_text = ""
    if knowledge_gaps:
        gaps_text = f"\n\n**Areas to review:** {', '.join(knowledge_gaps[:4])}"

    return f"""## Explanation
**Note:** {reason} Showing textbook content instead.

**Question:** {question}

Here is relevant content retrieved from your textbooks on **{topic}**:

{retrieved_text}
{gaps_text}

## Analogy
*The AI tutor is temporarily offline. Please review the textbook excerpts above.*

## Worked Example
*Please refer to the source books listed in the Sources panel for worked examples.*

## Practice Questions
1. Based on the retrieved content above, can you summarize what you understood about {topic}?
2. What aspect of {topic} would you like to explore further once the AI tutor is back online?
3. Can you identify any connections between this content and what you already know about {topic}?"""


def _get_level_instructions(level: str) -> str:
    """Get teaching style instructions based on student level."""
    if level == "Beginner":
        return """- Use simple, everyday language with no assumed knowledge
- Explain every technical term when first introduced
- Use analogies and metaphors extensively
- Avoid or minimize mathematical notation; favor intuitive explanations
- Break concepts into very small, digestible steps
- Be encouraging and patient
- Use real-world examples that anyone can relate to"""

    elif level == "Intermediate":
        return """- Use technical language but explain advanced concepts
- Provide practical, hands-on examples with code snippets
- Include moderate mathematical notation where it helps understanding
- Connect concepts to real-world applications and industry use cases
- Reference best practices and common patterns
- Balance theory with practical implementation"""

    else:  # Advanced
        return """- Use formal technical terminology freely and precisely
- Include mathematical formulations, proofs, and derivations where relevant
- Discuss cutting-edge research and recent advancements
- Provide deep theoretical insights and analysis
- Discuss trade-offs, edge cases, and design decisions
- Reference academic papers and advanced resources when appropriate
- Engage in nuanced, research-level technical discussion"""


def _parse_tutoring_response(response: str) -> dict:
    """Parse the LLM response into structured sections."""
    result = {
        "explanation": "",
        "analogy": "",
        "example": "",
        "practice_questions": "",
        "full_response": response
    }

    section_markers = {
        "explanation": ["## Explanation", "## 📖 Explanation", "**Explanation**"],
        "analogy": ["## Analogy", "## 🔄 Analogy", "**Analogy**"],
        "example": ["## Worked Example", "## 💡 Worked Example", "**Worked Example**"],
        "practice_questions": ["## Practice Questions", "## ✏️ Practice Questions", "**Practice Questions**"]
    }

    # Find all section positions
    section_positions = {}
    for key, markers in section_markers.items():
        for marker in markers:
            if marker in response:
                pos = response.index(marker)
                section_positions[key] = (pos, len(marker))
                break

    # Extract each section content
    sorted_keys = sorted(section_positions, key=lambda k: section_positions[k][0])
    for i, key in enumerate(sorted_keys):
        start_pos, marker_len = section_positions[key]
        content_start = start_pos + marker_len
        if i + 1 < len(sorted_keys):
            next_key = sorted_keys[i + 1]
            content_end = section_positions[next_key][0]
        else:
            content_end = len(response)
        result[key] = response[content_start:content_end].strip()

    # If no sections parsed, put everything in explanation
    if not result["explanation"] and not result["analogy"]:
        result["explanation"] = response

    return result
