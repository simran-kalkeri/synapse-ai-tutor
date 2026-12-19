// The background of the page: Synapse's knowledge graph (83 concepts, 120
// links, laid out once by site/build_data.py), drawn as a star map. At the top
// it sits beside the headline; further down it spreads out and dims.
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.min.js';

const { nodes, edges } = window.SYNAPSE.graph3d;
const N = nodes.length;
const $ = (id) => document.getElementById(id);
const root = document.documentElement;
const canvas = $('sky'), labelsBox = $('sky-labels'), spot = $('map'), note = document.querySelector('.map figcaption'), lede = document.querySelector('.lede');
const still = matchMedia('(prefers-reduced-motion: reduce)');
const idle = [$('map-name').textContent, $('map-note').textContent];

const near = nodes.map(() => new Set());
edges.forEach(([a, b]) => { near[a].add(b); near[b].add(a); });

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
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

  // ── Colours ──────────────────────────────────────────────────────────────

  const THEMES = {
    dark: { bg: '#0a0f24', topic: '#e3e9ff', normal: '#8f9cc4', line: '#9fb4ff' },
    light: { bg: '#f5f7fc', topic: '#0d1530', normal: '#56618a', line: '#3150c8' },
  };
  const COL = {};
  let light = false;
  // Fade toward nothing: black at night, where glow adds up, and paper by day
  const fade = (c, k, out) => (light ? out.copy(COL.bg).lerp(c, k) : out.copy(c).multiplyScalar(k));

  // ── Points and lines ─────────────────────────────────────────────────────

  const dotMat = new THREE.ShaderMaterial({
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
    transparent: true, depthWrite: false,
  });
  const lineMat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false });
  function cloud(n, Kind, mat) {
    const g = new THREE.BufferGeometry();
    const add = (name, size) => {
      const a = new THREE.BufferAttribute(new Float32Array(n * size), size);
      g.setAttribute(name, a);
      return a;
    };
    const parts = { pos: add('position', 3), col: add('color', 3), size: add('size', 1) };
    const thing = new Kind(g, mat);
    thing.frustumCulled = false;
    scene.add(thing);
    return { ...parts, thing };
  }
  const stars = cloud(N, THREE.Points, dotMat);
  const links = cloud(edges.length * 2, THREE.LineSegments, lineMat);
  links.thing.renderOrder = -1;  // dots sit on top of their lines
  P.forEach((v, i) => stars.pos.setXYZ(i, v.x, v.y, v.z));
  edges.flat().forEach((i, k) => links.pos.setXYZ(k, P[i].x, P[i].y, P[i].z));

  // Faint stars all around, for depth
  const DUST = 520;
  const dust = cloud(DUST, THREE.Points, dotMat), dustK = [];
  let seed = 1234567;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < DUST; i++) {
    const r = 6 + rnd() * 10, th = rnd() * Math.PI * 2, ph = Math.acos(2 * rnd() - 1);
    dust.pos.setXYZ(i, r * Math.sin(ph) * Math.cos(th), r * Math.sin(ph) * Math.sin(th), r * Math.cos(ph));
    dust.size.setX(i, 7 + rnd() * 9);
    dustK.push(0.2 + rnd() * 0.3);
  }

  // ── What is lit ──────────────────────────────────────────────────────────

  let top = true, hover = -1, labels = [];
  const colours = (n) => Array.from({ length: n }, () => new THREE.Color());
  const starNow = colours(N), starTo = colours(N), linkNow = colours(edges.length), linkTo = colours(edges.length);
  const sizeNow = new Float32Array(N), sizeTo = new Float32Array(N);

  function plan() {
    const base = top ? 1 : light ? 0.3 : 0.28;
    const lit = (i) => hover < 0 || i === hover || near[hover].has(i);
    nodes.forEach((n, i) => {
      const main = n.topic || i === hover;
      fade(main ? COL.topic : hover >= 0 && lit(i) ? COL.line : COL.normal, base * (lit(i) ? 1 : 0.3), starTo[i]);
      sizeTo[i] = i === hover ? 62 : n.topic ? 42 : hover >= 0 && lit(i) ? 30 : 21;
    });
    edges.forEach(([a, b], e) => {
      const on = hover >= 0 && (a === hover || b === hover);
      const k = (on ? 0.8 : hover >= 0 ? 0.08 : 0.26) * (light ? 1.4 : 1) * (top ? 1 : light ? 0.5 : 0.22);
      fade(on ? COL.line : COL.normal, Math.min(1, k), linkTo[e]);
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
    for (const m of [dotMat, lineMat]) { m.blending = light ? THREE.NormalBlending : THREE.AdditiveBlending; m.needsUpdate = true; }
    dotMat.uniforms.uLight.value = light ? 1 : 0;
    const c = new THREE.Color();
    dustK.forEach((k, i) => { fade(COL.normal, k, c); dust.col.setXYZ(i, c.r, c.g, c.b); });
    dust.col.needsUpdate = true;
    plan();
    starTo.forEach((x, i) => starNow[i].copy(x));
    linkTo.forEach((x, i) => linkNow[i].copy(x));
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
    dotMat.uniforms.uScale.value = (DPR * Math.min(H, 1100)) / 155;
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
      const [x, sy] = onScreen(i), y = sy - h - 8;
      const show = x - w / 2 > left && x + w / 2 < right && y > Math.max(70, W > 900 ? 70 : r.top) && y + h < (W > 900 ? H - 70 : r.bottom)
        && !(rank === 2 && hover < 0 && W <= 900)
        && !taken.some((t) => Math.abs(t[0] - x) < (t[2] + w) / 2 + 8 && Math.abs(t[1] - y) < h + (t[1] === c.top ? c.height : 2));
      if (show) taken.push([x, y, w]);
      el.style.transform = `translate(${(x - w / 2).toFixed(1)}px, ${y.toFixed(1)}px)`;
      el.style.opacity = show ? 1 : 0;
    }
  }

  // ── Every frame ──────────────────────────────────────────────────────────

  let last = performance.now();
  function frame(now) {
    const dt = Math.min(now - last, 250);
    last = now;
    requestAnimationFrame(frame);
    if (document.hidden) return;
    if (!still.matches && hover < 0 && !drag) turn += dt * 0.00004;
    const ease = still.matches ? 1 : 1 - Math.exp(-dt / 260);
    for (const k in aim) cam[k] += (aim[k] - cam[k]) * ease;
    camera.position.set(Math.sin(turn) * Math.cos(tilt) * cam.dist, Math.sin(tilt) * cam.dist, Math.cos(turn) * Math.cos(tilt) * cam.dist);
    camera.lookAt(0, 0, 0);
    camera.setViewOffset(W, H, -cam.x * W, -cam.y * H, W, H);
    camera.updateMatrixWorld();

    starNow.forEach((c, i) => {
      c.lerp(starTo[i], ease);
      sizeNow[i] += (sizeTo[i] - sizeNow[i]) * ease;
      stars.col.setXYZ(i, c.r, c.g, c.b);
      stars.size.setX(i, sizeNow[i]);
    });
    linkNow.forEach((c, e) => {
      c.lerp(linkTo[e], ease);
      links.col.setXYZ(e * 2, c.r, c.g, c.b);
      links.col.setXYZ(e * 2 + 1, c.r, c.g, c.b);
    });
    stars.col.needsUpdate = stars.size.needsUpdate = links.col.needsUpdate = true;
    renderer.render(scene, camera);
    placeLabels();
  }

  readTheme();
  for (const c of [...starNow, ...linkNow]) fade(COL.normal, 0, c);  // it fades in on load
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
