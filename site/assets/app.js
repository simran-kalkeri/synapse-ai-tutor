// Synapse project site.
// The scoring and gap rules mirror synapse_ai_tutor/backend/assessment.py and
// gap_detector.py; the router mirrors synapse_ai_tutor/ai/llm/router.py, whose
// patterns site/build_data.py copies into data.js. The prompt is the real
// template from build_tutoring_prompt with placeholders.
(function () {
  'use strict';

  const S = window.SYNAPSE;
  const MAP = S.prerequisites;
  const TOPICS = Object.keys(MAP);
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const gsap = window.gsap;
  const ST = window.ScrollTrigger;
  if (gsap && ST) gsap.registerPlugin(ST);
  const motion = () => gsap && !reduced.matches;

  // ── Theme ──────────────────────────────────────────────────────────────────

  const themeBtn = $('theme');
  const syncTheme = () => {
    const dark = document.documentElement.dataset.theme === 'dark';
    themeBtn.setAttribute('aria-label', dark ? 'Switch to light theme' : 'Switch to dark theme');
    document.querySelector('meta[name="theme-color"]').content = dark ? '#0d1422' : '#f3f5f7';
  };
  themeBtn.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('synapse-theme', next); } catch (e) { /* private mode */ }
    syncTheme();
    window.dispatchEvent(new Event('synapse:theme'));
    drawRuler();
  });
  syncTheme();

  document.querySelectorAll('[data-k]').forEach((n) => {
    const v = S.graph[n.dataset.k];
    if (v != null) n.textContent = v;
  });

  // ── The answer sheet ───────────────────────────────────────────────────────

  const TIERS = [
    { key: 'easy', name: 'Easy' },
    { key: 'intermediate', name: 'Medium' },
    { key: 'hard', name: 'Hard' },
  ];
  const PRESETS = {
    weak: { easy: [1, 1, 1, 0, 0], intermediate: [1, 0, 0, 0, 0], hard: [0, 0, 0, 0, 0] },
    mid: { easy: [1, 1, 1, 1, 1], intermediate: [1, 1, 1, 1, 0], hard: [1, 1, 0, 0, 0] },
    strong: { easy: [1, 1, 1, 1, 1], intermediate: [1, 1, 1, 1, 1], hard: [1, 1, 1, 1, 0] },
  };
  const copy = (p) => JSON.parse(JSON.stringify(p));
  const state = { topic: 'Transformers', right: copy(PRESETS.mid), mode: 'college' };
  try {
    const asked = new URLSearchParams(location.search).get('topic');
    if (asked && MAP[asked]) state.topic = asked;
  } catch (e) { /* ignore */ }

  // calculate_score + get_level_from_raw + detect_knowledge_gaps, for one topic
  function assess() {
    const pts = TIERS.reduce((sum, t) => sum + state.right[t.key].filter(Boolean).length * S.weights[t.key], 0);
    const level = S.levels[pts];
    const mastery = Math.trunc((pts / S.maxScore) * 100);
    const prereqs = MAP[state.topic].prerequisites;
    const gaps = mastery < 50 ? prereqs.slice() : mastery < 75 ? prereqs.slice(0, 3) : [];
    const topic = state.topic;
    const advice = gaps.length >= 4
      ? `Consider reviewing foundational concepts before diving deep into ${topic}.`
      : gaps.length >= 2
        ? `You have some gaps in prerequisites for ${topic}. Focus on strengthening these areas.`
        : `You're well-prepared for ${topic}! Keep building on your strengths.`;
    return { pts, level, mastery, gaps, prereqs, advice };
  }

  const TICK = '<svg viewBox="0 0 30 30" aria-hidden="true"><path d="M6 15.5 L12.5 22 L24 8"/></svg>';

  function buildSheet() {
    const rows = $('rows');
    rows.replaceChildren();
    for (const t of TIERS) {
      const row = document.createElement('div');
      row.className = 'row';
      const w = S.weights[t.key];
      row.innerHTML = `<p class="row-name"><b>${t.name}</b>${w} ${w === 1 ? 'point' : 'points'} each</p>`;
      const boxes = document.createElement('div');
      boxes.className = 'boxes';
      state.right[t.key].forEach((on, i) => {
        const box = document.createElement('label');
        box.className = 'box';
        box.innerHTML = `<input type="checkbox" aria-label="${t.name} question ${i + 1} answered right"${on ? ' checked' : ''}><span></span>${TICK}`;
        box.querySelector('input').addEventListener('change', (e) => {
          state.right[t.key][i] = e.target.checked ? 1 : 0;
          update();
        });
        boxes.append(box);
      });
      row.append(boxes);
      rows.append(row);
    }
  }

  const topicSelect = $('topic');
  for (const t of TOPICS) {
    const o = document.createElement('option');
    o.value = o.textContent = t;
    topicSelect.append(o);
  }
  topicSelect.addEventListener('change', () => setTopic(topicSelect.value));

  function setTopic(t) {
    if (!MAP[t]) return;
    state.topic = t;
    topicSelect.value = t;
    try {
      const url = new URL(location.href);
      url.searchParams.set('topic', t);
      history.replaceState(null, '', url);
    } catch (e) { /* ignore */ }
    update();
  }

  document.querySelectorAll('[data-preset]').forEach((b) => b.addEventListener('click', () => {
    state.right = copy(PRESETS[b.dataset.preset]);
    buildSheet();
    update();
  }));

  // A loose hand-drawn ring, the same shape each time for a given word
  function ringPath(seed, w = 100, h = 40) {
    let s = seed * 9301 + 49297;
    const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280) - 0.5;
    const cx = w / 2, cy = h / 2, rx = w / 2, ry = h / 2;
    const pts = [];
    for (let i = 0; i <= 26; i++) {
      const a = -0.6 + (i / 26) * (Math.PI * 2 + 0.5);
      const k = 1 + rnd() * 0.06;
      pts.push([cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k]);
    }
    return 'M' + pts.map((p) => p.map((v) => v.toFixed(1)).join(' ')).join(' L');
  }
  const hash = (str) => [...str].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 9973, 7);
  function drawRings(root) {
    if (!motion()) return;
    root.querySelectorAll('svg path').forEach((p) => {
      const len = p.getTotalLength();
      gsap.fromTo(p, { strokeDasharray: len, strokeDashoffset: len }, { strokeDashoffset: 0, duration: 0.6, ease: 'power2.out', delay: 0.05 });
    });
  }

  let lastGaps = '';
  function renderResult(r) {
    $('pts').textContent = r.pts;
    $('level').innerHTML = `<b>${r.level}</b>, ${r.mastery}% mastery`;
    const flags = $('flags');
    const key = state.topic + '|' + r.gaps.join('|');
    if (key === lastGaps) return;
    lastGaps = key;
    flags.replaceChildren();
    $('flag-head').textContent = r.gaps.length ? `Review these ${r.gaps.length === 5 ? 'five' : 'three'} first` : 'Nothing flagged';
    if (!r.gaps.length) {
      const li = document.createElement('li');
      li.className = 'none';
      li.textContent = `Ready for ${state.topic}.`;
      flags.append(li);
    }
    for (const g of r.gaps) {
      const li = document.createElement('li');
      li.innerHTML = `${esc(g)}<svg viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true"><path d="${ringPath(hash(g))}" vector-effect="non-scaling-stroke"/></svg>`;
      flags.append(li);
    }
    drawRings(flags);
  }

  // ── The score ruler (a data picture) ───────────────────────────────────────

  let rulerMarker = null;
  function drawRuler() {
    const svg = $('ruler');
    const W = Math.max(320, svg.clientWidth || 800);
    const narrow = W < 620;
    const L = narrow ? 70 : 92, R = W - 18;
    const X = (pts) => L + (pts / S.maxScore) * (R - L);
    const y1 = 46, y2 = 150;
    svg.setAttribute('viewBox', `0 0 ${W} 210`);
    const r = assess();
    const band = r.level === 'Beginner' ? 0 : r.level === 'Intermediate' ? 1 : 2;
    const bands = [[0, 12.5, 'Beginner'], [12.5, 22.5, 'Intermediate'], [22.5, 30, 'Advanced']];
    let out = '';
    out += `<text x="${L - 14}" y="${y1 + 5}" text-anchor="end" class="t-strong">Points</text>`;
    out += `<text x="${L - 14}" y="${y2 + 5}" text-anchor="end" class="t-strong">Mastery</text>`;
    bands.forEach(([a, b, name], i) => {
      out += `<rect class="band${i === band ? ' on' : ''}" x="${X(a) + 1}" y="${y1 + 12}" width="${X(b) - X(a) - 2}" height="18" rx="4"/>`;
      out += `<text x="${(X(a) + X(b)) / 2}" y="${y1 + 50}" text-anchor="middle"${i === band ? ' class="t-strong"' : ''}>${name}</text>`;
    });
    out += `<line class="axis" x1="${L}" x2="${R}" y1="${y1}" y2="${y1}"/>`;
    for (let p = 0; p <= 30; p++) {
      const long = p % 5 === 0;
      out += `<line class="tick" x1="${X(p)}" x2="${X(p)}" y1="${y1}" y2="${y1 - (long ? 9 : 4)}"/>`;
      if (long) out += `<text x="${X(p)}" y="${y1 - 14}" text-anchor="middle">${p}</text>`;
    }
    out += `<line class="axis" x1="${L}" x2="${R}" y1="${y2}" y2="${y2}"/>`;
    for (let m = 0; m <= 100; m += 25) {
      out += `<line class="tick" x1="${X(m * 0.3)}" x2="${X(m * 0.3)}" y1="${y2}" y2="${y2 + 7}"/>`;
      out += `<text x="${X(m * 0.3)}" y="${y2 + 24}" text-anchor="middle">${m}%</text>`;
    }
    [50, 75].forEach((m) => {
      out += `<line class="thresh" x1="${X(m * 0.3)}" x2="${X(m * 0.3)}" y1="${y1 + 64}" y2="${y2}"/>`;
    });
    const zones = narrow
      ? [[0, 50, 'all five'], [50, 75, 'three'], [75, 100, 'none']]
      : [[0, 50, 'all five prerequisites flagged'], [50, 75, 'first three flagged'], [75, 100, 'none flagged']];
    zones.forEach(([a, b, t]) => {
      out += `<text x="${(X(a * 0.3) + X(b * 0.3)) / 2}" y="${y2 - 12}" text-anchor="middle">${t}</text>`;
    });
    out += `<g id="ruler-marker"><line class="marker" x1="0" x2="0" y1="${y1 - 30}" y2="${y2 + 4}"/>` +
      `<circle class="marker-dot" cx="0" cy="${y1}" r="5"/><circle class="marker-dot" cx="0" cy="${y2}" r="5"/>` +
      `<text id="ruler-val" class="t-pen" x="0" y="${y1 - 34}" text-anchor="middle"></text></g>`;
    svg.innerHTML = out;
    rulerMarker = { g: svg.querySelector('#ruler-marker'), X, L, R };
    placeMarker(r, false);
  }

  function placeMarker(r, animate) {
    if (!rulerMarker) return;
    const { g, X, L, R } = rulerMarker;
    const x = X(r.pts);
    const label = g.querySelector('#ruler-val');
    label.textContent = `${r.pts} points, ${r.mastery}%`;
    label.setAttribute('text-anchor', x < L + 60 ? 'start' : x > R - 60 ? 'end' : 'middle');
    if (animate && motion()) gsap.to(g, { x, duration: 0.5, ease: 'power3.out' });
    else if (gsap) gsap.set(g, { x });
    else g.setAttribute('transform', `translate(${x},0)`);
  }

  function rulerTitle(r) {
    const head = `${r.pts} of 30 is ${r.level}`;
    if (r.mastery < 50) return `${head}, and under 50% mastery, so all five prerequisites are flagged.`;
    if (r.mastery < 75) return `${head}, and under 75% mastery, so the first three prerequisites are flagged.`;
    return `${head}, and at ${r.mastery}% mastery nothing is flagged.`;
  }

  // ── The route ──────────────────────────────────────────────────────────────

  let lastRoute = '';
  function renderRoute(r) {
    const d = MAP[state.topic];
    $('route-title').textContent = `The route into ${state.topic}`;
    const key = state.topic + '|' + r.gaps.join('|');
    if (key === lastRoute) return;
    lastRoute = key;
    const list = $('route-list');
    list.replaceChildren();
    const stop = (name, cls, ring) => {
      const li = document.createElement('li');
      li.className = 'stop ' + cls;
      li.innerHTML = `<span class="dot"></span>${ring ? `<svg class="ring" viewBox="0 0 54 54" aria-hidden="true"><path d="${ringPath(hash(name), 54, 54)}"/></svg>` : ''}<span class="name">${esc(name)}</span>`;
      const label = cls.includes('topic') ? 'topic' : cls.includes('gap') ? 'needed first, flagged' : cls.includes('pre') ? 'needed first' : 'taught by this topic';
      li.setAttribute('aria-label', `${name}: ${label}`);
      list.append(li);
    };
    d.prerequisites.forEach((p) => stop(p, 'pre' + (r.gaps.includes(p) ? ' gap' : ''), r.gaps.includes(p)));
    stop(state.topic, 'topic', false);
    d.key_concepts.forEach((k) => stop(k, 'key', false));
    drawRings(list);

    const rel = $('related');
    rel.replaceChildren();
    if (d.related_topics.length) {
      rel.append('Related topics on the map: ');
      d.related_topics.forEach((t, i) => {
        if (i) rel.append(i === d.related_topics.length - 1 ? ' and ' : ', ');
        if (MAP[t]) {
          const b = document.createElement('button');
          b.type = 'button';
          b.textContent = t;
          b.addEventListener('click', () => {
            setTopic(t);
            $('check').scrollIntoView({ behavior: reduced.matches ? 'auto' : 'smooth' });
          });
          rel.append(b);
        } else rel.append(t);
      });
      rel.append('.');
    }
  }

  // ── The prompt ─────────────────────────────────────────────────────────────

  const MODE_NAMES = {
    eli5: 'Like I’m five', high_school: 'High school', college: 'College',
    researcher: 'Researcher', exam: 'Exam prep', interview: 'Interview prep',
  };
  const modeKeys = Object.keys(S.modes);
  const modesBox = $('modes');
  modeKeys.forEach((k) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'mode';
    b.setAttribute('role', 'radio');
    b.dataset.mode = k;
    const preview = S.modes[k].split(' ').slice(0, 7).join(' ') + '…';
    b.innerHTML = `<b>${MODE_NAMES[k] || k}</b><span>${esc(preview)}</span>`;
    b.addEventListener('click', () => setMode(k, true));
    b.addEventListener('keydown', (e) => {
      const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
      if (!step) return;
      e.preventDefault();
      const next = modeKeys[(modeKeys.indexOf(k) + step + modeKeys.length) % modeKeys.length];
      setMode(next, true);
      modesBox.querySelector(`[data-mode="${next}"]`).focus();
    });
    modesBox.append(b);
  });

  function promptSegments(r) {
    let t = S.prompts[r.level] || S.prompts.Intermediate;
    if (!r.gaps.length) t = t.replace('\nKnowledge Gaps to Address: §GAPS§\n', '');
    if (!r.mastery) t = t.replace('\nCurrent Mastery: §MASTERY§%', '');
    const fills = {
      MODE: [S.modes[state.mode], 'mode-text'],
      TOPIC: [state.topic, ''],
      MASTERY: [String(r.mastery), ''],
      GAPS: [r.gaps.slice(0, 6).join(', '), 'gap'],
      SOURCE: ['[textbook].pdf', 'ph'],
      PAGE: ['[page]', 'ph'],
      PASSAGE: ['[a passage search found for the question]', 'ph'],
    };
    t = t.replace(/^Level: (\w+)$/m, 'Level: §LEVEL§');
    fills.LEVEL = [r.level, ''];
    const segs = [];
    t.split(/(§[A-Z]+§)/).forEach((part) => {
      const m = /^§([A-Z]+)§$/.exec(part);
      if (m && fills[m[1]]) segs.push({ text: fills[m[1]][0], cls: fills[m[1]][1], slot: true });
      else if (part) segs.push({ text: part });
    });
    return segs;
  }
  function segsToHTML(segs, limit) {
    let left = limit == null ? Infinity : limit;
    let html = '';
    for (const s of segs) {
      if (left <= 0) break;
      const text = s.text.slice(0, left);
      left -= text.length;
      html += s.slot ? `<mark${s.cls ? ` class="${s.cls}"` : ''}>${esc(text)}</mark>` : esc(text);
    }
    return html;
  }
  let streamFrame = 0;
  function renderPrompt(r, stream) {
    const pre = $('prompt-text');
    const segs = promptSegments(r);
    cancelAnimationFrame(streamFrame);
    if (!stream || reduced.matches) { pre.innerHTML = segsToHTML(segs); return; }
    const total = segs.reduce((n, s) => n + s.text.length, 0);
    const start = performance.now();
    const dur = 900;
    pre.scrollTop = 0;
    const tick = (now) => {
      const k = Math.min(1, (now - start) / dur);
      pre.innerHTML = segsToHTML(segs, Math.ceil(total * k));
      if (k < 1) streamFrame = requestAnimationFrame(tick);
    };
    streamFrame = requestAnimationFrame(tick);
  }
  function setMode(k, stream) {
    state.mode = k;
    modesBox.querySelectorAll('.mode').forEach((b) => {
      const on = b.dataset.mode === k;
      b.setAttribute('aria-checked', String(on));
      b.tabIndex = on ? 0 : -1;
    });
    renderPrompt(assess(), stream);
  }

  // ── The router (a port of ai/llm/router.py) ────────────────────────────────

  const R = S.routing;
  const PAT = Object.fromEntries(Object.entries(R.patterns).map(([k, v]) => [k, new RegExp(v, 'i')]));
  const KIND = {
    simple: 'Short factual question', code: 'Code question', math: 'Maths question',
    complex: 'Conceptual question', deep_research: 'Research question',
  };
  function classify(q) {
    const text = q.trim();
    let m;
    if ((m = PAT.DEEP_RESEARCH_PATTERNS.exec(text))) return ['deep_research', m[0]];
    if ((m = PAT.CODE_PATTERNS.exec(text))) return ['code', m[0]];
    if ((m = PAT.MATH_PATTERNS.exec(text))) return ['math', m[0]];
    const words = text.split(/\s+/).filter(Boolean).length;
    if ((m = PAT.SIMPLE_PATTERNS.exec(text)) && words <= R.simpleMaxWords) return ['simple', m[0]];
    return ['complex', null];
  }
  function routeQuestion() {
    const q = $('router-q').value;
    const pin = (document.querySelector('input[name="pin"]:checked') || {}).value || '';
    const [kind, hit] = classify(q);
    let model, provider, note = '';
    if (pin === 'nvidia') {
      model = R.models.deep_research; provider = 'NVIDIA NIM';
      note = 'NVIDIA NIM was chosen, so Nemotron answers whatever the question.';
    } else if (pin === 'groq') {
      model = R.groq[kind] || R.groq.complex; provider = 'Groq';
      note = kind === 'deep_research' ? 'Groq was chosen, so the strongest Groq model answers research questions.' : '';
    } else {
      model = R.models[kind]; provider = R.providers[kind] === 'nvidia' ? 'NVIDIA NIM' : 'Groq';
      if (kind === 'deep_research') note = 'If NVIDIA NIM isn’t set up on the server, Groq’s Llama 3.3 70B answers instead.';
    }
    const words = q.trim().split(/\s+/).filter(Boolean).length;
    let why;
    if (!q.trim()) why = 'Type a question to see where it goes.';
    else if (kind === 'simple') why = `It starts with <mark>${esc(hit)}</mark> and has ${words} words, ${R.simpleMaxWords} or fewer.`;
    else if (kind === 'complex') why = words > R.simpleMaxWords && PAT.SIMPLE_PATTERNS.test(q.trim())
      ? `It starts like a factual question but runs to ${words} words, more than ${R.simpleMaxWords}.`
      : 'No code, maths or research words, and it isn’t a short factual question.';
    else why = `It mentions <mark>${esc(hit)}</mark>.`;
    $('r-kind').textContent = KIND[kind];
    $('r-model').innerHTML = `${esc(model)}<span class="prov">on ${provider}</span>`;
    $('r-why').innerHTML = why + (note ? ' ' + esc(note) : '');
  }
  $('router-q').addEventListener('input', routeQuestion);
  document.querySelectorAll('input[name="pin"]').forEach((i) => i.addEventListener('change', routeQuestion));
  $('examples').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
    $('router-q').value = b.textContent;
    routeQuestion();
  }));

  // ── Everything that follows the sheet ──────────────────────────────────────

  function update() {
    const r = assess();
    renderResult(r);
    $('ruler-title').textContent = rulerTitle(r);
    placeMarker(r, true);
    document.querySelectorAll('.band').forEach((b, i) => {
      const band = r.level === 'Beginner' ? 0 : r.level === 'Intermediate' ? 1 : 2;
      b.classList.toggle('on', i === band);
    });
    renderRoute(r);
    renderPrompt(r, false);
    $('advice').innerHTML = `The app tells them: <q>${esc(r.advice)}</q>`;

    // the hinge's sheet and cover follow the sheet too
    const cover = document.querySelector('.paper-score');
    if (cover) {
      cover.innerHTML = `${r.pts}<small>/30</small>`;
      document.querySelector('.paper-note').textContent = r.gaps.length ? `Review first: ${r.gaps.join(', ')}` : `Nothing flagged. Ready for ${state.topic}.`;
      document.querySelector('.paper-head').textContent = `${state.topic}, answer sheet`;
      const cells = document.querySelectorAll('.paper-rows p');
      TIERS.forEach((t, i) => cells[i].querySelectorAll('i').forEach((c, j) => c.classList.toggle('r', !!state.right[t.key][j])));
    }

    const cap = r.gaps.length
      ? `A learner scored ${r.pts} of 30 on ${state.topic}. The ${r.gaps.length === 5 ? 'five' : 'three'} prerequisites in red are what Synapse asks them to review first.`
      : `A learner scored ${r.pts} of 30 on ${state.topic}. Nothing is flagged, so the route ahead is clear.`;
    $('graph-caption').textContent = cap;
    $('graph-stage').setAttribute('aria-label', `A map of Synapse's ${S.graph.nodes} concepts and ${S.graph.edges} links. ${cap}`);

    window.synapseState = { topic: state.topic, prereqs: r.prereqs, gaps: r.gaps, keys: MAP[state.topic].key_concepts };
    window.dispatchEvent(new CustomEvent('synapse:state', { detail: window.synapseState }));
  }

  // ── The path: pinned and scrubbed on large screens ─────────────────────────

  const steps = [...document.querySelectorAll('#path-steps button')];
  const panels = [...document.querySelectorAll('#path-panels .panel')];
  let current = -1;
  function setStep(i) {
    if (i === current) return;
    const prev = panels[current];
    current = i;
    steps.forEach((b, j) => { if (j === i) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current'); });
    panels.forEach((p, j) => p.classList.toggle('on', j === i));
    if (pathPinned && motion()) {
      if (prev) gsap.to(prev, { autoAlpha: 0, y: -12, duration: 0.25, overwrite: true });
      gsap.fromTo(panels[i], { autoAlpha: 0, y: 16 }, { autoAlpha: 1, y: 0, duration: 0.4, ease: 'power2.out', overwrite: true });
    }
  }
  let pathPinned = false;
  let pathTrigger = null;
  steps.forEach((b, i) => b.addEventListener('click', () => {
    if (pathTrigger) {
      const y = pathTrigger.start + (pathTrigger.end - pathTrigger.start) * (i / (steps.length - 1));
      window.scrollTo({ top: y + 1, behavior: reduced.matches ? 'auto' : 'smooth' });
    } else {
      panels[i].scrollIntoView({ behavior: reduced.matches ? 'auto' : 'smooth', block: 'start' });
    }
    setStep(i);
  }));

  if (gsap && ST) {
    const mm = gsap.matchMedia();
    mm.add('(min-width: 1001px) and (min-height: 640px) and (prefers-reduced-motion: no-preference)', () => {
      const section = $('path');
      section.classList.add('pinned');
      pathPinned = true;
      current = -1;
      setStep(0);
      pathTrigger = ST.create({
        trigger: section,
        start: 'top 60px',
        end: () => '+=' + Math.round(window.innerHeight * 0.6 * (steps.length - 1)),
        pin: true,
        snap: { snapTo: 1 / (steps.length - 1), duration: { min: 0.15, max: 0.4 }, ease: 'power1.inOut' },
        onUpdate: (self) => setStep(Math.round(self.progress * (steps.length - 1))),
      });
      return () => {
        section.classList.remove('pinned');
        pathPinned = false;
        pathTrigger = null;
        panels.forEach((p) => gsap.set(p, { clearProps: 'all' }));
      };
    });

    // The hinge: the result turns over to show the sheet (adapted from taste-skill, MIT)
    mm.add('(min-width: 900px) and (min-height: 600px) and (prefers-reduced-motion: no-preference)', () => {
      const hinge = document.querySelector('[data-hinge]');
      hinge.setAttribute('data-running', '');
      const top = hinge.querySelector('.hinge-top');
      const base = hinge.querySelector('.hinge-base');
      gsap.set(top, { transformPerspective: 1700, transformOrigin: '0% 50%' });
      const tl = gsap.timeline({ scrollTrigger: { trigger: hinge, start: 'top 15%', end: 'bottom 85%', scrub: 0.5 } });
      tl.to(top, { rotationY: -112, ease: 'power1.inOut' }, 0)
        .to(base, { '--hinge-shade': 0.12, duration: 0.5, ease: 'sine.inOut' }, 0)
        .to(base, { '--hinge-shade': 0, duration: 0.5, ease: 'sine.inOut' }, 0.5);
      return () => { hinge.removeAttribute('data-running'); gsap.set([top, base], { clearProps: 'all' }); };
    });

    // One orchestrated opening: the words settle after the map draws itself
    mm.add('(prefers-reduced-motion: no-preference)', () => {
      gsap.from('.opening-text > *', { y: 18, autoAlpha: 0, duration: 0.7, ease: 'power3.out', stagger: 0.09, delay: 0.25 });
    });
  }
  if (!pathPinned) {
    // Without pinning, mark the stage being read
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => { if (e.isIntersecting) setStep(panels.indexOf(e.target)); });
    }, { rootMargin: '-40% 0px -50% 0px' });
    panels.forEach((p) => io.observe(p));
    setStep(0);
  }

  // ── Visual Engine player ───────────────────────────────────────────────────

  const ASIDES = {
    transformer: 'The attention weights are random, seeded so they repeat.',
    neural_network: 'The weights are random too: it shows the flow, not a trained model.',
    rag_pipeline: 'The scatter is a 2-D sketch of a 1024-D space.',
    recursion: 'The deepest call returns first.',
    binary_search: 'The search space halves every step.',
    linked_list: 'Three pointers do all the work.',
  };
  const player = { scene: 0, frame: 0, timer: null };
  const scrub = $('scrub');
  const sceneList = $('scenes');
  S.scenes.forEach((s, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip';
    b.setAttribute('role', 'tab');
    b.textContent = s.title;
    b.addEventListener('click', () => selectScene(i));
    b.addEventListener('keydown', (e) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (!step) return;
      e.preventDefault();
      const n = (i + step + S.scenes.length) % S.scenes.length;
      selectScene(n);
      sceneList.children[n].focus();
    });
    sceneList.append(b);
  });
  function renderFrame() {
    const s = S.scenes[player.scene];
    const f = s.frames[player.frame];
    const img = $('frame');
    img.src = f.src;
    img.width = f.w;
    img.height = f.h;
    img.alt = `${s.title}, step ${player.frame + 1}: ${f.caption.split('\n')[0]}`;
    $('caption').textContent = f.caption;
    scrub.value = player.frame;
    $('step').textContent = `${player.frame + 1} / ${s.frames.length}`;
  }
  function stop() {
    clearInterval(player.timer);
    player.timer = null;
    $('play').setAttribute('aria-pressed', 'false');
    $('play').setAttribute('aria-label', 'Play');
  }
  function play() {
    const n = S.scenes[player.scene].frames.length;
    if (player.frame >= n - 1) { player.frame = 0; renderFrame(); }
    $('play').setAttribute('aria-pressed', 'true');
    $('play').setAttribute('aria-label', 'Pause');
    player.timer = setInterval(() => {
      if (player.frame >= S.scenes[player.scene].frames.length - 1) return stop();
      player.frame += 1;
      renderFrame();
    }, 2400);
  }
  function selectScene(i) {
    stop();
    player.scene = i;
    player.frame = 0;
    [...sceneList.children].forEach((b, j) => {
      b.setAttribute('aria-selected', String(j === i));
      b.tabIndex = j === i ? 0 : -1;
    });
    const s = S.scenes[i];
    scrub.max = s.frames.length - 1;
    $('aside').textContent = ASIDES[s.key] || '';
    for (const f of s.frames) { const im = new Image(); im.src = f.src; }
    renderFrame();
  }
  scrub.addEventListener('input', () => { stop(); player.frame = Number(scrub.value); renderFrame(); });
  $('play').addEventListener('click', () => (player.timer ? stop() : play()));
  selectScene(0);

  // ── Current section in the bar ─────────────────────────────────────────────

  const navLinks = [...document.querySelectorAll('.bar nav a')];
  const watched = navLinks.map((a) => document.querySelector(a.getAttribute('href'))).filter(Boolean);
  const navIO = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      if (!e.isIntersecting) return;
      navLinks.forEach((a) => a.toggleAttribute('aria-current', a.getAttribute('href') === '#' + e.target.id));
      navLinks.forEach((a) => { if (a.hasAttribute('aria-current')) a.setAttribute('aria-current', 'true'); });
    });
  }, { rootMargin: '-45% 0px -50% 0px' });
  watched.forEach((s) => navIO.observe(s));

  // If the 3D module can't load (no WebGL or the CDN is blocked), say so in words
  setTimeout(() => {
    const stage = $('graph-stage');
    if (stage.dataset.ready) return;
    stage.classList.add('no-webgl');
    stage.removeAttribute('role');
    stage.textContent = 'The 3D map didn’t load here, so here is the route as a list.';
    const r = assess();
    const list = $('graph-fallback');
    list.hidden = false;
    list.replaceChildren(...r.prereqs.map((p) => {
      const li = document.createElement('li');
      li.textContent = `${p}${r.gaps.includes(p) ? ' (review first)' : ''} → ${state.topic}`;
      return li;
    }));
  }, 9000);

  // ── Start ──────────────────────────────────────────────────────────────────

  topicSelect.value = state.topic;
  buildSheet();
  drawRuler();
  setMode('college', false);
  routeQuestion();
  update();

  let resizeFrame = 0;
  addEventListener('resize', () => {
    cancelAnimationFrame(resizeFrame);
    resizeFrame = requestAnimationFrame(drawRuler);
  });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { drawRuler(); if (ST) ST.refresh(); });
})();
