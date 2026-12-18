// Synapse project site. The scoring and gap rules mirror
// synapse_ai_tutor/backend/assessment.py (calculate_score, get_level_from_raw)
// and synapse_ai_tutor/backend/gap_detector.py (detect_knowledge_gaps).
(function () {
  'use strict';
  const S = window.SYNAPSE;
  const MAP = S.prerequisites;
  const TOPICS = Object.keys(MAP);
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };

  // ---- Theme ------------------------------------------------------------------

  const themeBtn = $('theme');
  const syncTheme = () => {
    const dark = document.documentElement.dataset.theme !== 'light';
    themeBtn.setAttribute('aria-label', dark ? 'Switch to light theme' : 'Switch to dark theme');
    document.querySelector('meta[name="theme-color"]').content = dark ? '#0c1311' : '#f6f7f2';
  };
  themeBtn.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
    document.documentElement.dataset.theme = next;
    localStorage.setItem('synapse-theme', next);
    syncTheme();
  });
  syncTheme();

  document.querySelectorAll('[data-k]').forEach((n) => {
    const v = S.graph[n.dataset.k];
    if (v != null) n.textContent = v;
  });

  // ---- The diagnostic ------------------------------------------------------------

  const TIERS = [
    { key: 'easy', name: 'Easy' },
    { key: 'intermediate', name: 'Medium' },
    { key: 'hard', name: 'Hard' },
  ];
  // A middling sheet to start from: 19 of 30, which flags three prerequisites.
  const state = {
    topic: 'Transformers',
    right: { easy: [1, 1, 1, 1, 1], intermediate: [1, 1, 1, 1, 0], hard: [1, 1, 0, 0, 0] },
  };
  const asked = new URLSearchParams(location.search).get('topic');
  if (asked && MAP[asked]) state.topic = asked;

  const score = () =>
    TIERS.reduce((sum, t) => sum + state.right[t.key].filter(Boolean).length * S.weights[t.key], 0);

  // detect_knowledge_gaps() for a learner tested on this topic only. Related
  // topics that haven't been assessed never count as gaps.
  function detectGaps(topic, mastery) {
    const prereqs = MAP[topic].prerequisites;
    const gaps = mastery < 50 ? prereqs.slice() : mastery < 75 ? prereqs.slice(0, 3) : [];
    let severity, advice;
    if (gaps.length >= 4) {
      severity = 'high';
      advice = `Consider reviewing foundational concepts before diving deep into ${topic}.`;
    } else if (gaps.length >= 2) {
      severity = 'medium';
      advice = `You have some gaps in prerequisites for ${topic}. Focus on strengthening these areas.`;
    } else {
      severity = 'low';
      advice = `You're well-prepared for ${topic}! Keep building on your strengths.`;
    }
    return { gaps, severity, advice };
  }

  const TICK = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10.5 L8.5 15 L16 5" /></svg>';

  function buildSheet() {
    for (const t of TIERS) {
      const row = el('div', 'row');
      const name = el('span', 'row-name');
      const pts = S.weights[t.key];
      name.innerHTML = `<b>${t.name}</b> ${pts} pt${pts === 1 ? '' : 's'}`;
      const boxes = el('div', 'boxes');
      state.right[t.key].forEach((on, i) => {
        const b = el('label', 'box');
        const input = el('input');
        input.type = 'checkbox';
        input.checked = !!on;
        input.setAttribute('aria-label', `${t.name} question ${i + 1} answered right`);
        input.addEventListener('change', () => {
          state.right[t.key][i] = input.checked ? 1 : 0;
          update(false);
        });
        b.append(input, el('span'));
        b.insertAdjacentHTML('beforeend', TICK);
        boxes.append(b);
      });
      row.append(name, boxes);
      $('rows').append(row);
    }
  }

  function buildTopicPicker() {
    const sel = $('topic');
    for (const t of TOPICS) {
      const o = el('option', null, t);
      o.value = t;
      sel.append(o);
    }
    sel.value = state.topic;
    sel.addEventListener('change', () => setTopic(sel.value));
  }

  function setTopic(t) {
    if (!MAP[t]) return;
    state.topic = t;
    $('topic').value = t;
    const url = new URL(location.href);
    url.searchParams.set('topic', t);
    history.replaceState(null, '', url);
    drawMap();
    update(true);
  }

  function topicButton(name, cls) {
    if (!MAP[name] || name === state.topic) return el('span', cls, name);
    const b = el('button', `link-btn ${cls || ''}`.trim(), name);
    b.type = 'button';
    b.addEventListener('click', () => setTopic(name));
    return b;
  }

  function drawMap() {
    const d = MAP[state.topic];
    $('topic-name').textContent = state.topic;
    $('pre').replaceChildren(...d.prerequisites.map((p) => {
      const li = el('li');
      li.append(topicButton(p, 'hl'));
      return li;
    }));
    $('key').replaceChildren(...d.key_concepts.map((k) => el('li', null, k)));
    const rel = $('related');
    rel.replaceChildren();
    if (d.related_topics.length) {
      rel.append('Related: ');
      d.related_topics.forEach((r, i) => {
        if (i) rel.append(i === d.related_topics.length - 1 ? ' and ' : ', ');
        rel.append(topicButton(r));
      });
    }
  }

  function update(fresh) {
    const pts = score();
    const level = S.levels[pts];
    const mastery = Math.trunc((pts / S.maxScore) * 100);
    const { gaps, severity, advice } = detectGaps(state.topic, mastery);

    $('pts').textContent = pts;
    $('lvl').innerHTML = `<b>${level}</b>, mastery ${mastery}%`;
    $('pin').style.left = `${(pts / S.maxScore) * 100}%`;
    const band = level === 'Beginner' ? 0 : level === 'Intermediate' ? 1 : 2;
    document.querySelectorAll('.scale i').forEach((n, i) => n.classList.toggle('on', i === band));

    const marks = [...$('pre').querySelectorAll('.hl')];
    if (fresh) {
      marks.forEach((n) => n.classList.remove('on'));
      void $('pre').offsetWidth; // restart the sweep for a new topic
    }
    marks.forEach((n) => n.classList.toggle('on', gaps.includes(n.textContent)));

    const v = $('verdict');
    v.replaceChildren();
    if (gaps.length) {
      v.append(`${gaps.length} of ${MAP[state.topic].prerequisites.length} prerequisites flagged, `,
        el('b', null, `${severity} severity`), `. The app says: “${advice}”`);
    } else {
      v.append('Nothing flagged. The app says: ', el('b', null, `“${advice}”`));
    }
    drawWires(gaps);
  }

  function drawWires(gaps) {
    const svg = $('wires');
    if (getComputedStyle(svg).display === 'none') return;
    const box = $('map').getBoundingClientRect();
    const t = $('topic-name').getBoundingClientRect();
    const tl = t.left - box.left, tr = t.right - box.left, ty = t.top - box.top + t.height / 2;
    const out = [];
    for (const li of $('pre').children) {
      const r = li.getBoundingClientRect();
      const x = r.right - box.left + 8, y = r.top - box.top + r.height / 2, mx = (x + tl) / 2;
      out.push(`<path${gaps.includes(li.textContent) ? ' class="hot"' : ''} d="M${x} ${y} C${mx} ${y} ${mx} ${ty} ${tl} ${ty}"/>`);
    }
    for (const li of $('key').children) {
      const r = li.getBoundingClientRect();
      const x = r.left - box.left - 8, y = r.top - box.top + r.height / 2, mx = (tr + x) / 2;
      out.push(`<path d="M${tr} ${ty} C${mx} ${ty} ${mx} ${y} ${x} ${y}"/>`);
    }
    svg.setAttribute('viewBox', `0 0 ${box.width} ${box.height}`);
    svg.innerHTML = out.join('');
  }

  // ---- Tabs (explain modes and stages) -------------------------------------------

  function tabs(list, onSelect) {
    const buttons = [...list.querySelectorAll('[role="tab"]')];
    const select = (i, focus) => {
      buttons.forEach((b, j) => {
        b.setAttribute('aria-selected', String(i === j));
        b.tabIndex = i === j ? 0 : -1;
      });
      if (focus) buttons[i].focus();
      onSelect(i);
    };
    buttons.forEach((b, i) => {
      b.addEventListener('click', () => select(i));
      b.addEventListener('keydown', (e) => {
        const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
        if (!step) return;
        e.preventDefault();
        select((i + step + buttons.length) % buttons.length, true);
      });
    });
    select(0);
  }

  const MODE_NAMES = {
    eli5: 'Like I’m five', high_school: 'High school', college: 'College',
    researcher: 'Researcher', exam: 'Exam prep', interview: 'Interview prep',
  };
  const modeKeys = Object.keys(S.modes);
  const modeTabs = $('mode-tabs');
  for (const k of modeKeys) {
    const b = el('button', null, MODE_NAMES[k] || k);
    b.type = 'button';
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-controls', 'mode-panel');
    modeTabs.append(b);
  }
  tabs(modeTabs, (i) => {
    const k = modeKeys[i];
    $('mode-key').textContent = `explain_mode = "${k}"`;
    $('mode-text').textContent = S.modes[k];
  });

  const stageList = document.querySelector('.stage-tabs');
  const panels = [...document.querySelectorAll('.stage-panel')];
  tabs(stageList, (i) => panels.forEach((p, j) => { p.hidden = i !== j; }));

  // ---- Visual Engine player --------------------------------------------------------

  const ASIDES = {
    transformer: 'attention weights here are random, seeded so they repeat',
    neural_network: 'the weights are random too: it shows the flow, not a trained model',
    rag_pipeline: 'the scatter is a 2-D sketch of a 1024-D space',
    recursion: 'the deepest call returns first',
    binary_search: 'the search space halves every step',
    linked_list: 'three pointers do all the work',
  };
  const player = { scene: 0, frame: 0, timer: null };

  const sceneList = $('scenes');
  S.scenes.forEach((s) => {
    const b = el('button', null, s.title);
    b.type = 'button';
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-controls', 'player');
    sceneList.append(b);
  });

  function render() {
    const s = S.scenes[player.scene];
    const f = s.frames[player.frame];
    const img = $('frame');
    img.src = f.src;
    img.width = f.w;
    img.height = f.h;
    img.alt = `${s.title}, step ${player.frame + 1}: ${f.caption.split('\n')[0]}`;
    $('step').textContent = `Step ${player.frame + 1} of ${s.frames.length}`;
    $('caption').textContent = f.caption;
    $('prev').disabled = player.frame === 0;
    $('next').disabled = player.frame === s.frames.length - 1;
  }
  const go = (d) => {
    const n = S.scenes[player.scene].frames.length;
    player.frame = Math.max(0, Math.min(n - 1, player.frame + d));
    render();
  };
  function stop() {
    clearInterval(player.timer);
    player.timer = null;
    $('play').textContent = 'Play';
    $('play').setAttribute('aria-pressed', 'false');
  }
  function play() {
    if (player.frame >= S.scenes[player.scene].frames.length - 1) { player.frame = 0; render(); }
    $('play').textContent = 'Pause';
    $('play').setAttribute('aria-pressed', 'true');
    player.timer = setInterval(() => {
      if (player.frame >= S.scenes[player.scene].frames.length - 1) return stop();
      go(1);
    }, 2600);
  }
  tabs(sceneList, (i) => {
    stop();
    player.scene = i;
    player.frame = 0;
    const s = S.scenes[i];
    $('aside').textContent = ASIDES[s.key] || '';
    for (const f of s.frames) { const im = new Image(); im.src = f.src; }
    render();
  });
  $('prev').addEventListener('click', () => { stop(); go(-1); });
  $('next').addEventListener('click', () => { stop(); go(1); });
  $('play').addEventListener('click', () => (player.timer ? stop() : play()));

  // ---- Start ------------------------------------------------------------------------

  buildTopicPicker();
  buildSheet();
  drawMap();
  update(true);

  let raf = 0;
  const redraw = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => update(false)); };
  addEventListener('resize', redraw);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(redraw);
})();
