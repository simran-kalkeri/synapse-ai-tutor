"""Synapse AI Tutor — LLM sub-layer.

The model router lives here (ai.llm.router). The client itself is
backend.llm_client; generate_response and get_llm_status are re-exported from it
lazily, because backend.llm_client imports the router from this package.
"""

__all__ = ["generate_response", "get_llm_status"]


def __getattr__(name):
    if name in __all__:
        from backend import llm_client  # type: ignore

        return getattr(llm_client, name)
    raise AttributeError(f"module 'ai.llm' has no attribute {name!r}")
