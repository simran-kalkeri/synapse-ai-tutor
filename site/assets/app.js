// Synapse project site. The topics, prerequisites, scoring and drawings come from
// data.js, which site/build_data.py writes from the project's own code.
import { tower, abacus, piles, sorter, train, lights, FONT } from "./toys.js?v=39";

const S = window.SYNAPSE, $ = (id) => document.getElementById(id), root = document.documentElement;

// ── Day and night ───────────────────────────────────────────────────────────
function theme(t, save) {
  root.dataset.theme = t; const dark = t === "dark";
  if (save) try { localStorage.setItem("synapse-theme", t); } catch (e) { /* private mode */ }
  $("theme").setAttribute("aria-label", dark ? "Turn the lights on" : "Turn the lights off");
  document.querySelector('meta[name="theme-color"]').content = dark ? "#1b0c33" : "#ff6a1a";
  lights(dark);
}
$("theme").addEventListener("click", () => theme(root.dataset.theme === "dark" ? "light" : "dark", true));

// A row of buttons where one is chosen; arrow keys move along it
function choices(box, names, role, state, pick) {
  const choose = (i) => { [...box.children].forEach((b, j) => { b.setAttribute(state, String(i === j)); b.tabIndex = i === j ? 0 : -1; }); pick(i); };
  names.forEach((name, i) => {
    const b = document.createElement("button"); b.type = "button"; b.textContent = name; b.setAttribute("role", role);
    b.addEventListener("click", () => choose(i));
    b.addEventListener("keydown", (e) => {
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!step) return;
      e.preventDefault(); const n = (i + step + names.length) % names.length; choose(n); box.children[n].focus();
    });
    box.append(b);
  });
  return choose;
}

// ── The drawings ────────────────────────────────────────────────────────────
// These two draw made-up weights, so the caption says so
const NOTES = { transformer: "example weights", neural_network: "example weights" };
let scene = S.scenes[0], at = 0, timer = null; const scrub = $("scrub");
function show() {
  const f = scene.frames[at], img = $("frame"), text = f.caption.split("\n")[0].replace(/:$/, "");
  img.src = f.src; img.width = f.w; img.height = f.h; img.alt = `${scene.title}, step ${at + 1}: ${text}`;
  $("caption").textContent = text + (NOTES[scene.key] ? ` (${NOTES[scene.key]})` : "");
  scrub.value = at; scrub.style.setProperty("--at", `${(at / (scene.frames.length - 1)) * 100}%`); $("step").textContent = `${at + 1} / ${scene.frames.length}`;
}
function playing(on) {
  clearInterval(timer); timer = on ? setInterval(() => (at < scene.frames.length - 1 ? (at += 1, show()) : playing(false)), 1800) : null;
  $("play").setAttribute("aria-pressed", String(on)); $("play").setAttribute("aria-label", on ? "Pause" : "Play");
}
$("play").addEventListener("click", () => { if (!timer && at === scene.frames.length - 1) { at = 0; show(); } playing(!timer); });
scrub.addEventListener("input", () => { playing(false); at = Number(scrub.value); show(); });
choices($("reel-tabs"), S.scenes.map((s) => s.title), "tab", "aria-selected", (i) => {
  playing(false); scene = S.scenes[i]; scrub.max = scene.frames.length - 1;
  at = Math.floor(scene.frames.length * 0.6); show(); // open on a full picture, not the blank first step
})(0);

$("copy").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText($("cmd").textContent); $("copy").textContent = "Copied"; setTimeout(() => { $("copy").textContent = "Copy"; }, 1600); } catch (e) { getSelection().selectAllChildren($("cmd")); }
});

// ── The toys ────────────────────────────────────────────────────────────────
// The blocks have words painted on them, so wait for the typeface
await Promise.race([document.fonts.load(`40px ${FONT}`), new Promise((r) => setTimeout(r, 3500))]).catch(() => {});

function toys() {
  // 1. Pull a block out
  const t = tower($("tower"), { told({ name, down, left }) {
    $("restack").hidden = !name;
    $("told").textContent = !name ? "Pull a block out." : down === undefined ? `Out comes ${name}…`
      : down === 0 ? `${name} is out. Still standing, for now.` : down === left ? `You skipped ${name}. Everything came down.` : `You skipped ${name}. ${down} ${down === 1 ? "block" : "blocks"} came down with it.`;
  } });
  $("restack").addEventListener("click", () => t.restack());
  t.names.forEach((n, i) => { const b = document.createElement("button"); b.type = "button"; b.textContent = n; b.addEventListener("click", () => t.pull(i)); $("pulls").append(b); });

  // 2. The quiz: scoring from assessment.py and gap_detector.py
  const TIERS = [["easy", "Easy", "yellow"], ["intermediate", "Medium", "red"], ["hard", "Hard", "green"]], right = [5, 4, 2], topics = Object.keys(S.prerequisites), p = piles($("piles"));
  let topic = "Transformers";
  const check = () => {
    const pts = TIERS.reduce((sum, [k], j) => sum + right[j] * S.weights[k], 0), mastery = Math.trunc((pts / S.maxScore) * 100), pre = S.prerequisites[topic].prerequisites;
    const gaps = mastery < 50 ? pre : mastery < 75 ? pre.slice(0, 3) : [];
    $("pts").textContent = pts; $("level").textContent = S.levels[pts];
    $("says").textContent = gaps.length === 0 ? `You’re ready for ${topic}.` : gaps.length === pre.length ? `Build all five before ${topic}.` : `Three blocks to fix before ${topic}.`;
    p.show(topic, pre, gaps);
  };
  const a = abacus($("abacus"), { rows: TIERS.map(([, name, color], j) => ({ name, color, right: right[j] })), change(j, n) { right[j] = n; sliders[j].value = n; label(j); check(); } });
  const sliders = TIERS.map(([k, name], j) => {
    const l = document.createElement("label"); l.innerHTML = `${name} <span></span><input type="range" min="0" max="5" step="1" value="${right[j]}" aria-label="${name} questions you got right">`;
    const s = l.querySelector("input"); s.addEventListener("input", () => { right[j] = Number(s.value); a.set(j, right[j]); label(j); check(); }); $("rows").append(l); return s;
  });
  function label(j) { sliders[j].previousElementSibling.textContent = `${right[j]} of 5`; }
  TIERS.forEach((_, j) => label(j));
  choices($("topics"), topics, "radio", "aria-checked", (i) => { topic = topics[i]; check(); })(topics.indexOf(topic));

  // 3. Six ways to explain, short versions of the prompts in tutor.py
  const WAYS = [["Like I’m five", "Tiny words, short sentences and a fun comparison. No jargon at all."], ["High school", "Everyday examples, with each new word explained as it turns up."], ["College", "The proper terms, and it expects you to know the basics."], ["Researcher", "The theory, the edge cases and the maths, at PhD level."], ["Exam", "A one-line definition, then the formulas, then the mistake people make."], ["Interview", "The big picture, one real example, then why it matters."]];
  let choose; const s = sorter($("sorter"), { pick: (i) => choose(i) });
  choose = choices($("modes"), WAYS.map((w) => w[0]), "radio", "aria-checked", (i) => { s.choose(i); $("how").textContent = WAYS[i][1]; });
  choose(0);

  // 4. The train
  train($("train"));
}
try { toys(); } catch (e) { root.classList.add("no-toys"); console.error(e); }
theme(root.dataset.theme);
