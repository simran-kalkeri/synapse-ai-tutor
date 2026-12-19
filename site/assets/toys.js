/* The toy box: painted wooden blocks, an abacus, a shape sorter and a train.
   One WebGL renderer draws every scene and copies it to that scene's canvas. */
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

const { PI, sin, cos, abs, min, max, hypot } = Math;
const clamp = (v, a, b) => min(b, max(a, v)), mix = (a, b, t) => a + (b - a) * t;
const easeOut = (t) => 1 - (1 - t) ** 3, inOut = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);
const bounce = (t) => { const n = 7.5625, d = 2.75; return t < 1 / d ? n * t * t : t < 2 / d ? n * (t -= 1.5 / d) * t + 0.75 : t < 2.5 / d ? n * (t -= 2.25 / d) * t + 0.9375 : n * (t -= 2.625 / d) * t + 0.984375; };
const still = matchMedia("(prefers-reduced-motion: reduce)");
export const FONT = '"Dela Gothic One"';

/* ---------- paint ---------- */
const PAINT = { blue: ["#2340f5", "#2d4dff"], white: ["#fff3dc", "#ffe9c9"], pink: ["#ff85c2", "#ff4fae"], yellow: ["#ffc91f", "#ffd62e"], green: ["#0bb273", "#15e08f"], red: ["#ee2f2a", "#ff3b30"], wood: ["#dca063", "#a86f3d"], ink: ["#2b0f04", "#0d0618"] };
const LIGHT_TEXT = { blue: 1, red: 1, ink: 1 };
const inkOn = (c) => (LIGHT_TEXT[c] ? "#fff6e6" : "#2b0f04");
let night = false;
const paints = {};
const paint = (c) => paints[c] ??= new THREE.MeshStandardMaterial({ roughness: 0.4, side: c === "ink" ? THREE.DoubleSide : THREE.FrontSide });
function mixPaint() {
  for (const [c, m] of Object.entries(paints)) {
    m.color.set(PAINT[c][night ? 1 : 0]); m.envMapIntensity = night ? 0.35 : 0.62;
    m.emissive.set(night && c !== "ink" && c !== "wood" ? PAINT[c][1] : "#000"); m.emissiveIntensity = 0.5;
  }
}

/* ---------- one renderer, many canvases ---------- */
let gl, env; const views = new Set(), DPR = min(devicePixelRatio || 1, 2);
function boot() {
  if (gl) return;
  gl = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
  gl.setPixelRatio(1); gl.autoClear = true; gl.shadowMap.enabled = true; gl.shadowMap.type = THREE.PCFSoftShadowMap; gl.setScissorTest(true);
  const p = new THREE.PMREMGenerator(gl); env = p.fromScene(new RoomEnvironment(), 0.04).texture; p.dispose();
}
class View {
  constructor(canvas, { box, tilt = 0.16, fov = 24, shadow = 8, sun = -2.6 }) {
    boot(); paint("blue"); Object.assign(this, { canvas, box, from: sun, tilt, fov, ctx: canvas.getContext("2d"), dirty: true, seen: false, scene: new THREE.Scene(), cam: new THREE.PerspectiveCamera(fov, 1, 1, 120), tick: null, ray: new THREE.Raycaster() });
    this.scene.environment = env;
    this.sun = new THREE.DirectionalLight("#fff4e4", 2.1); this.sun.castShadow = true; this.sun.shadow.mapSize.set(1536, 1536); this.sun.shadow.radius = 5; this.sun.shadow.normalBias = 0.03;
    Object.assign(this.sun.shadow.camera, { left: -shadow, right: shadow, top: shadow, bottom: -shadow, near: 1, far: 50 });
    this.lamp = new THREE.AmbientLight("#fff", 0.35);
    this.floor = new THREE.Mesh(new THREE.PlaneGeometry(90, 40), new THREE.ShadowMaterial({ opacity: 0.24 })); this.floor.rotation.x = -PI / 2; this.floor.receiveShadow = true;
    this.scene.add(this.sun, this.sun.target, this.lamp, this.floor);
    new ResizeObserver(() => this.fit()).observe(canvas);
    new IntersectionObserver(([e]) => { this.seen = e.isIntersecting; if (this.seen) { this.dirty = true; wake(); this.onSeen?.(); } }, { rootMargin: "80px" }).observe(canvas);
    views.add(this); this.light(); this.fit();
  }
  light() { this.sun.intensity = night ? 0.5 : 2.1; this.lamp.intensity = night ? 0.1 : 0.35; this.floor.material.opacity = night ? 0.5 : 0.24; this.dirty = true; }
  /* box(w, h) says what part of the world (x0, x1, y0, y1) must fit */
  fit() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight; if (!w || !h) return;
    this.w = w; this.h = h; this.canvas.width = Math.round(w * DPR); this.canvas.height = Math.round(h * DPR);
    const b = this.box(w, h), a = w / h, bw = b[1] - b[0], bh = b[3] - b[2], vh = max(bh, bw / a), t = Math.tan(this.fov * PI / 360), d = vh / 2 / t;
    const cx = (b[0] + b[1]) / 2 + (b[4] || 0), cy = bh < vh && b[5] !== "mid" ? b[2] + vh / 2 : (b[2] + b[3]) / 2;
    this.vh = vh; this.vw = vh * a; this.cx = cx; this.cam.aspect = a; this.cam.position.set(cx, cy + sin(this.tilt) * d, cos(this.tilt) * d); this.cam.lookAt(cx, cy, 0); this.cam.updateProjectionMatrix(); this.cam.updateMatrixWorld();
    this.sun.position.set(cx + this.from, 15, 11); this.sun.target.position.set(cx, 2, 0); this.sun.target.updateMatrixWorld();
    this.onFit?.(); this.dirty = true; wake();
  }
  draw() {
    const { width: w, height: h } = this.canvas, c = gl.domElement;
    if (c.width < w || c.height < h) gl.setSize(max(c.width, w), max(c.height, h), false);
    gl.setViewport(0, 0, w, h); gl.setScissor(0, 0, w, h); gl.setClearColor(0, 0); gl.render(this.scene, this.cam);
    this.ctx.clearRect(0, 0, w, h); this.ctx.drawImage(c, 0, c.height - h, w, h, 0, 0, w, h);
  }
  aim(e) { const r = this.canvas.getBoundingClientRect(); this.ray.setFromCamera({ x: (e.clientX - r.left) / r.width * 2 - 1, y: 1 - (e.clientY - r.top) / r.height * 2 }, this.cam); return this.ray; }
  hit(e, list) { const h = this.aim(e).intersectObjects(list, true)[0]; if (!h) return null; let o = h.object; while (!o.userData.pick) o = o.parent; return { o, at: h.point }; }
}
let running = false, last = 0;
function wake() { if (!running) { running = true; last = performance.now(); requestAnimationFrame(loop); } }
function loop(now) {
  const dt = min(0.05, (now - last) / 1000); last = now; let busy = false;
  for (const v of views) {
    if (!v.seen || document.hidden) continue;
    if (v.tick && v.tick(dt)) { v.dirty = true; busy = true; }
    if (v.dirty) { v.dirty = false; v.draw(); }
  }
  if (busy) requestAnimationFrame(loop); else running = false;
}
addEventListener("visibilitychange", wake);
export function lights(dark) { night = dark; mixPaint(); for (const v of views) v.light(); wake(); }

/* ---------- things made of wood ---------- */
const pen = document.createElement("canvas").getContext("2d");
function wrap(text, w, h, big) {
  const words = text.split(" "); let best = { size: 0 };
  for (let n = 1; n <= min(3, words.length); n++) {
    const tries = []; // every way to break into n lines
    (function cut(i, lines) { if (lines.length === n - 1) return tries.push([...lines, words.slice(i).join(" ")]); for (let j = i + 1; j < words.length; j++) cut(j, [...lines, words.slice(i, j).join(" ")]); })(0, []);
    for (const lines of tries) { pen.font = `100px ${FONT}`; const size = min(w / max(...lines.map((l) => pen.measureText(l).width)) * 100, h / (n * 1.16), big); if (size > best.size) best = { size, lines }; }
  }
  return best;
}
function words(text, w, h, color, big = 0.4) {
  const c = document.createElement("canvas"), k = 220, g = c.getContext("2d"); c.width = w * k; c.height = h * k;
  const { size, lines } = wrap(text, w * k * 0.94, h * k * 0.94, big * k); g.font = `${size}px ${FONT}`; g.fillStyle = color; g.textAlign = "center"; g.textBaseline = "middle";
  lines.forEach((l, i) => g.fillText(l, c.width / 2, c.height / 2 + (i - (lines.length - 1) / 2) * size * 1.14 + size * 0.02));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
}
const solid = (geo, color) => { const m = new THREE.Mesh(geo, paint(color)); m.castShadow = m.receiveShadow = true; return m; };
const boxy = (w, h, d, color, r = 0.07) => solid(new RoundedBoxGeometry(w, h, d, 4, min(r, w / 2.1, h / 2.1, d / 2.1)), color);
const flat = (shape, depth, color, bevel = 0.05) => { const g = new THREE.ExtrudeGeometry(shape, { depth: depth - 2 * bevel, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 24 }); g.translate(0, 0, -depth / 2 + bevel); return solid(g, color); };
function block({ kind = "box", w, h, d = 1.3, color, name, big }) {
  const g = new THREE.Group(), say = (m, z, back) => { const p = new THREE.Mesh(m.geo, m.mat); p.position.set(0, m.y || 0, z); if (back) p.rotation.y = PI; g.add(p); };
  if (kind === "round") {
    g.add(solid(new THREE.LatheGeometry([[0, -h / 2], [w / 2 - 0.07, -h / 2], [w / 2 - 0.02, -h / 2 + 0.02], [w / 2, -h / 2 + 0.07], [w / 2, h / 2 - 0.07], [w / 2 - 0.02, h / 2 - 0.02], [w / 2 - 0.07, h / 2], [0, h / 2]].map(([x, y]) => new THREE.Vector2(x, y)), 48), color));
    const arc = 2.2, mat = words(name, (w / 2) * arc, h * 0.86, inkOn(color), big), tag = new THREE.Mesh(new THREE.CylinderGeometry(w / 2 + 0.003, w / 2 + 0.003, h * 0.86, 32, 1, true, -arc / 2, arc), mat); g.add(tag);
    return g;
  }
  if (kind === "roof") {
    const r = 0.16, s = new THREE.Shape(); s.moveTo(-w / 2 + r, -h / 2 + 0.05); s.lineTo(w / 2 - r, -h / 2 + 0.05); s.lineTo(0, h / 2 - 0.09); s.closePath(); g.add(flat(s, d, color, 0.05));
    const geo = new THREE.PlaneGeometry(w * 0.56, h * 0.5), m = { geo, mat: words(name, w * 0.56, h * 0.5, inkOn(color), big), y: -h * 0.2 }; say(m, d / 2 + 0.004); say(m, -d / 2 - 0.004, 1); return g;
  }
  if (kind === "arch") {
    const a = 0.3 * w, s = new THREE.Shape(), b = 0.05; s.moveTo(-w / 2 + b, -h / 2 + b); s.lineTo(-a, -h / 2 + b); s.lineTo(-a, -h / 2 + 0.16); s.absarc(0, -h / 2 + 0.16, a, PI, 0, true); s.lineTo(a, -h / 2 + b); s.lineTo(w / 2 - b, -h / 2 + b); s.lineTo(w / 2 - b, h / 2 - b); s.lineTo(-w / 2 + b, h / 2 - b); s.closePath(); g.add(flat(s, d, color, b));
    const th = h - a - 0.22, geo = new THREE.PlaneGeometry(w * 0.9, th), m = { geo, mat: words(name, w * 0.9, th, inkOn(color), big), y: h / 2 - th / 2 - 0.05 }; say(m, d / 2 + 0.004); say(m, -d / 2 - 0.004, 1); return g;
  }
  g.add(boxy(w, h, d, color));
  if (name) { const geo = new THREE.PlaneGeometry(w * 0.9, h * 0.86), m = { geo, mat: words(name, w * 0.9, h * 0.86, inkOn(color), big) }; say(m, d / 2 + 0.004); say(m, -d / 2 - 0.004, 1); }
  return g;
}

/* ---------- 1. the tower ----------
   Every plank rests on things that are its prerequisites in gap_detector.py. */
const TOWER = [
  ["Linear Algebra", "box", -1.62, 1.4, 1.2, "yellow", 0], ["Probability & Statistics", "round", 0.02, 1.2, 1.2, "white", 0], ["Calculus", "box", 1.62, 1.4, 1.2, "green", 0],
  ["Neural Networks", "box", 0, 5, 0.6, "blue", 1.2],
  ["Attention Mechanisms", "box", -1.42, 1.6, 1.1, "pink", 1.8], ["Matrix Multiplication", "round", 0.06, 1.16, 1.1, "yellow", 1.8], ["Vectors & Embeddings", "box", 1.42, 1.5, 1.1, "white", 1.8],
  ["Transformers", "box", 0.08, 4.4, 0.6, "red", 2.9],
  ["Tokenization", "round", -1.0, 1.3, 1, "green", 3.5], ["Probability Distributions", "box", 0.98, 1.6, 1, "yellow", 3.5],
  ["LLMs", "box", -0.04, 3.6, 0.55, "white", 4.5],
  ["Context Windows", "arch", -0.78, 1.66, 1.15, "blue", 5.05], ["API Usage", "box", 0.84, 1.16, 1.15, "pink", 5.05],
  ["Prompt Engineering", "roof", 0, 3.5, 1.4, "yellow", 6.2],
];
const ROWS = [...new Set(TOWER.map((t) => t[6]))];
export function tower(canvas, { told }) {
  const D = 1.35, view = new View(canvas, { tilt: 0.1, fov: 22, shadow: 10, sun: -7, box: (w) => (w > 900 ? [-9.6, 5, -1.15, 8.35] : [-2.9, 2.9, -0.5, 7.95]) });
  const all = TOWER.map(([name, kind, x, w, h, color, y], i) => {
    const o = block({ kind, w, h, d: kind === "round" ? w : D, color, name, big: h < 0.7 ? 0.42 : 0.3 }), ry = kind === "round" ? 0 : [0.05, 0, -0.04, 0.015, 0.06, 0, -0.05, -0.02, 0, 0.04, 0.02, -0.05, 0.06, 0.01][i];
    o.userData = { pick: true, i, name, kind, w, h, d: D, home: new THREE.Vector3(x, y + h / 2, 0), turn: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)) };
    o.position.copy(o.userData.home); o.quaternion.copy(o.userData.turn); view.scene.add(o); return o;
  });
  const place = () => { view.scene.position.x = 0; };
  view.onFit = place;
  let R, world, bodies = [], drive = null, pulled = null, quiet = 0, clock = 0, judged = true, anim = null, idle = 0, hover = null, wanted = null, waiting = null;
  const load = () => (wanted ??= import("https://cdn.jsdelivr.net/npm/@dimforge/rapier3d-compat@0.12.0/rapier.es.js").then(async (m) => { const r = m.default?.init ? m.default : m; await r.init(); R = r; }).catch((e) => { wanted = null; throw e; }));
  const build = () => {
    world = new R.World({ x: 0, y: -19, z: 0 }); world.timestep = 1 / 90;
    const wall = (x, y, z, a, b, c) => world.createCollider(R.ColliderDesc.cuboid(a, b, c).setTranslation(x, y, z).setFriction(y < 0 ? 0.9 : 0).setFrictionCombineRule(y < 0 ? R.CoefficientCombineRule.Average : R.CoefficientCombineRule.Min));
    const x0 = view.cx - view.vw / 2 + (view.w > 900 ? 0.4 * view.vw : 0.3), x1 = view.cx + view.vw / 2 - 0.4;
    wall(0, -1, 0, 40, 1, 20); wall(x0 - 1, 5, 0, 1, 20, 20); wall(x1 + 1, 5, 0, 1, 20, 20); wall(0, 5, -4, 40, 20, 1); wall(0, 5, 4.5, 40, 20, 1);
    bodies = all.map((o) => {
      const { kind, w, h, d } = o.userData, p = o.position, q = o.quaternion, b = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(p.x, p.y, p.z).setRotation(q).setAngularDamping(0.35).setCcdEnabled(true)), e = 0.004;
      const add = (c) => world.createCollider(c.setFriction(0.62).setRestitution(0.08).setDensity(1), b);
      if (kind === "round") add(R.ColliderDesc.cylinder(h / 2 - e, w / 2)); else if (kind === "roof") add(R.ColliderDesc.convexHull(new Float32Array([-w / 2 + 0.05, -h / 2 + e, -d / 2, w / 2 - 0.05, -h / 2 + e, -d / 2, 0, h / 2, -d / 2, -w / 2 + 0.05, -h / 2 + e, d / 2, w / 2 - 0.05, -h / 2 + e, d / 2, 0, h / 2, d / 2])));
      else if (kind === "arch") { add(R.ColliderDesc.cuboid(0.1 * w, h / 2 - e, d / 2).setTranslation(-0.4 * w, 0, 0)); add(R.ColliderDesc.cuboid(0.1 * w, h / 2 - e, d / 2).setTranslation(0.4 * w, 0, 0)); add(R.ColliderDesc.cuboid(0.3 * w, 0.15, d / 2).setTranslation(0, h / 2 - 0.15 - e, 0)); }
      else add(R.ColliderDesc.cuboid(w / 2, h / 2 - e, d / 2));
      return b;
    });
  };
  // With a leg gone the tower sways towards the hole; what happens next is up to gravity
  const lean = ({ o, side }) => { if (o.userData.w > 3) side = o.userData.i % 2 ? 1 : -1; const y0 = o.userData.home.y + o.userData.h / 2; if (side) all.forEach((q, i) => { const up = q.userData.home.y - y0; if (q !== o && up > 0 && y0 < 5) { const v = bodies[i].linvel(); const row = ROWS.indexOf(TOWER[i][6]) - ROWS.indexOf(TOWER[o.userData.i][6]), sway = row % 2 ? side : -side; bodies[i].setLinvel({ x: v.x + side * 0.4 * up ** 0.8 + sway * (1.9 + 0.25 * row), y: v.y, z: v.z + (i % 3 - 0.8) * 0.8 }, true); } }); if (side) { slip(0.04); loose = 2; } };
  const slip = (f) => bodies.forEach((b) => { for (let c = 0; c < b.numColliders(); c++) b.collider(c).setFriction(f); });
  const start = () => { if (!world) build(); bodies.forEach((b) => b.wakeUp()); quiet = clock = 0; judged = false; wake(); };
  const judge = () => {
    judged = true; const down = all.filter((o) => o !== pulled && o.userData.home.y - o.position.y > 0.3).length;
    told({ name: pulled?.userData.name, down, left: all.length - 1 });
  };
  async function yank(o) {
    if (waiting) return; waiting = o; wake(); told({ name: o.userData.name });
    try { await load(); while (anim) await new Promise((r) => setTimeout(r, 60)); } catch (e) { waiting = null; told({}); return; } // offline: the tower just stays up
    waiting = null; if (!world) { o.position.copy(o.userData.home); o.quaternion.copy(o.userData.turn); } pulled = o; const b = (start(), bodies[o.userData.i]), p = b.translation();
    const side = p.x > 0.3 ? 1 : p.x < -0.3 ? -1 : 0; drive = { o, t: 0.42, to: new THREE.Vector3(p.x + side * 1.5, p.y + 0.05, p.z + 2.5), k: 10, side };
  }
  let acc = 0, loose = 0;
  view.tick = (dt) => {
    if (anim) {
      anim.t += dt; let live = false;
      all.forEach((o, i) => { const u = o.userData, t = clamp((anim.t - i * anim.gap) / anim.len, 0, 1); if (t < 1) live = true; anim.step(o, u, t, i); });
      if (!live) { all.forEach((o) => { o.position.copy(o.userData.home); o.quaternion.copy(o.userData.turn); }); anim = null; } return true;
    }
    if (waiting && !world) { const u = waiting.userData; idle += dt; waiting.position.z = u.home.z + 0.3; waiting.rotation.y = sin(idle * 26) * 0.05; return true; } // tugging while the physics loads
    if (world) {
      acc = min(acc + dt, 0.05);
      while (acc > 1 / 90) {
        acc -= 1 / 90;
        if (drive) {
          const b = bodies[drive.o.userData.i], p = b.translation(), v = new THREE.Vector3(drive.to.x - p.x, drive.to.y - p.y, drive.to.z - p.z).multiplyScalar(drive.k).clampLength(0, 15), a = b.angvel();
          b.setLinvel(v, true); b.setAngvel({ x: a.x * 0.8, y: a.y * 0.8, z: a.z * 0.8 }, true);
          if (drive.t === undefined && !drive.leaned && drive.o.position.distanceTo(drive.o.userData.home) > 1.2) { const x = drive.o.userData.home.x; drive.leaned = leaned = true; lean({ o: drive.o, side: x > 0.3 ? 1 : x < -0.3 ? -1 : 0 }); }
          if (drive.t !== undefined && (drive.t -= 1 / 90) <= 0) { b.setLinvel({ x: v.x * 0.5, y: 0, z: v.z * 0.35 }, true); lean(drive); drive = null; }
        }
        world.step(); quiet += 1 / 90; if (loose > 0 && (loose -= 1 / 90) <= 0) slip(0.5);
      }
      let moving = !!drive;
      bodies.forEach((b, i) => { if (!b.isSleeping()) { const v = b.linvel(); if (hypot(v.x, v.y, v.z) > 0.06) moving = true; } all[i].position.copy(b.translation()); all[i].quaternion.copy(b.rotation()); });
      clock += dt; if (moving) quiet = 0;
      if (!judged && !drive && clock > 1 && (quiet > 0.35 || clock > 4.5)) judge();
      return moving || quiet < 1.2;
    }
    if (still.matches) return false;
    // nobody has touched it yet: one block peeks out, asking to be pulled
    idle += dt; const t = idle % 4.2, o = all[0], u = o.userData, k = t < 0.9 ? sin(t / 0.9 * PI) : 0; o.position.z = u.home.z + k * 0.42; o.rotation.y = 0.05 + k * 0.08 * sin(t * 22); return true;
  };
  const drop = () => { anim = { t: 0, len: 0.62, gap: 0.075, step: (o, u, t) => { o.visible = t > 0; o.position.copy(u.home); o.position.y += (1 - bounce(t)) * 7; } }; if (still.matches) anim.len = anim.gap = 0.001; wake(); };
  const restack = () => {
    if (!world) return; drive = null; world.free(); world = null; bodies = []; pulled = null; judged = true; idle = -1.5;
    all.forEach((o) => { o.userData.from = o.position.clone(); o.userData.spin = o.quaternion.clone(); });
    anim = { t: 0, len: still.matches ? 0.001 : 0.6, gap: still.matches ? 0 : 0.07, step: (o, u, t) => { const k = inOut(t); o.position.lerpVectors(u.from, u.home, k); o.position.y += sin(k * PI) * 1.1; o.position.z += sin(k * PI) * 1.6; o.quaternion.slerpQuaternions(u.spin, u.turn, k); } };
    told({}); wake();
  };
  let press = null, leaned = false; const ready = () => load().catch(() => {});
  canvas.addEventListener("pointerdown", async (e) => {
    const h = view.hit(e, all); if (!h || anim) return; press = { o: h.o, x: e.clientX, y: e.clientY, z: h.o.position.z, off: h.at.clone().sub(h.o.position), drag: false }; ready();
    if (e.pointerType === "mouse") canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointermove", (e) => {
    if (press && (press.drag || (e.pointerType === "mouse" && hypot(e.clientX - press.x, e.clientY - press.y) > 7)) && R) {
      if (!press.drag) { press.drag = true; pulled = press.o; start(); leaned = press.o.position.distanceTo(press.o.userData.home) > 0.6; told({ name: press.o.userData.name }); }
      const z = 2.4, ray = view.aim(e).ray, t = (z - ray.origin.z) / ray.direction.z, to = ray.origin.clone().addScaledVector(ray.direction, t); to.sub(press.off); to.z = z; to.y = max(to.y, press.o.userData.h / 2); drive = { o: press.o, to, k: 11, leaned }; wake(); return;
    }
    const h = view.hit(e, all); if (h?.o !== hover) { hover = h?.o; canvas.style.cursor = hover ? "grab" : ""; }
  });
  const up = (e) => { if (!press) return; if (press.drag) { const x = press.o.userData.home.x; drive = leaned || !drive ? null : { ...drive, t: 0.42, side: x > 0.3 ? 1 : x < -0.3 ? -1 : 0 }; quiet = clock = 0; judged = false; } else if (e.type === "pointerup") yank(press.o); press = null; };
  canvas.addEventListener("pointerup", up); canvas.addEventListener("pointercancel", up);
  const when = window.requestIdleCallback || ((f) => setTimeout(f, 900)); when(ready, { timeout: 1500 });
  drop();
  return { names: TOWER.map((t) => t[0]), pull: (i) => yank(all[i]), restack, view };
}

/* ---------- 2. the abacus and the two piles ---------- */
const glide = (o, k, dt) => { const g = 1 - Math.exp(-dt * k); let m = 0; for (const a of "xyz") { const d = o.userData.to[a] - o.position[a]; m = max(m, abs(d)); o.position[a] += d * (still.matches ? 1 : g); } return m > 0.002; };
export function abacus(canvas, { rows, change }) {
  const view = new View(canvas, { tilt: 0.12, fov: 18, shadow: 6, box: () => [-5.15, 3.95, -0.3, 5.25] }), count = rows.map((r) => r.right), Y = [3.95, 2.55, 1.15], beads = [], group = new THREE.Group(); view.scene.add(group);
  const post = boxy(0.42, 5, 0.75, "blue", 0.12); post.position.set(3.35, 2.5, 0); group.add(post); const board = boxy(1.75, 5, 0.75, "blue", 0.12); board.position.set(-4.05, 2.5, 0); group.add(board);
  rows.forEach((r, j) => { const t = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.5), words(r.name, 1.5, 0.5, "#fff6e6", 0.34)); t.position.set(-4.05, Y[j], 0.38); group.add(t); });
  for (const y of [0.22, 4.82]) { const p = boxy(8.5, 0.44, 0.95, "blue", 0.12); p.position.set(-0.7, y, 0); group.add(p); }
  const bead = new THREE.LatheGeometry(Array.from({ length: 25 }, (_, i) => { const a = -PI / 2 + i / 24 * PI; return new THREE.Vector2(0.1 + 0.46 * Math.pow(cos(a), 0.72), 0.31 * sin(a)); }), 40); bead.rotateZ(PI / 2);
  rows.forEach((r, j) => {
    const rod = solid(new THREE.CylinderGeometry(0.07, 0.07, 6.5, 16), "white"); rod.rotation.z = PI / 2; rod.position.y = Y[j]; group.add(rod);
    for (let i = 0; i < 5; i++) { const b = solid(bead, r.color); b.userData = { pick: true, i, j, to: new THREE.Vector3(0, Y[j], 0) }; beads.push(b); group.add(b); }
  });
  const aim = (j, i) => (i >= 5 - count[j] ? 2.76 - (4 - i) * 0.64 : -2.76 + i * 0.64);
  const set = (jump) => { beads.forEach((b) => { const { i, j, to } = b.userData; to.x = aim(j, i); if (jump) b.position.copy(to); }); view.dirty = true; wake(); };
  view.tick = (dt) => { let live = false; beads.forEach((b) => { const x = b.position.x; if (glide(b, 13, dt)) live = true; b.rotation.x += (b.position.x - x) * 1.6; }); return live; };
  canvas.addEventListener("click", (e) => { const h = view.hit(e, beads); if (!h) return; const { i, j } = h.o.userData, c = count[j]; count[j] = i >= 5 - c ? 4 - i : 5 - i; set(); change(j, count[j]); });
  canvas.addEventListener("pointermove", (e) => { canvas.style.cursor = view.hit(e, beads) ? "pointer" : ""; });
  set(true); return { set: (j, n) => { count[j] = n; set(); }, view };
}
export function piles(canvas) {
  const view = new View(canvas, { tilt: 0.1, fov: 18, shadow: 6, box: () => [-3.65, 3.65, -0.35, 5.3] }), H = 0.74, colors = ["yellow", "white", "green", "blue", "red"]; let set = [], top = null, t = 9;
  const base = (x) => { const p = boxy(3.35, 0.2, 1.7, "ink", 0.08); p.position.set(x, 0.1, 0); view.scene.add(p); }; base(-1.83); base(1.83);
  const arrange = (gaps, jump) => {
    let a = 0, b = 0; const items = [...set].reverse(); // the first prerequisite sits highest in the list, so stack from the last
    items.forEach((o) => { const g = gaps.includes(o.userData.name), n = g ? b++ : a++; o.userData.to.set((g ? 1.83 : -1.83) + (n % 2 ? 0.05 : -0.04), 0.2 + H / 2 + n * H, 0); if (g !== o.userData.gap) { o.userData.gap = g; o.userData.hop = jump ? 1 : 0; o.userData.from = o.position.clone(); } });
    top.userData.to.set(-1.83, 0.2 + a * H + 0.45, 0); view.dirty = true; wake();
  };
  view.tick = (dt) => {
    t += dt; let live = false;
    for (const o of [...set, top]) { if (!o) continue; const u = o.userData;
      if (u.wait > 0) { u.wait -= dt; live = true; continue; } o.visible = true;
      if (u.hop < 1 && !still.matches) { u.hop = min(1, u.hop + dt / 0.55); const k = inOut(u.hop); o.position.lerpVectors(u.from, u.to, k); o.position.z += sin(k * PI) * 1.9; o.position.y += sin(k * PI) * 0.35; o.rotation.y = sin(k * PI) * 0.5 * (u.gap ? 1 : -1); live = true; }
      else if (glide(o, 11, dt)) live = true; }
    return live;
  };
  return { view, show(topic, pre, gaps) {
    if (top?.userData.name !== topic) {
      [...set, top].forEach((o) => o && view.scene.remove(o));
      set = pre.map((name, i) => { const o = block({ w: 3, h: H - 0.01, d: 1.2, color: colors[i], name: name.replace(/ \(.*/, ""), big: 0.3 }); o.userData = { name, to: new THREE.Vector3(), gap: gaps.includes(name), hop: 1, wait: i * 0 }; view.scene.add(o); return o; });
      top = block({ w: 3.2, h: 0.9, d: 1.35, color: "pink", name: topic, big: 0.4 }); top.userData = { name: topic, to: new THREE.Vector3(), hop: 1 }; view.scene.add(top); arrange(gaps, true);
      [...set].reverse().concat(top).forEach((o, i) => { o.position.copy(o.userData.to); o.position.y += still.matches ? 0 : 4.5 + i * 0.7; });
    } else arrange(gaps);
  } };
}

/* ---------- 3. the shape sorter ---------- */
const poly = (n, r, turn = 0, r2 = r) => { const s = new THREE.Shape(), m = r2 === r ? n : n * 2; for (let i = 0; i < m; i++) { const a = turn + i / m * 2 * PI, q = i % 2 && r2 !== r ? r2 : r; s[i ? "lineTo" : "moveTo"](q * cos(a), q * sin(a)); } s.closePath(); return s; };
const plus = (r, k) => { const s = new THREE.Shape(); [[-k, r], [k, r], [k, k], [r, k], [r, -k], [k, -k], [k, -r], [-k, -r], [-k, -k], [-r, -k], [-r, k], [-k, k]].forEach(([x, y], i) => s[i ? "lineTo" : "moveTo"](x, y)); s.closePath(); return s; };
const disc = (r) => { const s = new THREE.Shape(); s.absarc(0, 0, r, 0, PI * 2); return s; };
const CUTS = [(r) => poly(5, r * 1.2, PI / 2, r * 0.62), (r) => disc(r * 0.98), (r) => poly(4, r * 1.26, PI / 4), (r) => poly(6, r * 1.08, 0), (r) => poly(3, r * 1.26, PI / 2), (r) => plus(r, r * 0.4)];
const CUT_COLORS = ["red", "green", "blue", "white", "pink", "yellow"];
export function sorter(canvas, { pick }) {
  const view = new View(canvas, { tilt: 0.2, fov: 20, shadow: 7, box: () => [-4.1, 4.1, -1.75, 4.75] }), W = 6.6, HH = 4.1, at = (i) => [(i % 3 - 1) * 2.02, i < 3 ? 2.98 : 1.2];
  const face = new THREE.Shape(); { const x = W / 2, r = 0.35; face.moveTo(-x + r, 0.05); face.lineTo(x - r, 0.05); face.quadraticCurveTo(x, 0.05, x, 0.05 + r); face.lineTo(x, HH - r); face.quadraticCurveTo(x, HH, x - r, HH); face.lineTo(-x + r, HH); face.quadraticCurveTo(-x, HH, -x, HH - r); face.lineTo(-x, 0.05 + r); face.quadraticCurveTo(-x, 0.05, -x + r, 0.05); }
  CUTS.forEach((f, i) => { const [x, y] = at(i); face.holes.push(new THREE.Path(f(0.66).getPoints(40).reverse().map((p) => new THREE.Vector2(p.x + x, p.y + y - (i === 4 ? 0.14 : 0))))); });
  const front = flat(face, 0.4, "wood", 0.04); front.position.z = -0.2; view.scene.add(front);
  const inside = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.3, HH - 0.3), paint("ink")); inside.position.set(0, HH / 2, -1.6); view.scene.add(inside);
  const lid = boxy(W, 0.22, 2, "wood", 0.1); lid.position.set(0, HH - 0.1, -1.3); view.scene.add(lid);
  const pieces = CUTS.map((f, i) => {
    const o = new THREE.Group(), m = flat(f(0.53), 0.55, CUT_COLORS[i], 0.05); if (i === 4) m.position.y = -0.12; o.add(m); const [hx, hy] = at(i), x = (i - 2.5) * 1.2;
    o.userData = { pick: true, i, rest: new THREE.Vector3(x, 0.3, 2.1 + (i % 2) * 0.5), hole: new THREE.Vector3(hx, hy, 0.45), in: 0, want: 0, lie: new THREE.Quaternion().setFromEuler(new THREE.Euler(-1.18, 0, (i * 1.7) % 1 - 0.5)) };
    view.scene.add(o); return o;
  });
  const pose = (o) => {
    const u = o.userData, t = u.in, a = inOut(clamp(t / 0.6, 0, 1)), b = easeOut(clamp((t - 0.6) / 0.4, 0, 1)); // over to the hole, then halfway through it
    o.position.lerpVectors(u.rest, u.hole, a); o.position.z += sin(a * PI) * 0.9 - b * 0.5; o.position.y += sin(a * PI) * 0.5; o.quaternion.slerpQuaternions(u.lie, new THREE.Quaternion(), a);
  };
  pieces.forEach(pose);
  view.tick = (dt) => { let live = false; pieces.forEach((o) => { const u = o.userData; if (u.in !== u.want) { u.in = still.matches ? u.want : u.want ? min(1, u.in + dt / 0.75) : max(0, u.in - dt / 0.6); pose(o); live = true; } }); return live; };
  canvas.addEventListener("click", (e) => { const h = view.hit(e, pieces); if (h) pick(h.o.userData.i); });
  canvas.addEventListener("pointermove", (e) => { canvas.style.cursor = view.hit(e, pieces) ? "pointer" : ""; });
  return { view, choose(i) { pieces.forEach((o, j) => (o.userData.want = +(i === j))); wake(); } };
}

/* ---------- 4. the train ---------- */
export function train(canvas) {
  const GAP = 2.6, n = 6, view = new View(canvas, { tilt: 0.13, fov: 12, shadow: 10, box: () => [-GAP / 2, (n - 0.5) * GAP, -0.35, 2.95] }), cars = [], wheels = [], all = new THREE.Group(); view.scene.add(all);
  const wheel = (g, x, r, color) => { for (const z of [0.62, -0.62]) { const w = new THREE.Group(), a = solid(new THREE.CylinderGeometry(r, r, 0.18, 32), color), b = solid(new THREE.CylinderGeometry(r * 0.35, r * 0.35, 0.24, 20), "white"), c = solid(new THREE.SphereGeometry(r * 0.12, 12, 8), "ink"); a.rotation.x = b.rotation.x = PI / 2; c.position.set(r * 0.66, 0, z > 0 ? 0.09 : -0.09); w.add(a, b, c); w.position.set(x, r, z); w.userData.r = r; g.add(w); wheels.push(w); } };
  const put = (g, m, x, y, z = 0) => { m.position.set(x, y, z); g.add(m); return m; }, tube = (r, h, c, r2 = r) => solid(new THREE.CylinderGeometry(r, r2, h, 32), c);
  for (let i = 0; i < n; i++) { const g = new THREE.Group(); g.position.x = i * GAP; all.add(g); cars.push(g); }
  { const g = cars[0]; put(g, boxy(2.2, 0.3, 1.1, "blue"), 0, 0.55); const b = put(g, tube(0.48, 1.25, "red"), -0.38, 1.16); b.rotation.z = PI / 2; const nose = put(g, tube(0.5, 0.14, "yellow"), -1.0, 1.16); nose.rotation.z = PI / 2; put(g, tube(0.2, 0.5, "yellow", 0.13), -0.68, 1.85); put(g, solid(new THREE.SphereGeometry(0.17, 24, 16), "white"), -0.1, 1.66); put(g, boxy(0.95, 1.3, 1.05, "green"), 0.62, 1.32); put(g, boxy(1.2, 0.16, 1.3, "yellow"), 0.62, 2.04); put(g, boxy(0.46, 0.46, 1.08, "white", 0.06), 0.62, 1.55); wheel(g, 0.66, 0.46, "yellow"); wheel(g, -0.28, 0.32, "yellow"); wheel(g, -0.92, 0.32, "yellow"); }
  ["yellow", "green", "red", "pink", "white"].forEach((c, k) => { const g = cars[k + 1]; put(g, boxy(2.1, 0.34, 1.15, c), 0, 0.66); put(g, boxy(0.6, 0.12, 0.2, "ink", 0.04), -1.3, 0.6); wheel(g, -0.62, 0.34, c === "red" ? "white" : "red"); wheel(g, 0.62, 0.34, c === "red" ? "white" : "red"); });
  { const g = cars[1]; put(g, tube(0.36, 0.14, "ink"), 0, 0.9); put(g, tube(0.09, 0.75, "ink"), 0, 1.25); put(g, solid(new THREE.SphereGeometry(0.44, 32, 24), "red"), 0, 1.98); const r = put(g, solid(new THREE.TorusGeometry(0.44, 0.05, 12, 40), "white"), 0, 1.92); r.rotation.x = PI / 2; }
  { const g = cars[2]; put(g, boxy(1.75, 1.35, 0.12, "wood", 0.05), 0, 1.55); put(g, boxy(1.55, 1.15, 0.12, "white", 0.03), 0, 1.55, 0.04); const p = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.9), words("2 + 2 = 4", 1.5, 0.9, "#2340f5", 0.34)); put(g, p, 0, 1.56, 0.106); const pen = put(g, tube(0.06, 0.7, "pink"), 0.6, 0.93, 0.34); pen.rotation.z = PI / 2 - 0.1; }
  { const g = cars[3]; [["blue", 0.3, 0], ["yellow", 0.26, 0.12], ["green", 0.3, -0.1]].reduce((y, [c, h, r]) => { const b = put(g, boxy(1.5, h, 0.95, c, 0.05), 0, y + h / 2); b.rotation.y = r; const p = put(g, boxy(1.44, h * 0.62, 0.95, "white", 0.02), 0.06, y + h / 2, 0.02); p.rotation.y = r; return y + h; }, 0.83); const a = put(g, solid(new THREE.SphereGeometry(0.27, 28, 20), "red"), 0.1, 1.95); a.scale.y = 0.9; const s = put(g, tube(0.025, 0.2, "ink"), 0.12, 2.24); s.rotation.z = -0.2; }
  { const g = cars[4]; const c = put(g, tube(0.68, 0.36, "blue"), 0, 1.6); c.rotation.x = PI / 2; const f = put(g, tube(0.56, 0.38, "white"), 0, 1.6); f.rotation.x = PI / 2; const h1 = put(g, boxy(0.09, 0.42, 0.05, "ink", 0.02), 0, 1.78, 0.21); h1.position.x = 0; const h2 = put(g, boxy(0.32, 0.09, 0.05, "ink", 0.02), 0.14, 1.6, 0.21); h2.rotation.z = 0; for (const x of [-0.42, 0.42]) { const b = put(g, solid(new THREE.SphereGeometry(0.2, 24, 16), "yellow"), x, 2.22); b.scale.y = 0.75; const l = put(g, tube(0.06, 0.3, "ink"), x, 0.98); l.rotation.z = x * 0.8; } }
  { const g = cars[5]; [["Groq", "red", -0.5, 1.2], ["NVIDIA", "green", 0.5, 1.2], ["Ollama", "blue", 0, 2.02]].forEach(([t, c, x, y]) => { const b = block({ w: 0.95, h: 0.78, d: 0.8, color: c, name: t, big: 0.26 }); b.rotation.y = x * 0.12; put(g, b, x, y); }); }
  let x = still.matches ? 0 : 19, v = 0, rest = 0; all.position.x = x;
  view.onSeen = () => wake();
  view.tick = (dt) => {
    if (still.matches) return false; const want = 0; if (abs(x - want) < 0.004 && abs(v) < 0.01) return false;
    const nx = mix(x, want, 1 - Math.exp(-dt * 1.7)); const d = nx - x; x = nx; all.position.x = x; v = d / dt; wheels.forEach((w) => (w.rotation.z -= d / w.userData.r)); cars.forEach((c, i) => (c.position.y = abs(sin(x * 3 + i)) * 0.03 * min(1, abs(v)))); return true;
  };
  return { view };
}
