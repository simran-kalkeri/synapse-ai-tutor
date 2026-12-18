"""Build the project site's data from the project's own code.

Writes site/assets/data.js (the prerequisite map and the diagnostic's scoring
rules) and site/frames/ (real Visual Engine frames rendered by the visualizers
in visual_engine/visualizers/). Nothing here calls an LLM or needs an API key.

    pip install matplotlib pillow numpy networkx requests
    python site/build_data.py
"""

import importlib.util
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SITE = ROOT / "site"


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


# --- Prerequisite map and diagnostic scoring -----------------------------------

gaps = load("gap_detector", ROOT / "synapse_ai_tutor/backend/gap_detector.py")
assessment = load("assessment", ROOT / "synapse_ai_tutor/backend/assessment.py")

levels = [assessment.get_level_from_raw(s) for s in range(assessment.MAX_SCORE_PER_TOPIC + 1)]

# --- Visual Engine frames --------------------------------------------------------

sys.path.insert(0, str(ROOT / "visual_engine"))
from visualizers import (  # noqa: E402
    binary_search, linked_list, neural_network, rag_pipeline, recursion, transformer,
)

SCENES = [
    ("transformer", "Attention", transformer, {}),
    ("neural_network", "Forward pass", neural_network, {}),
    ("rag_pipeline", "RAG", rag_pipeline, {}),
    ("recursion", "Recursion", recursion, {"operation": "factorial", "n": 4}),
    ("binary_search", "Binary search", binary_search, {}),
    ("linked_list", "Linked list", linked_list, {"nodes": [1, 2, 3, 4]}),
]

# Emoji and pictographs only; maths symbols such as √ and ᵀ stay.
EMOJI = re.compile("[\U0001F000-\U0001FAFF☀-➿️⭐⬆↔-⇿]")


def clean(caption):
    lines = [EMOJI.sub("", line).strip() for line in caption.splitlines()]
    return "\n".join(line for line in lines if line)


frames_dir = SITE / "frames"
frames_dir.mkdir(parents=True, exist_ok=True)
for old in frames_dir.glob("*.webp"):
    old.unlink()

scenes = []
for key, title, module, payload in SCENES:
    frames = module.generate_frames({"topic": key, **payload})
    out = []
    for i, frame in enumerate(frames):
        image = frame["image"].convert("RGB")
        if image.width > 1400:
            image = image.resize((1400, round(image.height * 1400 / image.width)))
        name = f"{key}-{i:02d}.webp"
        image.save(frames_dir / name, "WEBP", quality=82, method=6)
        out.append({"src": f"frames/{name}", "w": image.width, "h": image.height,
                    "caption": clean(frame.get("caption", ""))})
    scenes.append({"key": key, "title": title, "frames": out})
    print(f"{key}: {len(out)} frames")

# --- Explain modes, read from the tutor route without importing FastAPI ----------

import ast  # noqa: E402

tutor_src = (ROOT / "backend/api/v1/tutor.py").read_text(encoding="utf-8")
modes = next(
    ast.literal_eval(node.value)
    for node in ast.walk(ast.parse(tutor_src))
    if isinstance(node, ast.AnnAssign) and getattr(node.target, "id", "") == "EXPLAIN_MODE_PROMPTS"
)

# --- Size of the knowledge graph, built the way scripts/generate_knowledge_graph.py does

nodes, links = set(), set()  # a DiGraph keeps one edge per ordered pair
for topic, d in gaps.PREREQUISITE_MAP.items():
    nodes.add(topic)
    for pre in d.get("prerequisites", []):
        nodes.add(pre); links.add((pre, topic))
    for key in d.get("key_concepts", []):
        nodes.add(key); links.add((topic, key))
    for rel in d.get("related_topics", []):
        nodes.add(rel); links.add((topic, rel)); links.add((rel, topic))
edges = len(links)

# --- A fixed 3D layout of the knowledge graph for the opening view -----------------

import networkx as nx  # noqa: E402

G = nx.Graph()
G.add_nodes_from(sorted(nodes))
G.add_edges_from(sorted({tuple(sorted(pair)) for pair in links}))
pos = nx.spring_layout(G, dim=3, seed=11, k=0.42, iterations=200)
order = sorted(nodes)
graph3d = {
    "nodes": [{"id": n, "topic": n in gaps.PREREQUISITE_MAP,
               "p": [round(float(c), 4) for c in pos[n]]} for n in order],
    "edges": [[order.index(a), order.index(b)] for a, b in sorted(links)],
}

# --- The model router's own patterns and models -------------------------------------

sys.path.insert(0, str(ROOT / "synapse_ai_tutor"))
router = load("router", ROOT / "synapse_ai_tutor/ai/llm/router.py")
routing = {
    "patterns": {name: router.__dict__[name].pattern for name in
                 ("DEEP_RESEARCH_PATTERNS", "CODE_PATTERNS", "MATH_PATTERNS", "SIMPLE_PATTERNS")},
    "simpleMaxWords": router._SIMPLE_MAX_WORDS,
    "models": router.ROUTER_MODELS,
    "providers": router.ROUTER_PROVIDERS,
    "groq": router.GROQ_MODELS,
}

# --- The tutoring prompt, built by the app's own function with placeholders --------

llm = load("llm_client", ROOT / "synapse_ai_tutor/backend/llm_client.py")
prompts = {}
for level in ("Beginner", "Intermediate", "Advanced"):
    system_prompt, _ = llm.build_tutoring_prompt(
        "\u00a7TOPIC\u00a7", level, ["\u00a7GAPS\u00a7"],
        [{"source": "\u00a7SOURCE\u00a7", "page": "\u00a7PAGE\u00a7", "text": "\u00a7PASSAGE\u00a7"}],
        mastery=987654, extra_system_instruction="\u00a7MODE\u00a7",
    )
    prompts[level] = system_prompt.replace("987654", "\u00a7MASTERY\u00a7")

data = {
    "modes": modes,
    "graph": {"nodes": len(nodes), "edges": edges},
    "graph3d": graph3d,
    "routing": routing,
    "prompts": prompts,
    "prerequisites": gaps.PREREQUISITE_MAP,
    "weights": assessment.DIFFICULTY_WEIGHTS,
    "maxScore": assessment.MAX_SCORE_PER_TOPIC,
    "levels": levels,
    "scenes": scenes,
}

(SITE / "assets").mkdir(exist_ok=True)
(SITE / "assets" / "data.js").write_text(
    "// Generated by site/build_data.py from the project's own code. Do not edit.\n"
    "window.SYNAPSE = " + json.dumps(data, ensure_ascii=False, indent=1) + ";\n",
    encoding="utf-8", newline="\n")
print("wrote site/assets/data.js")
