"""Visual Engine frames say the right things and draw only text the font can show."""
import math
import re

import matplotlib.axes
import numpy as np
import pytest

from visualizers import neural_network, rag_pipeline, recursion


def _captions(frames):
    return [f["caption"] for f in frames]


def _returns(op, n):
    """(call argument, returned value) for each return frame, in the order they return."""
    caps = _captions(recursion.generate_frames({"operation": op, "n": n}))
    found = [re.search(rf"{op}\((\d+)\) = .*?(\d+)(?: \(base case\))? returned", c) for c in caps]
    return [(int(m.group(1)), int(m.group(2))) for m in found if m]


def test_factorial_returns_each_call_its_own_value():
    # the deepest call, factorial(0), returns first
    assert _returns("factorial", 4) == [(j, math.factorial(j)) for j in range(5)]


def test_fibonacci_returns_each_call_its_own_value():
    assert _returns("fibonacci", 5) == list(enumerate([0, 1, 1, 2, 3, 5]))


@pytest.mark.parametrize("n", [0, 1, 2])
def test_small_inputs(n):
    for op in ("factorial", "fibonacci"):
        assert recursion.generate_frames({"operation": op, "n": n})


def test_rag_frames_number_steps_once_and_avoid_overclaims():
    caps = _captions(rag_pipeline.generate_frames({}))
    steps = [int(m) for c in caps for m in re.findall(r"Step (\d+):", c)]
    assert steps == sorted(set(steps)) == list(range(1, 8))
    assert not any("hallucination" in c.lower() for c in caps)


def test_images_draw_no_emoji(monkeypatch):
    drawn = []
    original = matplotlib.axes.Axes.text

    def spy(self, x, y, s, *args, **kwargs):
        drawn.append(str(s))
        return original(self, x, y, s, *args, **kwargs)

    monkeypatch.setattr(matplotlib.axes.Axes, "text", spy)
    for mod in (rag_pipeline, neural_network, recursion):
        mod.generate_frames({})
    # The plots use a monospace font with no emoji; anything past U+2BFF renders as a box
    bad = [s for s in drawn if any(ord(ch) > 0x2BFF for ch in s)]
    assert bad == []


def test_nodes_are_drawn_top_down_in_caption_order():
    pos = neural_network._positions([3, 5])
    assert pos[(0, 0)][1] > pos[(0, 1)][1] > pos[(0, 2)][1]


def test_output_uses_a_real_softmax():
    frames = neural_network.generate_frames({})
    cap = frames[-1]["caption"]
    pct = [float(p) for p in re.findall(r"Class \d+: ([\d.]+)%", cap)]
    values = re.findall(r"Values: \[([^\]]+)\]", frames[-2]["caption"])[0]
    out = np.array([float(v) for v in values.split(",")])
    expected = np.exp(out - out.max()) / np.exp(out - out.max()).sum() * 100
    assert pct == pytest.approx(expected, abs=0.15)
    assert sum(pct) == pytest.approx(100, abs=0.2)
