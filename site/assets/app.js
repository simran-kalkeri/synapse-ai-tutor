// Synapse project site.
// Everything here mirrors the project's own code, read from it by
// site/build_data.py: scoring (assessment.py), gaps (gap_detector.py), query
// expansion (knowledge_graph.expand_query), model routing (ai/llm/router.py)
// and the tutoring prompt (build_tutoring_prompt in llm_client.py).
(function () {
  'use strict';

  const S = window.SYNAPSE;
  const MAP = S.prerequisites;
  const TOPICS = Object.keys(MAP);
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const list = (xs) => xs.length < 2 ? xs.join('') : xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const emit = (name, detail) => window.dispatchEvent(new CustomEvent(name, { detail }));

  document.querySelectorAll('[data-k]').forEach((n) => { n.textContent = S.graph[n.dataset.k]; });

  // ── The check ──────────────────────────────────────────────────────────────

  const TIERS = [
    { key: 'easy', name: 'Easy' },
    { key: 'intermediate', name: 'Medium' },
    { key: 'hard', name: 'Hard' },
  ];
  const state = {
    topic: 'Transformers',
    right: { easy: [1, 1, 1, 1, 1], intermediate: [1, 1, 1, 1, 0], hard: [1, 1, 0, 0, 0] },
    mode: 'college',
  };
  try {
    const asked = new URLSearchParams(location.search).get('topic');
    if (asked && MAP[asked]) state.topic = asked;
  } catch (e) { /* ignore */ }

  // calculate_score, get_level_from_raw and detect_knowledge_gaps for one topic
  function assess() {
    const pts = TIERS.reduce((s, t) => s + state.right[t.key].filter(Boolean).length * S.weights[t.key], 0);
    const level = S.levels[pts];
    const mastery = Math.trunc((pts / S.maxScore) * 100);
    const prereqs = MAP[state.topic].prerequisites;
    const gaps = mastery < 50 ? prereqs.slice() : mastery < 75 ? prereqs.slice(0, 3) : [];
    return { pts, level, mastery, prereqs, gaps };
  }

  const topicsBox = $('topics');
  TOPICS.forEach((t) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.dataset.topic = t;
    b.textContent = t;
    b.addEventListener('click', () => setTopic(t));
    b.addEventListener('keydown', (e) => {
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (!step) return;
      e.preventDefault();
      const next = TOPICS[(TOPICS.indexOf(t) + step + TOPICS.length) % TOPICS.length];
      setTopic(next);
      topicsBox.querySelector(`[data-topic="${CSS.escape(next)}"]`).focus();
    });
    topicsBox.append(b);
  });
  function setTopic(t) {
    state.topic = t;
    topicsBox.querySelectorAll('button').forEach((b) => {
      const on = b.dataset.topic === t;
      b.setAttribute('aria-checked', String(on));
      b.tabIndex = on ? 0 : -1;
    });
    try {
      const url = new URL(location.href);
      url.searchParams.set('topic', t);
      history.replaceState(null, '', url);
    } catch (e) { /* ignore */ }
    update();
  }

  const grid = $('grid');
  TIERS.forEach((t) => {
    const row = document.createElement('div');
    row.className = 'row';
    const w = S.weights[t.key];
    row.innerHTML = `<p class="row-name">${t.name}<small>${w} ${w === 1 ? 'point' : 'points'} each</small></p>`;
    const dots = document.createElement('div');
    dots.className = 'dots';
    state.right[t.key].forEach((on, i) => {
      const lab = document.createElement('label');
      lab.className = 'dot';
      lab.innerHTML = `<input type="checkbox" aria-label="${t.name} question ${i + 1} answered right"${on ? ' checked' : ''}><span></span>`;
      lab.querySelector('input').addEventListener('change', (e) => {
        state.right[t.key][i] = e.target.checked ? 1 : 0;
        update();
      });
      dots.append(lab);
    });
    row.append(dots);
    grid.append(row);
  });

  function renderCheck(r) {
    $('pts').textContent = r.pts;
    $('level').innerHTML = `<b>${r.level}</b>, ${r.mastery}% mastery`;
    const known = r.prereqs.filter((p) => !r.gaps.includes(p));
    let html;
    if (!r.gaps.length) html = `Nothing to review. All five prerequisites of ${esc(state.topic)} look solid.`;
    else {
      html = `Review first: ${r.gaps.map((g) => `<em>${esc(g)}</em>`).join(', ')}.`;
      if (known.length) html += ` Already solid: ${known.map((k) => `<strong>${esc(k)}</strong>`).join(', ')}.`;
    }
    $('review').innerHTML = html;
  }

  // ── Ask: the map widens the search (expand_query) and the router picks a model

  const G = { out: new Map(), in: new Map() };
  S.graph3d.nodes.forEach((n) => { G.out.set(n.id, []); G.in.set(n.id, []); });
  S.graph3d.edges.forEach(([a, b]) => {
    const A = S.graph3d.nodes[a].id, B = S.graph3d.nodes[b].id;
    G.out.get(A).push(B);
    G.in.get(B).push(A);
  });
  function descendants(n) {
    const seen = new Set(), queue = [n];
    while (queue.length) for (const m of G.out.get(queue.shift()) || []) if (!seen.has(m) && m !== n) { seen.add(m); queue.push(m); }
    return seen;
  }
  function expandQuery(question, topic) {
    const q = question.toLowerCase();
    let matched = S.graph3d.nodes.map((n) => n.id).filter((id) => q.includes(id.toLowerCase()));
    const fellBack = !matched.length;
    if (fellBack) matched = [topic];
    const neighbours = new Set();
    for (const c of matched) {
      descendants(c).forEach((d) => neighbours.add(d));
      (G.in.get(c) || []).forEach((p) => neighbours.add(p));
    }
    matched.forEach((m) => neighbours.delete(m));
    neighbours.delete(topic);
    return { matched, expansion: [...neighbours].slice(0, 8), reach: neighbours.size, fellBack };
  }

  const R = S.routing;
  const PAT = Object.fromEntries(Object.entries(R.patterns).map(([k, v]) => [k, new RegExp(v, 'i')]));
  const KIND = {
    simple: 'a short factual question', code: 'a code question', math: 'a maths question',
    complex: 'a conceptual question', deep_research: 'a research question',
  };
  function classify(q) {
    const text = q.trim();
    if (PAT.DEEP_RESEARCH_PATTERNS.test(text)) return 'deep_research';
    if (PAT.CODE_PATTERNS.test(text)) return 'code';
    if (PAT.MATH_PATTERNS.test(text)) return 'math';
    const words = text.split(/\s+/).filter(Boolean).length;
    if (PAT.SIMPLE_PATTERNS.test(text) && words <= R.simpleMaxWords) return 'simple';
    return 'complex';
  }

  function ask() {
    const q = $('q').value;
    if (!q.trim()) {
      $('a-match').textContent = $('a-expand').textContent = $('a-model').textContent = '';
      emit('synapse:ask', (window.synapseAsk = { matched: [], expansion: [] }));
      return;
    }
    const x = expandQuery(q, state.topic);
    $('a-match').textContent = x.fellBack ? `No concept named, so the topic: ${state.topic}` : list(x.matched);
    $('a-expand').innerHTML = x.expansion.length
      ? `${esc(x.expansion.join(', '))}${x.reach > x.expansion.length ? `<small>the first ${x.expansion.length} of the ${x.reach} concepts it can reach</small>` : ''}`
      : 'nothing more: its only neighbour is the topic itself';
    const kind = classify(q);
    const model = R.models[kind];
    const where = R.providers[kind] === 'nvidia' ? 'NVIDIA NIM, or Groq’s Llama 3.3 70B if NIM isn’t set up' : 'Groq';
    $('a-model').innerHTML = `${esc(model)}<small>${esc(KIND[kind])}, sent to ${esc(where)}</small>`;
    emit('synapse:ask', (window.synapseAsk = { matched: x.matched, expansion: x.expansion }));
  }
  $('q').addEventListener('input', ask);
  $('tries').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { $('q').value = b.textContent; ask(); }));

  // ── Explain modes, and the whole prompt for the sheet ──────────────────────

  const MODE_NAMES = {
    eli5: 'Like I’m five', high_school: 'High school', college: 'College',
    researcher: 'Researcher', exam: 'Exam prep', interview: 'Interview',
  };
  const modeBox = $('mode-names');
  const modeKeys = Object.keys(S.modes);
  modeKeys.forEach((k) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.dataset.mode = k;
    b.textContent = MODE_NAMES[k] || k;
    b.addEventListener('click', () => setMode(k, true));
    b.addEventListener('keydown', (e) => {
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (!step) return;
      e.preventDefault();
      const next = modeKeys[(modeKeys.indexOf(k) + step + modeKeys.length) % modeKeys.length];
      setMode(next, true);
      modeBox.querySelector(`[data-mode="${next}"]`).focus();
    });
    modeBox.append(b);
  });

  let typing = 0;
  function setMode(k, animate) {
    state.mode = k;
    modeBox.querySelectorAll('button').forEach((b) => {
      const on = b.dataset.mode === k;
      b.setAttribute('aria-checked', String(on));
      b.tabIndex = on ? 0 : -1;
    });
    const quote = $('mode-quote');
    const text = S.modes[k];
    cancelAnimationFrame(typing);
    if (!animate || reduced.matches) quote.textContent = text;
    else {
      const start = performance.now();
      const tick = (now) => {
        const n = Math.ceil(text.length * Math.min(1, (now - start) / 650));
        quote.textContent = text.slice(0, n);
        if (n < text.length) typing = requestAnimationFrame(tick);
      };
      typing = requestAnimationFrame(tick);
    }
    renderPrompt(assess());
  }

  function renderPrompt(r) {
    let t = S.prompts[r.level] || S.prompts.Intermediate;
    if (!r.gaps.length) t = t.replace('\nKnowledge Gaps to Address: §GAPS§\n', '');
    if (!r.mastery) t = t.replace('\nCurrent Mastery: §MASTERY§%', '');
    t = t.replace(/^Level: (\w+)$/m, 'Level: §LEVEL§');
    const fills = {
      MODE: [S.modes[state.mode], 'mode'], TOPIC: [state.topic, ''], LEVEL: [r.level, ''],
      MASTERY: [String(r.mastery), ''], GAPS: [r.gaps.slice(0, 6).join(', '), 'gap'],
      SOURCE: ['[textbook].pdf', 'ph'], PAGE: ['[page]', 'ph'], PASSAGE: ['[a passage search found for the question]', 'ph'],
    };
    $('prompt').innerHTML = t.split(/(§[A-Z]+§)/).map((part) => {
      const m = /^§([A-Z]+)§$/.exec(part);
      if (m && fills[m[1]]) return `<mark${fills[m[1]][1] ? ` class="${fills[m[1]][1]}"` : ''}>${esc(fills[m[1]][0])}</mark>`;
      return esc(part);
    }).join('');
  }

  // ── The Visual Engine reel ─────────────────────────────────────────────────

  const ASIDES = {
    transformer: 'The attention weights are random, seeded so they repeat.',
    neural_network: 'The weights are random too: it shows the flow, not a trained model.',
    rag_pipeline: 'The scatter is a 2-D sketch of a 1024-D space.',
    recursion: 'The deepest call returns first.',
  };
  const reel = { scene: 0, frame: 0, timer: null };
  const tabs = $('reel-tabs');
  const scrub = $('scrub');
  S.scenes.forEach((s, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('role', 'tab');
    b.textContent = s.title;
    b.addEventListener('click', () => selectReel(i));
    b.addEventListener('keydown', (e) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (!step) return;
      e.preventDefault();
      const n = (i + step + S.scenes.length) % S.scenes.length;
      selectReel(n);
      tabs.children[n].focus();
    });
    tabs.append(b);
  });
  function drawFrame() {
    const s = S.scenes[reel.scene], f = s.frames[reel.frame], img = $('frame');
    img.src = f.src; img.width = f.w; img.height = f.h;
    img.alt = `${s.title}, step ${reel.frame + 1}: ${f.caption.split('\n')[0]}`;
    $('caption').textContent = f.caption;
    scrub.value = reel.frame;
    $('step').textContent = `${reel.frame + 1} / ${s.frames.length}`;
  }
  function stop() {
    clearInterval(reel.timer); reel.timer = null;
    $('play').setAttribute('aria-pressed', 'false'); $('play').setAttribute('aria-label', 'Play');
  }
  function play() {
    if (reel.frame >= S.scenes[reel.scene].frames.length - 1) { reel.frame = 0; drawFrame(); }
    $('play').setAttribute('aria-pressed', 'true'); $('play').setAttribute('aria-label', 'Pause');
    reel.timer = setInterval(() => {
      if (reel.frame >= S.scenes[reel.scene].frames.length - 1) return stop();
      reel.frame += 1; drawFrame();
    }, 2400);
  }
  function selectReel(i) {
    stop();
    reel.scene = i; reel.frame = 0;
    [...tabs.children].forEach((b, j) => { b.setAttribute('aria-selected', String(j === i)); b.tabIndex = j === i ? 0 : -1; });
    scrub.max = S.scenes[i].frames.length - 1;
    $('aside').textContent = ASIDES[S.scenes[i].key] || '';
    S.scenes[i].frames.forEach((f) => { const im = new Image(); im.src = f.src; });
    drawFrame();
  }
  scrub.addEventListener('input', () => { stop(); reel.frame = Number(scrub.value); drawFrame(); });
  $('play').addEventListener('click', () => (reel.timer ? stop() : play()));

  // ── Scenes: tell the sky where we are, and mark the bar ────────────────────

  const navLinks = [...document.querySelectorAll('.bar nav a')];
  const sceneIO = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      if (!e.isIntersecting) return;
      const name = e.target.dataset.scene;
      window.synapseScene = name;
      emit('synapse:scene', name);
      navLinks.forEach((a) => {
        if (a.getAttribute('href') === '#' + e.target.id) a.setAttribute('aria-current', 'true');
        else a.removeAttribute('aria-current');
      });
    });
  }, { rootMargin: '-48% 0px -48% 0px' });
  document.querySelectorAll('[data-scene]').forEach((s) => sceneIO.observe(s));

  // ── Everything that follows the sheet ──────────────────────────────────────

  function update() {
    const r = assess();
    renderCheck(r);
    renderPrompt(r);
    window.synapseState = { topic: state.topic, prereqs: r.prereqs, gaps: r.gaps, keys: MAP[state.topic].key_concepts };
    emit('synapse:state', window.synapseState);
    if (!$('q').value.trim() || !window.synapseAsk || !window.synapseAsk.matched.length) ask();
  }

  // One orchestrated opening: the words settle as the sky brightens
  if (window.gsap && !reduced.matches) {
    window.gsap.from('.hero .copy > *', { y: 22, autoAlpha: 0, duration: 0.9, ease: 'power3.out', stagger: 0.12, delay: 0.35 });
  }

  setTopic(state.topic);
  setMode('college', false);
  selectReel(0);
  ask();
})();
