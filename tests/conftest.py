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
