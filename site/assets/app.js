// Synapse project site. The numbers and names come from data.js, which
// site/build_data.py writes from the project's own code.
(function () {
  'use strict';

  const S = window.SYNAPSE;
  const MAP = S.prerequisites;
  const TOPICS = Object.keys(MAP);
  const $ = (id) => document.getElementById(id);
  const root = document.documentElement;

  // ── Light and dark ─────────────────────────────────────────────────────────

  function syncTheme() {
    const light = root.dataset.theme === 'light';
    $('theme').setAttribute('aria-label', light ? 'Switch to dark theme' : 'Switch to light theme');
    document.querySelector('meta[name="theme-color"]').content = light ? '#f5f7fc' : '#0a0f24';
  }
  $('theme').addEventListener('click', () => {
    root.dataset.theme = root.dataset.theme === 'light' ? 'dark' : 'light';
    try { localStorage.setItem('synapse-theme', root.dataset.theme); } catch (e) { /* private mode */ }
    syncTheme();
  });
  syncTheme();

  // A row of buttons where one is chosen; arrow keys move along it
  function choices(box, names, role, state, pick) {
    const choose = (i) => {
      [...box.children].forEach((b, j) => { b.setAttribute(state, String(i === j)); b.tabIndex = i === j ? 0 : -1; });
      pick(i);
    };
    names.forEach((name, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = name;
      b.setAttribute('role', role);
      b.addEventListener('click', () => choose(i));
      b.addEventListener('keydown', (e) => {
        const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
        if (!step) return;
        e.preventDefault();
        const n = (i + step + names.length) % names.length;
        choose(n);
        box.children[n].focus();
      });
      box.append(b);
    });
    return choose;
  }

  // ── Find your gaps: scoring from assessment.py and gap_detector.py ─────────

  const TIERS = [['easy', 'Easy'], ['intermediate', 'Medium'], ['hard', 'Hard']];
  const right = { easy: [1, 1, 1, 1, 1], intermediate: [1, 1, 1, 1, 0], hard: [1, 1, 0, 0, 0] };
  let topic = 'Transformers';

  TIERS.forEach(([key, name]) => {
    const row = document.createElement('div');
    row.className = 'row';
    row.innerHTML = `<p>${name}</p>`;
    right[key].forEach((on, i) => {
      const dot = document.createElement('label');
      dot.className = 'dot';
      dot.innerHTML = `<input type="checkbox" aria-label="${name} question ${i + 1}"${on ? ' checked' : ''}><span></span>`;
      dot.firstChild.addEventListener('change', (e) => { right[key][i] = e.target.checked ? 1 : 0; check(); });
      row.append(dot);
    });
    $('grid').append(row);
  });

  function check() {
    const pts = TIERS.reduce((sum, [k]) => sum + right[k].filter(Boolean).length * S.weights[k], 0);
    const mastery = Math.trunc((pts / S.maxScore) * 100);
    const before = MAP[topic].prerequisites;
    const gaps = mastery < 50 ? before : mastery < 75 ? before.slice(0, 3) : [];
    $('pts').textContent = pts;
    $('level').textContent = S.levels[pts];
    $('before').textContent = `Before ${topic}`;
    $('prereqs').replaceChildren(...before.map((name) => {
      const li = document.createElement('li'), tag = document.createElement('span');
      const gap = gaps.includes(name);
      li.className = gap ? 'gap' : '';
      tag.textContent = gap ? 'Review' : 'Solid';
      li.append(name, tag);
      return li;
    }));
    $('says').textContent = `${pts} of 30, ${S.levels[pts]}. ${gaps.length ? 'Review ' + gaps.join(', ') : 'Nothing to review'}.`;
  }
  choices($('topics'), TOPICS, 'radio', 'aria-checked', (i) => { topic = TOPICS[i]; check(); })(TOPICS.indexOf(topic));

  // ── The animations ─────────────────────────────────────────────────────────

  // These two draw made-up weights, so the caption says so
  const NOTES = { transformer: 'example weights', neural_network: 'example weights' };
  let scene = S.scenes[0], at = 0, timer = null;
  const scrub = $('scrub');

  function show() {
    const f = scene.frames[at], img = $('frame');
    const text = f.caption.split('\n')[0].replace(/:$/, '');
    img.src = f.src; img.width = f.w; img.height = f.h;
    img.alt = `${scene.title}, step ${at + 1}: ${text}`;
    $('caption').textContent = text + (NOTES[scene.key] ? ` (${NOTES[scene.key]})` : '');
    scrub.value = at;
    $('step').textContent = `${at + 1} / ${scene.frames.length}`;
  }
  function playing(on) {
    clearInterval(timer);
    timer = on ? setInterval(() => (at < scene.frames.length - 1 ? (at += 1, show()) : playing(false)), 2000) : null;
    $('play').setAttribute('aria-pressed', String(on));
    $('play').setAttribute('aria-label', on ? 'Pause' : 'Play');
  }
  $('play').addEventListener('click', () => {
    if (!timer && at === scene.frames.length - 1) { at = 0; show(); }
    playing(!timer);
  });
  scrub.addEventListener('input', () => { playing(false); at = Number(scrub.value); show(); });
  choices($('reel-tabs'), S.scenes.map((s) => s.title), 'tab', 'aria-selected', (i) => {
    playing(false);
    scene = S.scenes[i];
    // open on a full picture, not the blank first step
    at = Math.floor(scene.frames.length * 0.6);
    scrub.max = scene.frames.length - 1;
    show();
  })(0);

  // ── Copy ───────────────────────────────────────────────────────────────────

  $('copy').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText($('cmd').textContent);
      $('copy').textContent = 'Copied';
      setTimeout(() => { $('copy').textContent = 'Copy'; }, 1600);
    } catch (e) {
      getSelection().selectAllChildren($('cmd'));
    }
  });
})();
