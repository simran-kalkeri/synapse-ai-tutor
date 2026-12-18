// Synapse project site. The numbers and names come from data.js, which
// site/build_data.py writes from the project's own code.
(function () {
  'use strict';

  const S = window.SYNAPSE;
  const MAP = S.prerequisites;
  const TOPICS = Object.keys(MAP);
  const $ = (id) => document.getElementById(id);
  const root = document.documentElement;
  const still = matchMedia('(prefers-reduced-motion: reduce)');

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
    readInks();
    draw();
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

  // ── The concept map ────────────────────────────────────────────────────────

  const canvas = $('map'), ctx = canvas.getContext('2d');
  const nodes = S.graph3d.nodes, edges = S.graph3d.edges;
  const near = nodes.map(() => new Set());
  edges.forEach(([a, b]) => { near[a].add(b); near[b].add(a); });
  const idle = [$('map-name').textContent, $('map-note').textContent];
  // look at it from its widest side, and sway a little around that
  const wide = [...Array(60).keys()].map((i) => (i * Math.PI) / 60).map((t) => {
    const xs = nodes.map(({ p }) => p[0] * Math.cos(t) + p[2] * Math.sin(t));
    return [Math.max(...xs) - Math.min(...xs), t];
  }).sort((a, b) => b[0] - a[0])[0][1];
  const SWAY = 0.22;
  let W = 0, H = 0, turn = wide, hover = -1, ink = {}, spots = [], visible = true, last = 0, clock = 0;

  function readInks() {
    const css = getComputedStyle(root);
    for (const k of ['ink', 'ink-2', 'line', 'card']) ink[k] = css.getPropertyValue('--' + k).trim();
  }
  function size() {
    const r = canvas.getBoundingClientRect(), d = Math.min(devicePixelRatio || 1, 2);
    W = r.width; H = r.height;
    canvas.width = W * d; canvas.height = H * d;
    ctx.setTransform(d, 0, 0, d, 0, 0);
    draw();
  }
  function draw() {
    if (!W) return;
    ctx.clearRect(0, 0, W, H);
    const c = Math.cos(turn), s = Math.sin(turn);
    const flat = nodes.map(({ p: [x, y, z] }) => [x * c + z * s, -y, z * c - x * s]);
    const fit = (k, room) => {
      const v = flat.map((p) => p[k]), lo = Math.min(...v), hi = Math.max(...v);
      return (n) => room / 2 + ((n - (lo + hi) / 2) / (hi - lo)) * (room - 2 * Math.max(26, room * 0.07));
    };
    const fx = fit(0, W), fy = fit(1, H);
    spots = flat.map(([x, y, z]) => [fx(x), fy(y), z]);
    const lit = (i) => hover < 0 || i === hover || near[hover].has(i);

    ctx.lineWidth = 1;
    edges.forEach(([a, b]) => {
      const on = hover >= 0 && (a === hover || b === hover);
      ctx.globalAlpha = on ? 1 : hover < 0 ? 0.32 : 0.1;
      ctx.strokeStyle = on ? ink.line : ink['ink-2'];
      ctx.beginPath(); ctx.moveTo(spots[a][0], spots[a][1]); ctx.lineTo(spots[b][0], spots[b][1]); ctx.stroke();
    });
    nodes.forEach((n, i) => {
      ctx.globalAlpha = lit(i) ? 1 : 0.25;
      ctx.fillStyle = n.topic || i === hover ? ink.ink : ink.line;
      ctx.beginPath(); ctx.arc(spots[i][0], spots[i][1], (n.topic ? 6 : 3.4) + spots[i][2], 0, 7); ctx.fill();
    });

    // names: the ten topics, or whatever the pointed-at concept connects to
    const small = W < 420;
    const named = nodes.map((n, i) => i).filter((i) => (hover < 0 ? nodes[i].topic : lit(i)))
      .sort((a, b) => (b === hover) - (a === hover) || nodes[b].topic - nodes[a].topic || spots[b][2] - spots[a][2]);
    const taken = [];
    ctx.textAlign = 'center';
    ctx.lineJoin = 'round';
    named.forEach((i) => {
      const n = nodes[i];
      ctx.font = `${n.topic || i === hover ? 640 : 500} ${small ? 12 : 14}px "Bricolage Grotesque", system-ui, sans-serif`;
      const w = ctx.measureText(n.id).width, h = small ? 14 : 17;
      const x = Math.max(w / 2 + 8, Math.min(W - w / 2 - 8, spots[i][0]));
      const y = spots[i][1] < 26 ? spots[i][1] + 22 : spots[i][1] - 11;
      if (taken.some((t) => Math.abs(t[0] - x) < (t[2] + w) / 2 + 6 && Math.abs(t[1] - y) < h)) return;
      taken.push([x, y, w]);
      ctx.globalAlpha = 1;
      ctx.lineWidth = 4; ctx.strokeStyle = ink.card; ctx.strokeText(n.id, x, y);
      ctx.fillStyle = ink.ink; ctx.fillText(n.id, x, y);
    });
    ctx.globalAlpha = 1;
  }
  function point(e) {
    const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    let best = -1, d = 26;
    spots.forEach((p, i) => { const q = Math.hypot(p[0] - x, p[1] - y); if (q < d) { d = q; best = i; } });
    if (best === hover) return;
    hover = best;
    const n = hover < 0 ? 0 : near[hover].size;
    $('map-name').textContent = hover < 0 ? idle[0] : nodes[hover].id;
    $('map-note').textContent = hover < 0 ? idle[1] : `Connects to ${n} ${n === 1 ? 'concept' : 'concepts'}`;
    draw();
  }
  canvas.addEventListener('pointermove', point);
  canvas.addEventListener('pointerdown', point);
  canvas.addEventListener('pointerleave', () => point({ clientX: -999, clientY: -999 }));
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe(canvas);
  new ResizeObserver(size).observe(canvas);
  function spin(now) {
    if (visible && hover < 0 && !still.matches) { clock += Math.min(now - last, 50); turn = wide + SWAY * Math.sin(clock / 5200); draw(); }
    last = now;
    requestAnimationFrame(spin);
  }
  readInks();
  size();
  if (document.fonts) document.fonts.ready.then(draw);
  requestAnimationFrame(spin);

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
