// Synapse project site. The scoring and gap rules below mirror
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

  // ---- The diagnostic ------------------------------------------------------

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

  function score() {
    let pts = 0;
    for (const t of TIERS) pts += state.right[t.key].filter(Boolean).length * S.weights[t.key];
    return pts;
  }

  // detect_knowledge_gaps(), for a learner tested on this topic only. Related
  // topics that haven't been assessed are never treated as gaps.
  function detectGaps(topic, mastery) {
    const prereqs = MAP[topic].prerequisites;
    let gaps = [];
    if (mastery < 50) gaps = prereqs.slice();
    else if (mastery < 75) gaps = prereqs.slice(0, 3);
    let severity, recommendation;
    if (gaps.length >= 4) {
      severity = 'high';
      recommendation = `Consider reviewing foundational concepts before diving deep into ${topic}.`;
    } else if (gaps.length >= 2) {
      severity = 'medium';
      recommendation = `You have some gaps in prerequisites for ${topic}. Focus on strengthening these areas.`;
    } else {
      severity = 'low';
      recommendation = `You're well-prepared for ${topic}! Keep building on your strengths.`;
    }
    return { gaps, severity, recommendation };
  }

  const TICK = '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M6 17 L13 24 L27 6" /></svg>';

  function buildSheet() {
    const rows = $('rows');
    for (const t of TIERS) {
      const fs = el('div', 'row');
      fs.setAttribute('role', 'group');
      fs.setAttribute('aria-labelledby', `tier-${t.key}`);
      const lg = el('div');
      const name = el('span', 'row-name', t.name);
      name.id = `tier-${t.key}`;
      const pts = S.weights[t.key];
      lg.append(name, el('span', 'row-pts', `${pts} ${pts === 1 ? 'point' : 'points'} each`));
      const boxes = el('div', 'boxes');
      state.right[t.key].forEach((on, i) => {
        const b = el('label', 'box');
        const input = el('input');
        input.type = 'checkbox';
        input.checked = !!on;
        input.setAttribute('aria-label', `${t.name} question ${i + 1} right`);
        input.addEventListener('change', () => {
          state.right[t.key][i] = input.checked ? 1 : 0;
          update(false);
        });
        b.append(input, el('span'));
        b.insertAdjacentHTML('beforeend', TICK);
        boxes.append(b);
      });
      fs.append(lg, boxes);
      rows.append(fs);
    }
  }

  function buildTopics() {
    const wrap = $('topics');
    for (const t of TOPICS) {
      const b = el('button', null, t);
      b.type = 'button';
      b.dataset.topic = t;
      b.addEventListener('click', () => setTopic(t));
      wrap.append(b);
    }
  }

  function setTopic(t) {
    if (!MAP[t]) return;
    state.topic = t;
    const url = new URL(location.href);
    url.searchParams.set('topic', t);
    history.replaceState(null, '', url);
    drawMap();
    update(true);
  }

  function topicLink(name) {
    if (!MAP[name] || name === state.topic) return el('span', 'hl', name);
    const b = el('button', 'link hl', name);
    b.type = 'button';
    b.title = `Show ${name}`;
    b.addEventListener('click', () => setTopic(name));
    return b;
  }

  function drawMap() {
    const d = MAP[state.topic];
    for (const b of $('topics').children) b.setAttribute('aria-pressed', String(b.dataset.topic === state.topic));
    $('topic-name').textContent = state.topic;

    const pre = $('pre');
    pre.replaceChildren();
    for (const p of d.prerequisites) {
      const li = el('li');
      li.append(topicLink(p));
      pre.append(li);
    }
    const key = $('key');
    key.replaceChildren(...d.key_concepts.map((k) => el('li', null, k)));

    const rel = $('related');
    rel.replaceChildren();
    if (d.related_topics.length) {
      rel.append('Related: ');
      d.related_topics.forEach((r, i) => {
        if (i) rel.append(i === d.related_topics.length - 1 ? ' and ' : ', ');
        const b = el('button', 'link', r);
        b.type = 'button';
        b.addEventListener('click', () => setTopic(r));
        rel.append(b);
      });
    }
  }

  function update(fresh) {
    const pts = score();
    const level = S.levels[pts];
    const mastery = Math.trunc((pts / S.maxScore) * 100);
    const { gaps, severity, recommendation } = detectGaps(state.topic, mastery);

    $('tally-line').innerHTML =
      `<strong>${pts}</strong> of ${S.maxScore} points. Level: <strong>${level}</strong>. Mastery ${mastery}%.`;
    $('pin').style.left = `${(pts / S.maxScore) * 100}%`;
    const bands = document.querySelectorAll('.band');
    const idx = level === 'Beginner' ? 0 : level === 'Intermediate' ? 1 : 2;
    bands.forEach((b, i) => b.classList.toggle('on', i === idx));

    const items = [...$('pre').querySelectorAll('.hl')];
    if (fresh) {
      items.forEach((n) => n.classList.remove('on'));
      void $('pre').offsetWidth; // restart the sweep on a new topic
    }
    items.forEach((n) => n.classList.toggle('on', gaps.includes(n.textContent)));

    const v = $('verdict');
    if (gaps.length) {
      const n = gaps.length;
      v.innerHTML = '';
      v.append(
        `With ${mastery}% mastery of ${state.topic}, Synapse highlights `,
        el('strong', null, `${n} of the ${MAP[state.topic].prerequisites.length} prerequisites`),
        ` to review first (gap severity: ${severity}). Its advice: “${recommendation}”`,
      );
    } else {
      v.innerHTML = '';
      v.append(`At ${mastery}% mastery nothing is flagged. Its advice: “${recommendation}”`);
    }
    drawWires(gaps);
  }

  function drawWires(gaps) {
    const svg = $('wires');
    if (getComputedStyle(svg).display === 'none') return;
    const box = $('map').getBoundingClientRect();
    const t = $('topic-name').getBoundingClientRect();
    const tl = t.left - box.left, tr = t.right - box.left, ty = t.top - box.top + t.height / 2;
    const paths = [];
    for (const li of $('pre').children) {
      const r = li.getBoundingClientRect();
      const x = r.right - box.left + 8, y = r.top - box.top + r.height / 2;
      const mx = (x + tl) / 2;
      const hot = gaps.includes(li.textContent) ? ' class="hot"' : '';
      paths.push(`<path${hot} d="M${x} ${y} C${mx} ${y} ${mx} ${ty} ${tl} ${ty}" />`);
    }
    for (const li of $('key').children) {
      const r = li.getBoundingClientRect();
      const x = r.left - box.left - 8, y = r.top - box.top + r.height / 2;
      const mx = (tr + x) / 2;
      paths.push(`<path d="M${tr} ${ty} C${mx} ${ty} ${mx} ${y} ${x} ${y}" />`);
    }
    svg.setAttribute('viewBox', `0 0 ${box.width} ${box.height}`);
    svg.innerHTML = paths.join('');
  }

  // ---- Visual Engine player -------------------------------------------------

  const NOTES = {
    transformer: 'the attention weights are random, seeded so they repeat',
    binary_search: 'watch the search space halve each step',
    linked_list: 'three pointers do all the work: prev, curr, next',
  };
  const player = { scene: 0, frame: 0, timer: null };

  function buildPlayer() {
    const tabs = $('scenes');
    S.scenes.forEach((s, i) => {
      const b = el('button', null, s.title);
      b.type = 'button';
      b.setAttribute('role', 'tab');
      b.id = `tab-${s.key}`;
      b.setAttribute('aria-controls', 'player');
      b.addEventListener('click', () => showScene(i));
      b.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          e.preventDefault();
          const n = (i + (e.key === 'ArrowRight' ? 1 : -1) + S.scenes.length) % S.scenes.length;
          showScene(n);
          tabs.children[n].focus();
        }
      });
      tabs.append(b);
    });
    $('prev').addEventListener('click', () => { stop(); go(-1); });
    $('next').addEventListener('click', () => { stop(); go(1); });
    $('play').addEventListener('click', () => (player.timer ? stop() : play()));
    showScene(0);
  }

  function showScene(i) {
    stop();
    player.scene = i;
    player.frame = 0;
    [...$('scenes').children].forEach((b, j) => {
      b.setAttribute('aria-selected', String(i === j));
      b.tabIndex = i === j ? 0 : -1;
    });
    const s = S.scenes[i];
    $('vis-note').textContent = NOTES[s.key] || '';
    for (const f of s.frames) { const im = new Image(); im.src = f.src; }
    render();
  }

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

  function go(d) {
    const n = S.scenes[player.scene].frames.length;
    player.frame = Math.max(0, Math.min(n - 1, player.frame + d));
    render();
  }

  function play() {
    const n = S.scenes[player.scene].frames.length;
    if (player.frame >= n - 1) { player.frame = 0; render(); }
    $('play').textContent = 'Pause';
    $('play').setAttribute('aria-pressed', 'true');
    player.timer = setInterval(() => {
      if (player.frame >= S.scenes[player.scene].frames.length - 1) return stop();
      go(1);
    }, 2600);
  }

  function stop() {
    clearInterval(player.timer);
    player.timer = null;
    $('play').textContent = 'Play';
    $('play').setAttribute('aria-pressed', 'false');
  }

  // ---- Start ----------------------------------------------------------------

  const asked = new URLSearchParams(location.search).get('topic');
  if (asked && MAP[asked]) state.topic = asked;

  buildTopics();
  buildSheet();
  drawMap();
  update(true);
  buildPlayer();

  let raf = 0;
  const redraw = () => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => update(false));
  };
  addEventListener('resize', redraw);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(redraw);
})();
