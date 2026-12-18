// The map behind the whole page: Synapse's real knowledge graph (83 concepts,
// 120 directed links, laid out once by site/build_data.py), drawn as a star
// chart. Scenes on the page move the camera and change what is lit.
// Technique after threeui's WebGL pieces (MIT): one renderer, a DPR-capped
// canvas, and a render loop that sleeps when nothing is changing.
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.min.js';

const S = window.SYNAPSE;
const canvas = document.getElementById('sky');
const labelsBox = document.getElementById('sky-labels');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const gsap = window.gsap;

const nodes = S.graph3d.nodes;
const edges = S.graph3d.edges;
const N = nodes.length;
const indexOf = new Map(nodes.map((n, i) => [n.id, i]));

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
} catch (e) {
  document.documentElement.classList.add('no-sky');
}

if (renderer) {
  const DPR = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(DPR);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 1, 0.05, 60);

  // ── Positions: base layout, and a spread around a focus for close-ups ────
  const centre = new THREE.Vector3();
  nodes.forEach((n) => centre.add(new THREE.Vector3(...n.p)));
  centre.divideScalar(N);
  let maxR = 0;
  nodes.forEach((n) => { maxR = Math.max(maxR, new THREE.Vector3(...n.p).sub(centre).length()); });
  const B = nodes.map((n) => new THREE.Vector3(...n.p).sub(centre).multiplyScalar(1.6 / maxR));
  const P = B.map((v) => v.clone());

  function layoutFor(focus) {
    if (focus == null) return B.map((v) => v.clone());
    const t = B[focus];
    const R = Math.max(...B.map((v) => v.distanceTo(t)));
    return B.map((v) => {
      const d = v.distanceTo(t);
      if (!d) return new THREE.Vector3();
      return v.clone().sub(t).multiplyScalar((R * Math.pow(d / R, 0.55) / d) * (1.6 / R));
    });
  }

  // ── Colours ──────────────────────────────────────────────────────────────
  const THEMES = {
    dark: { bg: '#070b1c', star: '#f1f4ff', normal: '#8f9cc4', faint: '#5b6690', topic: '#c9d3f5', ember: '#ff9a62', mint: '#7fe0c4', line: '#8fa8ff' },
    light: { bg: '#eef1f8', star: '#0d1530', normal: '#56618a', faint: '#9ba4c1', topic: '#1f2a4d', ember: '#d4561c', mint: '#0f9169', line: '#3150c8' },
  };
  let COL = {};
  function readTheme() {
    const name = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
    COL = { light: name === 'light' };
    for (const [k, v] of Object.entries(THEMES[name])) COL[k] = new THREE.Color(v);
  }
  readTheme();
  // Fade a colour toward "nothing": black at night (glow adds up), the paper by day
  const mix = (c, k, out = new THREE.Color()) => (COL.light ? out.copy(COL.bg).lerp(c, k) : out.copy(c).multiplyScalar(k));

  // ── Stars (concepts) ─────────────────────────────────────────────────────
  const starGeo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(new Float32Array(N * 3), 3);
  const colAttr = new THREE.BufferAttribute(new Float32Array(N * 3), 3);
  const sizeAttr = new THREE.BufferAttribute(new Float32Array(N), 1);
  starGeo.setAttribute('position', posAttr);
  starGeo.setAttribute('color', colAttr);
  starGeo.setAttribute('size', sizeAttr);
  const starMat = new THREE.ShaderMaterial({
    uniforms: { uScale: { value: 1 }, uLight: { value: 0 } },
    vertexShader: `
      attribute float size; attribute vec3 color; varying vec3 vColor;
      uniform float uScale;
      void main() {
        vColor = color;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = size * uScale / -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      varying vec3 vColor;
      uniform float uLight;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        if (d > 1.0) discard;
        float core = smoothstep(0.34, 0.12, d);
        float halo = pow(1.0 - d, 3.0) * 0.45;
        if (uLight > 0.5) gl_FragColor = vec4(vColor, clamp(core + halo * 0.5, 0.0, 1.0));
        else gl_FragColor = vec4(vColor * (core + halo), core + halo);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  scene.add(new THREE.Points(starGeo, starMat));

  // ── Links ────────────────────────────────────────────────────────────────
  const linkGeo = new THREE.BufferGeometry();
  const linkPos = new THREE.BufferAttribute(new Float32Array(edges.length * 6), 3);
  const linkCol = new THREE.BufferAttribute(new Float32Array(edges.length * 6), 3);
  linkGeo.setAttribute('position', linkPos);
  linkGeo.setAttribute('color', linkCol);
  const linkMat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false });
  scene.add(new THREE.LineSegments(linkGeo, linkMat));

  // Lines for a question's widened search (matched concept to each added one)
  const MAXQ = 16;
  const qGeo = new THREE.BufferGeometry();
  const qPos = new THREE.BufferAttribute(new Float32Array(MAXQ * 6), 3);
  qGeo.setAttribute('position', qPos);
  qGeo.setDrawRange(0, 0);
  const qMat = new THREE.LineBasicMaterial({ color: COL.line, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false });
  scene.add(new THREE.LineSegments(qGeo, qMat));

  // ── Pulses travelling along links ────────────────────────────────────────
  const MAXP = 48;
  const pulseGeo = new THREE.BufferGeometry();
  const pulsePos = new THREE.BufferAttribute(new Float32Array(MAXP * 3), 3);
  const pulseCol = new THREE.BufferAttribute(new Float32Array(MAXP * 3), 3);
  const pulseSize = new THREE.BufferAttribute(new Float32Array(MAXP), 1);
  pulseGeo.setAttribute('position', pulsePos);
  pulseGeo.setAttribute('color', pulseCol);
  pulseGeo.setAttribute('size', pulseSize);
  pulseGeo.setDrawRange(0, 0);
  scene.add(new THREE.Points(pulseGeo, starMat));
  let pulses = [];  // {a, b, colour, offset}
  const pulseTmp = new THREE.Color();

  // ── Faint background stars, for depth ────────────────────────────────────
  let recolorBg = () => {};
  {
    const n = 520, pos = new Float32Array(n * 3), col = new Float32Array(n * 3), size = new Float32Array(n), bgK = new Float32Array(n);
    let s = 1234567;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < n; i++) {
      const r = 6 + rnd() * 10, th = rnd() * Math.PI * 2, ph = Math.acos(2 * rnd() - 1);
      pos.set([r * Math.sin(ph) * Math.cos(th), r * Math.sin(ph) * Math.sin(th), r * Math.cos(ph)], i * 3);
      bgK[i] = 0.22 + rnd() * 0.3;
      size[i] = 7 + rnd() * 9;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const bgColAttr = new THREE.BufferAttribute(col, 3);
    g.setAttribute('color', bgColAttr);
    const tmp = new THREE.Color();
    recolorBg = () => {
      for (let i = 0; i < n; i++) {
        if (COL.light) mix(COL.normal, bgK[i] * 0.7, tmp);
        else tmp.setRGB(bgK[i] * 0.8, bgK[i] * 0.85, bgK[i]);
        bgColAttr.setXYZ(i, tmp.r, tmp.g, tmp.b);
      }
      bgColAttr.needsUpdate = true;
    };
    g.setAttribute('size', new THREE.BufferAttribute(size, 1));
    scene.add(new THREE.Points(g, starMat));
  }

  // ── What is lit ──────────────────────────────────────────────────────────
  const view = {
    scene: 'hero',
    check: { topic: 'Transformers', prereqs: [], gaps: [], keys: [] },
    ask: { matched: [], expansion: [] },
  };
  const cur = { col: Array.from({ length: N }, () => COL.normal.clone()), size: new Float32Array(N).fill(20) };
  const tgt = { col: Array.from({ length: N }, () => COL.normal.clone()), size: new Float32Array(N).fill(20) };
  const linkTgt = Array.from({ length: edges.length }, () => new THREE.Color());
  const linkCur = Array.from({ length: edges.length }, () => new THREE.Color());
  let labelNames = [];
  let labelKind = {};
  let dim = 0;

  function plan() {
    const sc = view.scene;
    const roles = new Array(N).fill('normal');
    labelKind = {};
    pulses = [];
    let focus = null;
    if (sc === 'check') {
      const c = view.check;
      focus = indexOf.get(c.topic);
      roles[focus] = 'focus';
      labelKind[c.topic] = 'focus';
      c.prereqs.forEach((p) => {
        const i = indexOf.get(p); if (i == null) return;
        const gap = c.gaps.includes(p);
        roles[i] = gap ? 'gap' : 'known';
        labelKind[p] = gap ? 'gap' : 'known';
        for (let k = 0; k < 2; k++) pulses.push({ a: i, b: focus, colour: gap ? COL.ember : COL.mint, offset: k / 2 + (i % 7) / 13 });
      });
      c.keys.forEach((k) => { const i = indexOf.get(k); if (i != null) roles[i] = 'key'; });
    } else if (sc === 'ask') {
      const a = view.ask;
      const m = a.matched.map((x) => indexOf.get(x)).filter((x) => x != null);
      focus = m.length ? m[0] : null;
      a.expansion.forEach((x) => {
        const i = indexOf.get(x); if (i == null) return;
        roles[i] = 'expand'; labelKind[x] = 'expand';
        m.forEach((mi, k) => pulses.push({ a: mi, b: i, colour: COL.line, offset: (i % 9) / 9 + k * 0.33 }));
      });
      m.forEach((i) => { roles[i] = 'match'; labelKind[nodes[i].id] = 'match'; });
    } else {
      nodes.forEach((n, i) => { if (n.topic) { roles[i] = 'topic'; if ((sc === 'hero' || sc === 'built') && innerWidth >= 1000) labelKind[n.id] = 'topic'; } });
    }
    dim = sc === 'visual' ? 0.9 : 0;
    const quiet = sc === 'check' || sc === 'ask';
    roles.forEach((r, i) => {
      const c = {
        focus: COL.star, gap: COL.ember, known: COL.mint, key: COL.line, match: COL.star, expand: COL.line,
        topic: COL.topic, normal: quiet ? COL.faint : COL.normal,
      }[r];
      mix(c, 1 - dim * 0.65, tgt.col[i]);
      tgt.size[i] = { focus: 78, gap: 60, known: 52, key: 34, match: 74, expand: 46, topic: 40, normal: quiet ? 15 : 20 }[r];
    });
    edges.forEach(([a, b], e) => {
      let c = COL.normal, k = quiet ? 0.12 : 0.22;
      if (sc === 'check') {
        if (roles[b] === 'focus' && (roles[a] === 'gap' || roles[a] === 'known')) { c = roles[a] === 'gap' ? COL.ember : COL.mint; k = 0.9; }
        else if (roles[a] === 'focus' && roles[b] === 'key') { c = COL.line; k = 0.55; }
      } else if (sc === 'ask' && (roles[a] === 'match' || roles[b] === 'match')) { c = COL.line; k = 0.5; }
      mix(c, Math.min(1, (COL.light ? k * 1.5 : k) * (1 - dim * 0.7)), linkTgt[e]);
    });
    labelNames = Object.keys(labelKind);
    buildLabels();
    // question lines
    if (sc === 'ask') {
      let q = 0;
      const m = view.ask.matched.map((x) => indexOf.get(x)).filter((x) => x != null);
      view.ask.expansion.forEach((x) => {
        const i = indexOf.get(x);
        if (i == null || !m.length || q >= MAXQ) return;
        qLines[q++] = [m[0], i];
      });
      qCount = q;
    } else qCount = 0;
    return focus;
  }
  let qLines = [], qCount = 0;

  // ── Camera ───────────────────────────────────────────────────────────────
  const cam = { dist: 4.4, yaw: 0.4, pitch: 0.25, shiftX: 0, shiftY: 0 };
  const user = { yaw: 0, pitch: 0 };
  const PRESETS = {
    hero: { dist: 4.2, pitch: 0.28 },
    check: { dist: 2.9, pitch: 0.18 },
    ask: { dist: 2.8, pitch: 0.12 },
    modes: { dist: 4.6, pitch: 0.35 },
    visual: { dist: 5.2, pitch: 0.42 },
    built: { dist: 4.8, pitch: 0.2 },
  };
  // Titles sit top-left and the dock along the bottom, so the map keeps the
  // middle. Only the hero, which has no dock, pushes it right. +x right, +y down.
  function shiftFor(sc) {
    const wide = innerWidth >= 1000;
    if (sc === 'hero') return wide ? { x: 0.22, y: 0 } : { x: 0, y: -0.2 };
    return wide ? { x: 0.1, y: -0.03 } : { x: 0, y: -0.08 };
  }

  let morph = null;
  function go(animate) {
    const focus = plan();
    const to = layoutFor(focus);
    const preset = PRESETS[view.scene] || PRESETS.hero;
    const sh = shiftFor(view.scene);
    // On a phone a close-up needs more room to fit its labels
    const close = innerWidth < 1000 && (view.scene === 'check' || view.scene === 'ask') ? 1.5 : 1;
    const target = { dist: preset.dist * close, pitch: preset.pitch, shiftX: sh.x, shiftY: sh.y };
    if (morph) morph.kill();
    if (!animate || !gsap || reduced.matches) {
      to.forEach((v, i) => P[i].copy(v));
      Object.assign(cam, target);
      user.yaw = 0; user.pitch = 0;
      settle();
      wake();
      return;
    }
    const from = P.map((v) => v.clone());
    const k = { v: 0 };
    morph = gsap.timeline({ onUpdate: wake });
    morph.to(k, { v: 1, duration: 1.5, ease: 'power3.inOut', onUpdate: () => P.forEach((v, i) => v.lerpVectors(from[i], to[i], k.v)) }, 0)
      .to(cam, { ...target, duration: 1.5, ease: 'power3.inOut' }, 0)
      .to(user, { yaw: 0, pitch: 0, duration: 1.2, ease: 'power2.inOut' }, 0);
  }

  // ── Resize ───────────────────────────────────────────────────────────────
  function resize() {
    const w = innerWidth, h = innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    starMat.uniforms.uScale.value = DPR * Math.min(h, 1100) / 155;
    wake();
  }
  addEventListener('resize', () => { resize(); go(false); });

  // ── Drag to turn (on the open sky, not over text) ────────────────────────
  let drag = null;
  const startDrag = (e) => { drag = { x: e.clientX, y: e.clientY }; };
  canvas.addEventListener('pointerdown', (e) => { startDrag(e); canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    user.yaw -= (e.clientX - drag.x) * 0.005;
    user.pitch = Math.max(-0.9, Math.min(0.9, user.pitch + (e.clientY - drag.y) * 0.004));
    drag = { x: e.clientX, y: e.clientY };
    wake();
  });
  const endDrag = () => { drag = null; };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  addEventListener('keydown', (e) => {
    if (e.target !== document.body || !e.altKey) return;
    const k = { ArrowLeft: [-0.2, 0], ArrowRight: [0.2, 0], ArrowUp: [0, -0.15], ArrowDown: [0, 0.15] }[e.key];
    if (!k) return;
    e.preventDefault();
    user.yaw += k[0]; user.pitch = Math.max(-0.9, Math.min(0.9, user.pitch + k[1]));
    wake();
  });

  // ── Labels ───────────────────────────────────────────────────────────────
  let labels = [];
  function buildLabels() {
    labelsBox.replaceChildren();
    labels = labelNames.map((name) => {
      const el = document.createElement('span');
      el.className = 'star-label ' + labelKind[name];
      el.textContent = name;
      labelsBox.append(el);
      return { i: indexOf.get(name), el };
    });
  }
  const proj = new THREE.Vector3();
  function positionLabels() {
    const w = innerWidth, h = innerHeight;
    const placed = [];
    const items = labels.map(({ i, el }) => {
      proj.copy(P[i]).project(camera);
      return { el, x: (proj.x * 0.5 + 0.5) * w, y: (-proj.y * 0.5 + 0.5) * h, z: proj.z };
    }).sort((a, b) => a.y - b.y);
    for (const it of items) {
      const bw = it.el.offsetWidth || 80, bh = it.el.offsetHeight || 18;
      let y = it.y;
      for (const p of placed) if (Math.abs(p.x - it.x) < (p.w + bw) / 2 + 6 && Math.abs(p.y - y) < bh + 3) y = p.y + bh + 3;
      const x = Math.max(bw / 2 + 8, Math.min(w - bw / 2 - 8, it.x));
      placed.push({ x, y, w: bw });
      it.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -170%)`;
      it.el.style.opacity = it.z < 1 ? '' : '0';
    }
  }

  // ── Frame ────────────────────────────────────────────────────────────────
  const look = new THREE.Vector3();
  let running = false, idleFrames = 0, t0 = performance.now();
  function settle() {
    tgt.col.forEach((c, i) => cur.col[i].copy(c));
    cur.size.set(tgt.size);
    linkTgt.forEach((c, e) => linkCur[e].copy(c));
  }
  function frame(now) {
    const t = (now - t0) / 1000;
    const drift = reduced.matches ? 0 : t * 0.035;
    const yaw = cam.yaw + drift + user.yaw;
    const pitch = cam.pitch + user.pitch;
    camera.position.set(
      Math.sin(yaw) * Math.cos(pitch) * cam.dist,
      Math.sin(pitch) * cam.dist,
      Math.cos(yaw) * Math.cos(pitch) * cam.dist,
    );
    camera.lookAt(look);
    const w = innerWidth, h = innerHeight;
    camera.setViewOffset(w, h, -cam.shiftX * w, -cam.shiftY * h, w, h);

    // ease colours and sizes toward their targets
    let moving = false;
    for (let i = 0; i < N; i++) {
      const c = cur.col[i], g = tgt.col[i];
      const dr = g.r - c.r, dg = g.g - c.g, db = g.b - c.b;
      if (Math.abs(dr) + Math.abs(dg) + Math.abs(db) > 0.004) { c.r += dr * 0.12; c.g += dg * 0.12; c.b += db * 0.12; moving = true; } else c.copy(g);
      const ds = tgt.size[i] - cur.size[i];
      if (Math.abs(ds) > 0.2) { cur.size[i] += ds * 0.12; moving = true; } else cur.size[i] = tgt.size[i];
      posAttr.setXYZ(i, P[i].x, P[i].y, P[i].z);
      colAttr.setXYZ(i, c.r, c.g, c.b);
      sizeAttr.setX(i, cur.size[i]);
    }
    posAttr.needsUpdate = colAttr.needsUpdate = sizeAttr.needsUpdate = true;
    edges.forEach(([a, b], e) => {
      const c = linkCur[e], g = linkTgt[e];
      c.lerp(g, 0.12);
      linkPos.setXYZ(e * 2, P[a].x, P[a].y, P[a].z);
      linkPos.setXYZ(e * 2 + 1, P[b].x, P[b].y, P[b].z);
      linkCol.setXYZ(e * 2, c.r, c.g, c.b);
      linkCol.setXYZ(e * 2 + 1, c.r, c.g, c.b);
    });
    linkPos.needsUpdate = linkCol.needsUpdate = true;
    for (let q = 0; q < qCount; q++) {
      const [a, b] = qLines[q];
      qPos.setXYZ(q * 2, P[a].x, P[a].y, P[a].z);
      qPos.setXYZ(q * 2 + 1, P[b].x, P[b].y, P[b].z);
    }
    qPos.needsUpdate = true;
    qGeo.setDrawRange(0, qCount * 2);

    // pulses
    const showPulses = !reduced.matches && pulses.length;
    const n = showPulses ? Math.min(MAXP, pulses.length) : 0;
    for (let p = 0; p < n; p++) {
      const { a, b, colour, offset } = pulses[p];
      const f = (t * 0.32 + offset) % 1;
      pulsePos.setXYZ(p, P[a].x + (P[b].x - P[a].x) * f, P[a].y + (P[b].y - P[a].y) * f, P[a].z + (P[b].z - P[a].z) * f);
      mix(colour, Math.sin(Math.PI * f), pulseTmp);
      pulseCol.setXYZ(p, pulseTmp.r, pulseTmp.g, pulseTmp.b);
      pulseSize.setX(p, 34);
    }
    pulsePos.needsUpdate = pulseCol.needsUpdate = pulseSize.needsUpdate = true;
    pulseGeo.setDrawRange(0, n);

    renderer.render(scene, camera);
    positionLabels();

    const animating = moving || drag || (morph && morph.isActive());
    const alive = !reduced.matches || animating;
    idleFrames = animating ? 0 : idleFrames + 1;
    if (!document.hidden && (alive || idleFrames < 3)) requestAnimationFrame(frame);
    else running = false;
  }
  function wake() {
    if (running) return;
    running = true;
    requestAnimationFrame(frame);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
  reduced.addEventListener('change', wake);

  function applyTheme() {
    const blend = COL.light ? THREE.NormalBlending : THREE.AdditiveBlending;
    [starMat, linkMat, qMat].forEach((m) => { m.blending = blend; m.needsUpdate = true; });
    starMat.uniforms.uLight.value = COL.light ? 1 : 0;
    qMat.color.copy(COL.line);
    qMat.opacity = COL.light ? 0.7 : 0.55;
    recolorBg();
  }

  // ── From the page ────────────────────────────────────────────────────────
  addEventListener('synapse:theme', () => { readTheme(); applyTheme(); plan(); wake(); });
  addEventListener('synapse:scene', (e) => { if (view.scene !== e.detail) { view.scene = e.detail; go(true); } });
  addEventListener('synapse:state', (e) => {
    const topicChanged = e.detail.topic !== view.check.topic;
    view.check = e.detail;
    if (view.scene === 'check') { if (topicChanged) go(true); else { plan(); wake(); } }
  });
  addEventListener('synapse:ask', (e) => {
    const before = view.ask.matched[0];
    view.ask = e.detail;
    if (view.scene === 'ask') { if (before !== e.detail.matched[0]) go(true); else { plan(); wake(); } }
  });

  if (window.synapseState) view.check = window.synapseState;
  if (window.synapseAsk) view.ask = window.synapseAsk;
  view.scene = window.synapseScene || 'hero';
  applyTheme();
  resize();
  go(false);
  // intro: the sky brightens in
  if (gsap && !reduced.matches) {
    cur.size.fill(0);
    cur.col.forEach((c) => mix(COL.normal, 0, c));
    cam.dist += 1.2;
    gsap.to(cam, { dist: cam.dist - 1.2, duration: 2.2, ease: 'power3.out', onUpdate: wake });
  }
  document.documentElement.classList.add('sky-ready');
}
