// The background of the page: Synapse's knowledge graph (83 concepts, 120
// links, laid out once by site/build_data.py), drawn as nerve cells. By day it
// is ink on a stained slide, by night it glows under the microscope. At the top
// it sits beside the headline; further down it spreads out and dims.
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.min.js';

const { nodes, edges } = window.SYNAPSE.graph3d;
const N = nodes.length, E = edges.length;
const $ = (id) => document.getElementById(id);
const root = document.documentElement;
const canvas = $('sky'), labelsBox = $('sky-labels'), spot = $('map'), note = document.querySelector('.map figcaption'), lede = document.querySelector('.lede');
const still = matchMedia('(prefers-reduced-motion: reduce)');
const idle = [$('map-name').textContent, $('map-note').textContent];

const near = nodes.map(() => new Set());
edges.forEach(([a, b]) => { near[a].add(b); near[b].add(a); });

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'low-power' });
} catch (e) {
  root.classList.add('no-sky');
}

if (renderer) {
  const DPR = Math.min(devicePixelRatio || 1, 2);
  renderer.setPixelRatio(DPR);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 1, 0.05, 60);

  // Centre the layout and scale it to a radius of 1.6
  const centre = new THREE.Vector3();
  const P = nodes.map((n) => new THREE.Vector3(...n.p));
  P.forEach((v) => centre.add(v));
  centre.divideScalar(N);
  P.forEach((v) => v.sub(centre));
  const reach = Math.max(...P.map((v) => v.length()));
  P.forEach((v) => v.multiplyScalar(1.6 / reach));

  // Each concept belongs to its nearest topic, which gives it a colour at night
  const family = nodes.map(() => -1), queue = [];
  nodes.forEach((n, i) => { if (n.topic) { family[i] = queue.length; queue.push(i); } });
  for (let q = 0; q < queue.length; q++) near[queue[q]].forEach((j) => { if (family[j] < 0) { family[j] = family[queue[q]]; queue.push(j); } });

  // ── Growing the cells: every branch is a chain of tapered strokes ────────

  let seed = 1234567;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const ball = () => { const z = 2 * rnd() - 1, t = rnd() * 6.2832, s = Math.sqrt(1 - z * z); return new THREE.Vector3(s * Math.cos(t), s * Math.sin(t), z); };
  const A = [], B = [], M = [], BORN = [];  // ends with widths, texture slots and place along, when it grows in
  const stroke = (a, b, ra, rb, sa, sb, ta, tb, t0) => { A.push(a.x, a.y, a.z, ra); B.push(b.x, b.y, b.z, rb); M.push(sa, sb, ta, tb); BORN.push(t0); };
  const phone = innerWidth < 900;

  function branch(i, from, dir, r, len, left, t0, big) {
    const steps = big ? 4 : 3;
    let p = from.clone(), d = dir.clone();
    for (let k = 0; k < steps; k++) {
      d.addScaledVector(ball(), 0.3).normalize();
      const q = p.clone().addScaledVector(d, len / steps), r2 = r * 0.87;
      const t = t0 + (k / steps) * 0.12;
      stroke(p, q, r, r2, i, i, 0, 0, t);
      // spines, the little thorns along a dendrite
      if (big && !phone && left < 3 && rnd() < 0.8) {
        const m = p.clone().lerp(q, rnd()), e = m.clone().addScaledVector(ball(), 0.014);
        stroke(m, e, 0.0016, 0.0026, i, i, 0, 0, t + 0.06);
      }
      p = q; r = r2;
    }
    if (!left) return;
    for (let k = 0; k < 2; k++) branch(i, p, d.clone().addScaledVector(ball(), 0.75).normalize(), r * 0.8, len * (0.7 + rnd() * 0.35), left - 1, t0 + 0.12, big);
  }
  nodes.forEach((n, i) => {
    const big = n.topic, arms = big ? 6 : 4, body = big ? 0.05 : 0.021, golden = rnd() * 6;
    for (let k = 0; k < arms; k++) {
      const z = 1 - (2 * k + 1) / arms, t = golden + k * 2.4, s = Math.sqrt(1 - z * z);
      const d = new THREE.Vector3(s * Math.cos(t), s * Math.sin(t), z).addScaledVector(ball(), 0.3).normalize();
      const out = P[i].clone().addScaledVector(d, body * 1.9);
      stroke(P[i], out, body, body * 0.26, i, i, 0, 0, 0);  // the cell body, drawn out towards each arm
      branch(i, out, d, body * 0.26, big ? 0.13 : 0.05, big ? (phone ? 2 : 3) : 1, 0.05, big);
    }
  });
  // An axon runs along each link and stops just short: the gap is the synapse
  edges.forEach(([a, b], e) => {
    const from = P[a], to = P[b], span = from.distanceTo(to), slot = N + e * 2;
    const bend = ball().multiplyScalar(span * 0.16), mid = from.clone().lerp(to, 0.5).add(bend);
    const gap = (nodes[b].topic ? 0.085 : 0.042) / Math.max(span, 0.12), end = Math.max(0.6, 1 - gap), at = (t) => new THREE.Vector3(
      ...['x', 'y', 'z'].map((k) => (1 - t) * (1 - t) * from[k] + 2 * t * (1 - t) * mid[k] + t * t * to[k]));
    const steps = 16;
    for (let k = 0; k < steps; k++) {
      const t0 = (k / steps) * end, t1 = ((k + 1) / steps) * end;
      stroke(at(t0), at(t1), 0.0046, 0.0046, slot, slot + 1, t0, t1, 0.4 + 0.55 * t0);
    }
    const tip = at(end);
    stroke(tip, tip.clone().addScaledVector(bend, 0.001), 0.0135, 0.0135, slot, slot + 1, end, end, 0.95);
  });

  // ── Colours ──────────────────────────────────────────────────────────────

  const THEMES = {
    dark: { bg: '#0c0612', normal: '#8d7b96', line: '#ffffff', spark: '#ffffff' },
    light: { bg: '#f3bd45', normal: '#25130a', line: '#a5131b', spark: '#c4151e' },
  };
  // Cells labelled with different dyes
  const DYES = ['#ff4fa8', '#3ee88f', '#ffd93b', '#38d8f0', '#ff7b3a', '#b98aff', '#a5ee3c', '#ff6b74', '#4fb0ff', '#ff9ee0'].map((c) => new THREE.Color(c));
  const COL = {};
  let light = false;

  const SLOTS = N + E * 2, pixels = new Float32Array(SLOTS * 4);
  const paint = new THREE.DataTexture(pixels, SLOTS, 1, THREE.RGBAFormat, THREE.FloatType);
  const uniforms = {
    uPaint: { value: paint }, uSlots: { value: SLOTS }, uSize: { value: new THREE.Vector2(1, 1) }, uFocal: { value: 1 }, uTime: { value: 0 }, uGrow: { value: 0 },
    uBg: { value: new THREE.Color() }, uSpark: { value: new THREE.Color() }, uSparks: { value: 1 }, uGlow: { value: 0 }, uFog: { value: new THREE.Vector2(3.4, 6.4) },
  };
  const VERT = `
    attribute vec4 a; attribute vec4 b; attribute vec4 m; attribute float born;
    uniform sampler2D uPaint; uniform float uSlots, uFocal, uTime, uGrow, uGlow, uSparks; uniform vec2 uSize, uFog;
    varying vec2 vP, vA, vB; varying vec2 vR; varying vec3 vCa, vCb; varying vec2 vT; varying float vFar, vPhase;
    vec3 slot(float i) { return texture2D(uPaint, vec2((i + .5) / uSlots, .5)).rgb; }
    void main() {
      vec4 va = modelViewMatrix * vec4(a.xyz, 1.), vb = modelViewMatrix * vec4(b.xyz, 1.);
      vec4 ca = projectionMatrix * va, cb = projectionMatrix * vb;
      float up = smoothstep(born, born + .06, uGrow);
      vP = vec2(0.); vA = vB = vP; vR = vP; vT = m.zw; vFar = 0.; vPhase = 0.; vCa = slot(m.x); vCb = slot(m.y);
      bool skip = up <= 0. || ca.w < .1 || cb.w < .1 || (uGlow > 0. && max(a.w, b.w) < .0045);
      if (skip) { gl_Position = vec4(2., 2., 2., 1.); return; }
      vA = (ca.xy / ca.w * .5 + .5) * uSize; vB = (cb.xy / cb.w * .5 + .5) * uSize;
      vPhase = fract(sin(m.x * 12.9898) * 43758.5453);
      vR = max(vec2(a.w / -va.z, b.w / -vb.z) * uFocal * up, vec2(.42));
      if (uGlow > 0.) vR = vR * 3. + uGlow;
      vec2 dir = vB - vA; float len = length(dir); dir = len > .001 ? dir / len : vec2(1., 0.);
      vec2 side = vec2(-dir.y, dir.x); float e = position.x, r = max(vR.x, vR.y) + 1.5 + (m.x >= ${N}. && uGlow == 0. ? 3.5 : 0.);
      vP = mix(vA, vB, e) + dir * (e * 2. - 1.) * r + side * position.y * r;
      vFar = smoothstep(uFog.x, uFog.y, -mix(va.z, vb.z, e));
      vec4 c = mix(ca, cb, e);
      gl_Position = vec4((vP / uSize * 2. - 1.) * c.w, c.z, c.w);
    }`;
  const FRAG = (glow) => `
    varying vec2 vP, vA, vB; varying vec2 vR; varying vec3 vCa, vCb; varying vec2 vT; varying float vFar, vPhase;
    uniform vec3 uBg, uSpark; uniform float uTime, uSparks;
    void main() {
      vec2 d = vB - vA; float h = clamp(dot(vP - vA, d) / max(dot(d, d), 1e-4), 0., 1.), r = mix(vR.x, vR.y, h), off = length(vP - vA - d * h);
      float t = mix(vT.x, vT.y, h); vec3 c = mix(vCa, vCb, t);
      ${glow ? `
      float k = max(0., 1. - off / r); gl_FragColor = vec4((c - uBg) * k * k * .055 * (1. - vFar), 1.);` : `
      float hit = 0.;
      if (vT.y > 0.) { // a signal on its way down the axon
        float at = fract(uTime * (.07 + .07 * vPhase) + vPhase * 7.) * 1.7; hit = smoothstep(.055, 0., abs(t - at)) * uSparks; r += hit * 2.6;
      }
      c = mix(mix(c, uBg, vFar * .55), uSpark, hit);
      float alpha = clamp(r - off + .5, 0., 1.); if (alpha < .02) discard;
      gl_FragColor = vec4(c, alpha);`}
      #include <colorspace_fragment>
    }`;
  const quad = new THREE.InstancedBufferGeometry();
  quad.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3));
  quad.setIndex([0, 1, 2, 0, 2, 3]);
  for (const [name, list, size] of [['a', A, 4], ['b', B, 4], ['m', M, 4], ['born', BORN, 1]]) quad.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(list), size));
  quad.instanceCount = BORN.length;
  const ink = new THREE.Mesh(quad, new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: FRAG(false), alphaToCoverage: true, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.ZeroFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor }));
  const glow = new THREE.Mesh(quad, new THREE.ShaderMaterial({ uniforms: { ...uniforms, uGlow: { value: 7 * DPR } }, vertexShader: VERT, fragmentShader: FRAG(true), transparent: true, depthWrite: false, depthTest: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, side: THREE.DoubleSide }));
  ink.frustumCulled = glow.frustumCulled = false; glow.renderOrder = 1;
  scene.add(ink, glow);

  // ── What is lit ──────────────────────────────────────────────────────────

  let top = true, hover = -1, labels = [];
  const colours = (n) => Array.from({ length: n }, () => new THREE.Color());
  const now = colours(SLOTS), goal = colours(SLOTS);
  const fade = (c, k, out) => out.copy(COL.bg).lerp(c, Math.min(1, k));
  const dye = (i) => (light ? COL.normal : DYES[Math.max(0, family[i]) % DYES.length]);

  function plan() {
    const base = top ? 1 : light ? 0.2 : 0.13;
    const lit = (i) => hover < 0 || i === hover || near[hover].has(i);
    nodes.forEach((n, i) => {
      const k = (n.topic || (hover >= 0 && lit(i)) ? 1 : light ? 0.78 : 0.8) * (lit(i) ? 1 : light ? 0.16 : 0.2);
      fade(i === hover && light ? COL.line : dye(i), base * k, goal[i]);
    });
    edges.forEach(([a, b], e) => {
      const on = hover >= 0 && (a === hover || b === hover);
      const k = base * (on ? 1 : hover >= 0 ? 0.1 : light ? 0.6 : 0.5);
      fade(on && light ? COL.line : dye(a), k, goal[N + e * 2]);
      fade(on && light ? COL.line : dye(b), k, goal[N + e * 2 + 1]);
    });
    labelsBox.replaceChildren();
    labels = !top ? [] : nodes.map((n, i) => i).filter(lit).map((i) => {
      const el = document.createElement('span');
      const rank = i === hover ? 0 : nodes[i].topic ? 1 : 2;
      el.className = rank === 2 && hover < 0 ? 'minor' : '';
      el.textContent = nodes[i].id;
      el.style.opacity = 0;
      labelsBox.append(el);
      return { i, el, rank };
    });
    labels.forEach((l) => { l.w = l.el.offsetWidth; l.h = l.el.offsetHeight; });
    labels.sort((a, b) => a.rank - b.rank);
  }

  function readTheme() {
    light = root.dataset.theme === 'light';
    for (const [k, v] of Object.entries(THEMES[light ? 'light' : 'dark'])) COL[k] = new THREE.Color(v);
    uniforms.uBg.value.copy(COL.bg); renderer.setClearColor(COL.bg, 1); uniforms.uSpark.value.copy(COL.spark); glow.visible = !light;
    plan();
    goal.forEach((x, i) => now[i].copy(x));
  }

  // ── Camera ───────────────────────────────────────────────────────────────

  // At the top the map centres on the space beside the headline
  const cam = { dist: 4.6, x: 0, y: 0 }, aim = { dist: 4.6, x: 0, y: 0 };
  let turn = 0.4, tilt = 0.28, W = 1, H = 1;
  function frameUp(jump) {
    const r = spot.getBoundingClientRect(), wide = W > 900;
    if (top) Object.assign(aim, {
      dist: wide ? 4.1 : 5.4,
      x: (r.left + r.width / 2) / W - 0.5,
      y: (r.top + scrollY + r.height / 2) / H - 0.5,
    });
    else Object.assign(aim, { dist: wide ? 2.9 : 3.6, x: 0, y: 0 });
    if (jump) Object.assign(cam, aim);
  }
  function resize() {
    W = innerWidth; H = innerHeight;
    renderer.setSize(W, H, false);
    camera.aspect = W / H;
    uniforms.uSize.value.set(W * DPR, H * DPR);
    uniforms.uFocal.value = (H * DPR) / 2 / Math.tan((camera.fov * Math.PI) / 360);
    frameUp(true);
  }

  // ── Point at a concept; drag to turn ─────────────────────────────────────

  const v = new THREE.Vector3();
  const onScreen = (i) => { v.copy(P[i]).project(camera); return [(v.x * 0.5 + 0.5) * W, (0.5 - v.y * 0.5) * H]; };
  function pick(x, y) {
    let best = -1, d = 24;
    if (top) for (let i = 0; i < N; i++) {
      const [a, b] = onScreen(i), q = Math.hypot(a - x, b - y);
      if (q < d) { d = q; best = i; }
    }
    if (best === hover) return;
    hover = best;
    const n = hover < 0 ? 0 : near[hover].size;
    $('map-name').textContent = hover < 0 ? idle[0] : nodes[hover].id;
    $('map-note').textContent = hover < 0 ? idle[1] : `Connects to ${n} ${n === 1 ? 'concept' : 'concepts'}`;
    plan();
  }
  let drag = null;
  canvas.addEventListener('pointerdown', (e) => {
    pick(e.clientX, e.clientY);
    if (e.pointerType !== 'mouse') return;
    drag = [e.clientX, e.clientY];
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return pick(e.clientX, e.clientY);
    turn -= (e.clientX - drag[0]) * 0.005;
    tilt = Math.max(-0.9, Math.min(0.9, tilt + (e.clientY - drag[1]) * 0.004));
    drag = [e.clientX, e.clientY];
  });
  for (const end of ['pointerup', 'pointercancel']) canvas.addEventListener(end, () => { drag = null; });
  canvas.addEventListener('pointerleave', () => pick(-999, -999));

  // ── Names: only over the open space beside the headline ──────────────────

  function placeLabels() {
    if (!labels.length) return;
    const r = spot.getBoundingClientRect(), c = note.getBoundingClientRect();
    const taken = [[c.left + c.width / 2, c.top, c.width]];  // keep off the caption
    const left = W > 900 ? lede.getBoundingClientRect().right + 12 : 6, right = W > 900 ? W - 12 : W - 6;
    for (const { i, el, rank, w, h } of labels) {
      const [x, sy] = onScreen(i), y = sy - h - (nodes[i].topic ? 20 : 9);
      const show = x - w / 2 > left && x + w / 2 < right && y > Math.max(70, W > 900 ? 70 : r.top) && y + h < (W > 900 ? H - 70 : r.bottom)
        && !(rank === 2 && hover < 0 && W <= 900)
        && !taken.some((t) => Math.abs(t[0] - x) < (t[2] + w) / 2 + 12 && Math.abs(t[1] - y) < h + (t[1] === c.top ? c.height : rank === 2 ? 14 : 2));
      if (show) taken.push([x, y, w]);
      el.style.transform = `translate(${(x - w / 2).toFixed(1)}px, ${y.toFixed(1)}px)`;
      el.style.opacity = show ? 1 : 0;
    }
  }

  // ── Every frame ──────────────────────────────────────────────────────────

  let last = performance.now();
  function frame(t) {
    const dt = Math.min(t - last, 250);
    last = t;
    requestAnimationFrame(frame);
    if (document.hidden) return;
    if (!still.matches && hover < 0 && !drag) turn += dt * 0.00004;
    const ease = still.matches ? 1 : 1 - Math.exp(-dt / 260);
    for (const k in aim) cam[k] += (aim[k] - cam[k]) * ease;
    camera.position.set(Math.sin(turn) * Math.cos(tilt) * cam.dist, Math.sin(tilt) * cam.dist, Math.cos(turn) * Math.cos(tilt) * cam.dist);
    camera.lookAt(0, 0, 0);
    camera.setViewOffset(W, H, -cam.x * W, -cam.y * H, W, H);
    camera.updateMatrixWorld();

    // The cells grow in on load, then signals run between them
    uniforms.uGrow.value = still.matches ? 2 : Math.min(2, uniforms.uGrow.value + dt * 0.00048);
    if (!still.matches) uniforms.uTime.value += dt / 1000;
    uniforms.uSparks.value = still.matches ? 0 : uniforms.uSparks.value + ((top ? 1 : 0.22) - uniforms.uSparks.value) * ease;
    uniforms.uFog.value.set(cam.dist - 0.9, cam.dist + 1.7);
    now.forEach((c, i) => { c.lerp(goal[i], ease); pixels[i * 4] = c.r; pixels[i * 4 + 1] = c.g; pixels[i * 4 + 2] = c.b; pixels[i * 4 + 3] = 1; });
    paint.needsUpdate = true;
    renderer.render(scene, camera);
    placeLabels();
  }

  readTheme();
  resize();
  addEventListener('resize', resize);
  if (document.fonts) document.fonts.ready.then(() => { plan(); frameUp(true); });
  new MutationObserver(readTheme).observe(root, { attributeFilter: ['data-theme'] });
  new IntersectionObserver(([e]) => {
    if (top === e.isIntersecting) return;
    top = e.isIntersecting;
    if (hover >= 0) pick(-999, -999);
    plan();
    frameUp(false);
  }, { rootMargin: '-45% 0px -45% 0px' }).observe($('top'));
  requestAnimationFrame(frame);
}
