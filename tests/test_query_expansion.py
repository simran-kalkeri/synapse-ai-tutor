"""expand_query widens a question with the concepts nearest to it, the same way every time."""
import importlib.util
import json
import os
import subprocess
import sys
from pathlib import Path

import networkx as nx
import pytest

PACKAGE = Path(__file__).resolve().parents[1] / "synapse_ai_tutor"
QUESTION = "How does backpropagation work?"


@pytest.fixture
def graph_file(tmp_path):
    """The map scripts/generate_knowledge_graph.py writes; the repo doesn't keep a copy."""
    spec = importlib.util.spec_from_file_location("gen_graph", PACKAGE / "scripts/generate_knowledge_graph.py")
    script = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(script)
    nodes, edges = script._collect_nodes_and_edges()
    path = tmp_path / "knowledge_graph.json"
    path.write_text(json.dumps({"nodes": nodes, "edges": edges}), encoding="utf-8")
    return path


def test_the_nearest_concepts_are_kept(graph_file, monkeypatch):
    from backend import knowledge_graph
    from backend.knowledge_graph import build_knowledge_graph, expand_query

    monkeypatch.setattr(knowledge_graph, "_GRAPH_JSON", str(graph_file))
    G = build_knowledge_graph()
    monkeypatch.setattr(knowledge_graph, "_get_graph", lambda: G)
    out = expand_query(QUESTION, "Neural Networks")
    kept = out["neighbour_concepts"]
    assert out["matched_concepts"] == ["Backpropagation"]
    assert 0 < len(kept) <= 8 and "Neural Networks" not in kept

    hops = dict(nx.single_source_shortest_path_length(G, "Backpropagation", cutoff=2))
    hops.update({p: 1 for p in G.predecessors("Backpropagation")})
    candidates = {c: d for c, d in hops.items() if c not in ("Backpropagation", "Neural Networks")}
    assert set(kept) <= set(candidates)
    furthest = max(candidates[c] for c in kept)
    assert all(d >= furthest for c, d in candidates.items() if c not in kept)


def test_the_same_question_searches_the_same_concepts_after_a_restart(graph_file):
    code = ("from backend import knowledge_graph as kg;"
            f"kg._GRAPH_JSON = {str(graph_file)!r};"
            f"print(kg.expand_query({QUESTION!r}, 'Transformers')['neighbour_concepts'])")
    runs = {
        subprocess.run([sys.executable, "-c", code], cwd=PACKAGE, text=True, capture_output=True, check=True,
                       env={**os.environ, "PYTHONHASHSEED": str(seed), "PYTHONPATH": str(PACKAGE)},
                       ).stdout.strip().splitlines()[-1]
        for seed in (1, 2, 3)
    }
    assert len(runs) == 1
