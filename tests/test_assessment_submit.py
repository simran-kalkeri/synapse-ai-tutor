"""Submitting an assessment saves the result where the dashboard reads it."""
import uuid

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

TOPIC = "Transformers"


@pytest.fixture
def env(tmp_path, monkeypatch):
    from backend import progress_tracker
    from api.v1 import assessment
    from dependencies import get_username

    monkeypatch.setattr(progress_tracker, "PROGRESS_FILE", str(tmp_path / "progress.json"))
    monkeypatch.setattr(assessment, "_SESSIONS_FILE", tmp_path / "sessions.json")

    app = FastAPI()
    app.include_router(assessment.router)
    app.dependency_overrides[get_username] = lambda: "learner"
    return TestClient(app), assessment, progress_tracker


def _questions():
    qs = []
    for diff in ("easy", "intermediate", "hard"):
        for i in range(5):
            qs.append({"question": f"{diff} question {i + 1}", "options": ["a", "b", "c", "d"],
                       "correct_index": 0, "difficulty": diff})
    return qs


def _submit(env, right):
    """Submit an attempt; `right` maps difficulty to how many of its 5 were answered right."""
    client, assessment, _ = env
    questions = _questions()
    session_id = str(uuid.uuid4())
    sessions = assessment._load_sessions()
    sessions[session_id] = {"username": "learner", "topic": TOPIC, "questions": questions,
                            "started_at": "2026-01-01T00:00:00+00:00"}
    assessment._save_sessions(sessions)

    answers, seen = [], {"easy": 0, "intermediate": 0, "hard": 0}
    for i, q in enumerate(questions):
        ok = seen[q["difficulty"]] < right[q["difficulty"]]
        seen[q["difficulty"]] += 1
        answers.append({"question_id": i, "selected_option": 0 if ok else 1})

    resp = client.post("/assessment/submit",
                       json={"session_id": session_id, "topic": TOPIC, "answers": answers})
    assert resp.status_code == 200, resp.text
    return resp.json()


def test_result_carries_mastery_gaps_and_mistakes(env):
    from backend.gap_detector import PREREQUISITE_MAP

    result = _submit(env, {"easy": 5, "intermediate": 4, "hard": 2})

    assert result["score"] == 19
    assert result["level"] == "Intermediate"
    assert result["mastery"] == 63
    # 50 <= mastery < 75 flags the topic's first three prerequisites
    assert result["knowledge_gaps"] == PREREQUISITE_MAP[TOPIC]["prerequisites"][:3]
    assert len(result["mistakes"]) == 4


def test_result_is_saved_where_the_dashboard_reads_it(env):
    client, _, progress_tracker = env
    result = _submit(env, {"easy": 5, "intermediate": 4, "hard": 2})

    saved = progress_tracker.load_user_profile("learner")[TOPIC]
    assert saved["mastery"] == result["mastery"] == 63
    assert saved["level"] == "Intermediate"
    assert saved["knowledge_gaps"] == result["knowledge_gaps"]
    assert len(saved["assessment_history"]) == 1
    assert progress_tracker.get_mastery_scores("learner")[TOPIC]["mastery"] == 63

    history = client.get("/assessment/history").json()["history"]
    assert [h["topic"] for h in history] == [TOPIC]


def test_a_better_retake_clears_old_gaps(env):
    _, _, progress_tracker = env
    first = _submit(env, {"easy": 5, "intermediate": 4, "hard": 2})
    assert first["knowledge_gaps"]

    second = _submit(env, {"easy": 5, "intermediate": 5, "hard": 5})
    assert second["mastery"] == 100
    assert second["knowledge_gaps"] == []

    saved = progress_tracker.load_user_profile("learner")[TOPIC]
    assert saved["knowledge_gaps"] == []
    assert len(saved["assessment_history"]) == 2


def test_topics_only_opened_are_not_counted_as_weak(env):
    _, _, progress_tracker = env
    # RNNs is related to Transformers; opening it leaves mastery 0 but no assessment
    progress_tracker.update_session_access("learner", "RNNs")

    result = _submit(env, {"easy": 5, "intermediate": 5, "hard": 5})
    assert result["knowledge_gaps"] == []
