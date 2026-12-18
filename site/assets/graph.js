// The knowledge graph in 3D: Synapse's real 83 concepts and 120 links, laid out
// once by site/build_data.py. The approach follows threeui's WebGL pieces (MIT):
// one renderer, a DPR-capped canvas and a render loop that sleeps off-screen.
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.min.js';

const S = window.SYNAPSE;
const stage = document.getElementById('graph-stage');
const canvas = document.getElementById('graph-canvas');
const labelsBox = document.getElementById('graph-labels');
const fallbackList = document.getElementById('graph-fallback');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const gsap = window.gsap;

const nodes = S.graph3d.nodes;
const edges = S.graph3d.edges;
const indexOf = new Map(nodes.map((n, i) => [n.id, i]));

let state = window.synapseState || {
  topic: 'Transformers',
  prereqs: S.prerequisites.Transformers.prerequisites,
  gaps: S.prerequisites.Transformers.prerequisites.slice(0, 3),
  keys: S.prerequisites.Transformers.key_concepts,
};

function showFallback() {
  stage.classList.add('no-webgl');
  stage.removeAttribute('role');
  stage.textContent = 'This browser can’t draw the 3D map, so here is the route as a list.';
  renderFallback();
}
function renderFallback() {
  if (!stage.classList.contains('no-webgl')) return;
  fallbackList.hidden = false;
  fallbackList.replaceChildren(...state.prereqs.map((p) => {
    const li = document.createElement('li');
    li.textContent = `${p}${state.gaps.includes(p) ? ' (review first)' : ''} → ${state.topic}`;
    return li;
  }));
}

let renderer = null;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
} catch (e) {
  showFallback();
}

if (renderer) {
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 100);
  camera.position.set(0, 0, 4.6);
  const world = new THREE.Group();
  scene.add(world);

  // Centre and scale the layout
  const centre = new THREE.Vector3();
  nodes.forEach((n) => centre.add(new THREE.Vector3(...n.p)));
  centre.divideScalar(nodes.length);
  let maxR = 0;
  nodes.forEach((n) => { maxR = Math.max(maxR, new THREE.Vector3(...n.p).sub(centre).length()); });
  const B = nodes.map((n) => new THREE.Vector3(...n.p).sub(centre).multiplyScalar(1.45 / maxR));
  const P = B.map((v) => v.clone());   // shown positions: B spread out around the topic

  // Focus and context: spread the map around the selected topic so its route
  // has room, while far concepts keep their place as context.
  // The topic moves to the centre, so the map turns around it.
  function spreadAround(topic) {
    const t = B[indexOf.get(topic)];
    const R = Math.max(...B.map((v) => v.distanceTo(t)));
    return B.map((v) => {
      const d = v.distanceTo(t);
      if (!d) return new THREE.Vector3();
      const d2 = R * Math.pow(d / R, 0.55);
      return v.clone().sub(t).multiplyScalar((d2 / d) * (1.45 / R));
    });
  }

  // Colours come from the page's tokens so both themes match
  let C = {};
  function readColours() {
    const cs = getComputedStyle(document.documentElement);
    const get = (v) => new THREE.Color(cs.getPropertyValue(v).trim().slice(0, 7));
    C = { ink: get('--ink'), ink2: get('--ink-2'), ink3: get('--ink-3'), pen: get('--pen'), known: get('--known'), rule: get('--rule'), sheet: get('--sheet') };
  }
  readColours();

  // Nodes
  const sphere = new THREE.SphereGeometry(1, 20, 14);
  const mesh = new THREE.InstancedMesh(sphere, new THREE.MeshBasicMaterial(), nodes.length);
  world.add(mesh);

  // All links, thin
  const linePos = new Float32Array(edges.length * 6);
  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute('position', new THREE.BufferAttribute(linePos, 3));
  function updateLines() {
    edges.forEach(([a, b], i) => {
      linePos.set([P[a].x, P[a].y, P[a].z, P[b].x, P[b].y, P[b].z], i * 6);
    });
    lineGeo.getAttribute('position').needsUpdate = true;
    lineGeo.computeBoundingSphere();
  }
  lineGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(edges.length * 6), 3));
  const lineMat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9 });
  const lines = new THREE.LineSegments(lineGeo, lineMat);
  world.add(lines);

  // The selected route, as tubes so it reads at any width
  const routeGroup = new THREE.Group();
  world.add(routeGroup);

  let roles = [];      // per node: 'topic' | 'gap' | 'known' | 'key' | 'other-topic' | 'other'
  let dist = [];       // per node: 0..1 distance from the topic, for the intro
  let reveal = reduced.matches || !gsap ? 1 : 0;
  const SIZE = { topic: 0.085, gap: 0.06, known: 0.055, key: 0.045, 'other-topic': 0.04, other: 0.026 };

  function colourFor(role) {
    switch (role) {
      case 'topic': return C.ink;
      case 'gap': return C.pen;
      case 'known': return C.known;
      case 'key': return C.ink2;
      case 'other-topic': return C.ink3;
      default: return C.ink3.clone().lerp(C.sheet, 0.45);
    }
  }

  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const sv = new THREE.Vector3();
  function placeNodes() {
    nodes.forEach((n, i) => {
      const grow = Math.max(0, Math.min(1, (reveal * 1.6 - dist[i]) / 0.6));
      const s = SIZE[roles[i]] * (0.15 + 0.85 * grow) * (grow > 0 ? 1 : 0);
      m4.compose(P[i], q, sv.set(s, s, s));
      mesh.setMatrixAt(i, m4);
    });
    mesh.instanceMatrix.needsUpdate = true;
    lineMat.opacity = 0.9 * Math.min(1, reveal * 1.4);
    routeGroup.children.forEach((t) => { t.material.opacity = Math.max(0, Math.min(1, (reveal - 0.45) / 0.4)); });
  }

  function paint() {
    nodes.forEach((n, i) => mesh.setColorAt(i, colourFor(roles[i])));
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    const faint = C.rule.clone();
    const col = lineGeo.getAttribute('color');
    edges.forEach(([a, b], i) => {
      const onRoute = (roles[a] === 'topic' || roles[b] === 'topic');
      const c = onRoute ? C.ink3 : faint;
      col.setXYZ(i * 2, c.r, c.g, c.b);
      col.setXYZ(i * 2 + 1, c.r, c.g, c.b);
    });
    col.needsUpdate = true;
    buildRoute();
  }

  function buildRoute() {
    routeGroup.children.forEach((m) => { m.geometry.dispose(); m.material.dispose(); });
    routeGroup.clear();
    const t = indexOf.get(state.topic);
    if (t == null) return;
    const tube = (a, b, colour, r) => {
      const geo = new THREE.TubeGeometry(new THREE.LineCurve3(P[a], P[b]), 1, r, 8, false);
      const mat = new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: reveal });
      routeGroup.add(new THREE.Mesh(geo, mat));
    };
    state.prereqs.forEach((p) => {
      const i = indexOf.get(p);
      if (i != null) tube(i, t, state.gaps.includes(p) ? C.pen : C.known, 0.011);
    });
    state.keys.forEach((k) => {
      const i = indexOf.get(k);
      if (i != null) tube(t, i, C.ink2, 0.006);
    });
  }

  // Labels for the topic and what it needs
  let labels = [];
  function buildLabels() {
    labelsBox.replaceChildren();
    labels = [];
    const add = (name, cls) => {
      const i = indexOf.get(name);
      if (i == null) return;
      const el = document.createElement('span');
      el.className = 'g-label ' + cls;
      el.textContent = name;
      labelsBox.append(el);
      labels.push({ i, el });
    };
    add(state.topic, 'topic');
    state.prereqs.forEach((p) => add(p, state.gaps.includes(p) ? 'gap' : 'known'));
  }

  function setRoles(pos) {
    const t = indexOf.get(state.topic);
    roles = nodes.map((n) => {
      if (n.id === state.topic) return 'topic';
      if (state.prereqs.includes(n.id)) return state.gaps.includes(n.id) ? 'gap' : 'known';
      if (state.keys.includes(n.id)) return 'key';
      return n.topic ? 'other-topic' : 'other';
    });
    const far = Math.max(...pos.map((p) => p.distanceTo(pos[t])));
    dist = pos.map((p) => p.distanceTo(pos[t]) / far);
  }

  // Orientation: turn the topic to face the viewer, plus drag and a gentle sway
  const base = { x: 0, y: 0 };
  const user = { x: 0, y: 0 };
  function faceTopic(animate) {
    const target = { x: 0.22, y: -0.4 };
    user.x = 0; user.y = 0;
    if (animate && gsap && !reduced.matches) gsap.to(base, { ...target, duration: 1.1, ease: 'power3.inOut', onUpdate: wake });
    else Object.assign(base, target);
  }

  // Sizing
  function resize() {
    const w = stage.clientWidth, h = stage.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.position.z = w / h < 0.9 ? 4.9 : 3.95;
    camera.updateProjectionMatrix();
    wake();
  }
  new ResizeObserver(resize).observe(stage);

  // Pointer and keys
  let drag = null;
  stage.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY }; stage.setPointerCapture(e.pointerId); });
  stage.addEventListener('pointermove', (e) => {
    if (!drag) return;
    user.y += (e.clientX - drag.x) * 0.006;
    user.x = Math.max(-1.1, Math.min(1.1, user.x + (e.clientY - drag.y) * 0.006));
    drag = { x: e.clientX, y: e.clientY };
    wake();
  });
  const end = () => { drag = null; };
  stage.addEventListener('pointerup', end);
  stage.addEventListener('pointercancel', end);
  stage.addEventListener('keydown', (e) => {
    const k = { ArrowLeft: [0, -0.2], ArrowRight: [0, 0.2], ArrowUp: [-0.2, 0], ArrowDown: [0.2, 0] }[e.key];
    if (!k) return;
    e.preventDefault();
    user.x = Math.max(-1.1, Math.min(1.1, user.x + k[0]));
    user.y += k[1];
    wake();
  });

  // Render loop, only while visible
  const proj = new THREE.Vector3();
  let visible = true, running = false, t0 = performance.now();
  function frame(now) {
    const t = (now - t0) / 1000;
    const sway = reduced.matches ? 0 : Math.sin(t * 0.22) * 0.18;
    world.rotation.set(base.x + user.x, base.y + user.y + sway, 0);
    renderer.render(scene, camera);
    positionLabels();
    const keepGoing = visible && !document.hidden && (!reduced.matches || drag);
    if (keepGoing) requestAnimationFrame(frame); else running = false;
  }
  function wake() {
    if (running) return;
    running = true;
    requestAnimationFrame(frame);
  }

  function positionLabels() {
    const w = stage.clientWidth, h = stage.clientHeight;
    world.updateMatrixWorld();
    const placed = [];
    const show = reveal > 0.85;
    const items = labels.map(({ i, el }) => {
      proj.copy(P[i]).applyMatrix4(world.matrixWorld).project(camera);
      return { el, x: (proj.x * 0.5 + 0.5) * w, y: (-proj.y * 0.5 + 0.5) * h, z: proj.z };
    }).sort((a, b) => a.y - b.y);
    for (const it of items) {
      const bw = it.el.offsetWidth || 80, bh = it.el.offsetHeight || 20;
      let y = it.y;
      for (const p of placed) {
        if (Math.abs(p.x - it.x) < (p.w + bw) / 2 + 4 && Math.abs(p.y - y) < bh + 2) y = p.y + bh + 2;
      }
      const x = Math.max(bw / 2 + 6, Math.min(w - bw / 2 - 6, it.x));
      placed.push({ x, y, w: bw });
      it.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -150%)`;
      it.el.style.opacity = show && it.z < 1 ? '1' : '0';
    }
  }

  new IntersectionObserver((entries) => {
    visible = entries[0].isIntersecting;
    if (visible) wake();
  }).observe(stage);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });

  // State from the page
  let lastTopic = null;
  let morph = null;
  function spreadTo(to, animate) {
    if (morph) morph.kill();
    if (!animate || !gsap || reduced.matches) {
      to.forEach((v, i) => P[i].copy(v));
      updateLines(); placeNodes(); buildRoute();
      return;
    }
    const from = P.map((v) => v.clone());
    const k = { v: 0 };
    morph = gsap.to(k, {
      v: 1, duration: 1.1, ease: 'power3.inOut',
      onUpdate() {
        P.forEach((v, i) => v.lerpVectors(from[i], to[i], k.v));
        updateLines(); placeNodes(); buildRoute(); wake();
      },
    });
  }
  function apply(next, animate) {
    state = next;
    const to = spreadAround(state.topic);
    setRoles(to);
    paint();
    if (state.topic !== lastTopic) {
      spreadTo(to, animate && lastTopic !== null);
      faceTopic(animate && lastTopic !== null);
      lastTopic = state.topic;
    }
    placeNodes();
    buildLabels();
    wake();
  }
  window.addEventListener('synapse:state', (e) => apply(e.detail, true));
  window.addEventListener('synapse:theme', () => { readColours(); paint(); wake(); });
  reduced.addEventListener('change', wake);

  apply(state, false);
  resize();
  stage.dataset.ready = '1';
  if (reveal < 1) {
    gsap.to({ v: 0 }, { v: 1, duration: 1.6, ease: 'power2.out', delay: 0.1, onUpdate() { reveal = this.targets()[0].v; placeNodes(); wake(); } });
  }
}
