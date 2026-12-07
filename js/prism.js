// The prism: a pinned 3D scroll scene. One section of the city's page fans out into the
// five sites Liquid builds for five readers, the prints merge back into one, and that
// one splits into the four layers the agents own (paper and layout from architect,
// words from plain_writer, numbers held by the fact lock), then closes again.
// Built from real DOM text in CSS 3D, so every print stays crisp and readable.
import { MORPHS } from "./morph-data.js";

const W = 540;
const H = 680;
const SHRINK = 0.74;
const HERO = 3; // the print that splits into layers (lime: reads well on the dark page) // the illustration sizes in MORPHS were drawn for a larger card
const LAYERS = [
  ["paper", "Design", "palette · type · shape", "architect"],
  ["layout", "Layout", "grid · blocks · buttons", "architect"],
  ["words", "Words", "language · reading level", "plain_writer"],
  ["facts", "Numbers", "locked · never rewritten", "fact lock"],
];
const FACT_RE = /([$€£]?\d[\d,.:\-]*\d|[$€£]?\d)/g;

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

function facts(parent, text) {
  let last = 0;
  for (const m of text.matchAll(FACT_RE)) {
    if (m.index > last) parent.append(document.createTextNode(text.slice(last, m.index)));
    parent.append(el("span", "fact", m[0]));
    last = m.index + m[0].length;
  }
  if (last < text.length) parent.append(document.createTextNode(text.slice(last)));
}

// One print of the section: a small site of its own (kind = the architect's layout).
function lines(parent, text, facts_) {
  let list = null;
  for (const line of text.split("\n")) {
    const step = line.match(/^\d+\.\s+(.*)$/);
    if (step) {
      if (!list) { list = el("ol"); parent.append(list); }
      const li = el("li");
      facts_(li, step[1]);
      list.append(li);
    } else {
      list = null;
      const p = el("p");
      facts_(p, line);
      parent.append(p);
    }
  }
}

function print(v, cls) {
  const card = el("div", `${cls} k-${v.kind || "doc"}`);
  const st = v.style;
  card.lang = st.lang;
  card.dir = st.dir;
  card.style.cssText = `--bg:${st.bg};--fg:${st.fg};--accent:${st.accent};font-family:${st.font};font-size:${Math.round(st.size * SHRINK)}px;line-height:${st.lh};width:${W}px;height:${H}px;`;
  const head = el("div", "pc-head");
  head.append(el("p", "pc-tag", v.tag), el("span", "pc-ui pc-kind", v.site || ""));
  const title = el("h3", "pc-title", v.title);
  title.style.fontSize = `${Math.round(st.titleSize * SHRINK)}px`;
  const body = el("div", "pc-body");
  const kind = v.kind || "doc";
  if (kind === "bento") {
    // Each line becomes a tile; a call tile closes the grid.
    body.classList.add("pc-grid");
    v.text.split("\n").forEach((line, i) => {
      const t = el("div", `pc-ui pc-tile${i === 0 ? " is-wide" : ""}`);
      const p = el("p");
      facts(p, line.replace(/^\d+\.\s+/, ""));
      t.append(p);
      body.append(t);
    });
    body.append(el("div", "pc-ui pc-tile pc-btn", `☎ ${v.call}`));
  } else {
    lines(body, v.text, facts);
  }
  const parts = [head];
  if (kind === "wizard") {
    const prog = el("div", "pc-ui pc-prog");
    prog.append(el("i", "is-on"), el("i"), el("i"), el("span", "", v.step));
    parts.push(prog);
  }
  if (kind === "alert") parts.push(el("div", "pc-ui pc-alert", v.alert));
  parts.push(title, body);
  if (kind === "story" || kind === "alert") parts.push(el("div", "pc-ui pc-btn", `☎ ${v.call}`));
  if (kind === "wizard") {
    const row = el("div", "pc-row");
    row.append(el("span", "pc-ui pc-btn", v.yes), el("span", "pc-ui pc-btn is-ghost", v.no));
    parts.push(row);
  }
  const lock = el("span", "pc-lock", "6 numbers locked");
  card.append(...parts, lock);
  return card;
}

export function startPrism(section, { gsap, ScrollTrigger, reduce }) {
  const world = section.querySelector(".prism-world");
  const stage = section.querySelector(".prism-stage");
  if (!world || !stage) return;

  const cards = MORPHS.map((v, i) => {
    const c = print(v, "pcard");
    c.dataset.i = String(i);
    world.append(c);
    return c;
  });
  // The four layers are four identical renders of one print, each showing only its part,
  // so they line up pixel for pixel when they close.
  const hero = MORPHS[HERO];
  const layers = LAYERS.map(([key, name, what, who]) => {
    const c = print(hero, `player l-${key}`);
    c.append(el("i", "player-anchor"));
    world.append(c);
    return c;
  });
  // Labels live flat in the stage (crisp, readable), pinned each frame beside their layer.
  const tagBox = el("div", "prism-tags");
  stage.append(tagBox);
  const tags = LAYERS.map(([key, name, what, who]) => {
    const t = el("div", `prism-tag t-${key}`);
    t.append(el("b", "", name), el("span", "", what), el("em", "", who));
    tagBox.append(t);
    return t;
  });
  const placeTags = () => {
    const sb = stage.getBoundingClientRect();
    layers.forEach((l, i) => {
      const a = l.querySelector(".player-anchor").getBoundingClientRect();
      tags[i].style.transform = `translate(${a.left - sb.left}px, ${a.top - sb.top}px)`;
    });
  };

  const fit = () => {
    const r = stage.getBoundingClientRect();
    const s = Math.min(1, r.width / (W + 600), r.height / (H + 470));
    world.parentElement.style.setProperty("--s", String(Math.max(0.42, s)));
  };
  fit();
  window.addEventListener("resize", fit);

  const lines = [...section.querySelectorAll(".prism-line")];
  const dots = [...section.querySelectorAll(".prism-steps li")];
  let step = -1;
  const setStep = (n) => {
    if (n === step) return;
    step = n;
    lines.forEach((l, i) => l.classList.toggle("is-on", i === n));
    dots.forEach((d, i) => d.classList.toggle("is-on", i <= n));
  };
  setStep(0);

  if (reduce || !gsap || !ScrollTrigger) {
    // A still: the five prints fanned in 3D, no scroll scene.
    section.classList.add("is-still");
    cards.forEach((c, i) => gsap?.set(c, { z: (i - 2) * 120, x: (i - 2) * 70, rotateZ: (i - 2) * 3 }));
    gsap?.set(world, { rotateX: 52, rotateZ: -30, scale: 0.8 });
    layers.forEach((l) => { l.style.display = "none"; });
    return;
  }

  gsap.set(world, { rotateX: 0, rotateZ: 0, scale: 1 });
  cards.forEach((c, i) => gsap.set(c, { z: i === 0 ? 4 : -i, opacity: 1 }));
  gsap.set(layers, { z: 0, opacity: 0 });
  gsap.set(tags, { opacity: 0 });

  const allFacts = section.querySelectorAll(".pcard .fact");
  const tl = gsap.timeline({ defaults: { ease: "power2.inOut" } });
  // 0 → 1.4: tilt into space; the prints rise into a stack
  tl.to(world, { rotateX: 56, rotateZ: -34, scale: 0.78, duration: 1.4 }, 0);
  cards.forEach((c, i) => tl.to(c, { z: (i - 2) * 150, rotateZ: (i - 2) * 4, duration: 1.4 }, 0.05 * i));
  // 1.4 → 3.4: the stack fans out sideways, every print readable, numbers pulse together
  cards.forEach((c, i) => tl.to(c, { x: (i - 2) * 150, y: (i - 2) * -40, duration: 1.4 }, 1.4 + 0.06 * i));
  tl.to(world, { rotateZ: -24, rotateX: 50, duration: 2 }, 1.4);
  tl.fromTo(allFacts, { "--glow": 0 }, { "--glow": 1, duration: 0.5, yoyo: true, repeat: 1, ease: "sine.inOut" }, 2.6);
  // 3.4 → 5.2: they slam into one print, which turns to face you
  cards.forEach((c, i) => tl.to(c, { x: 0, y: 0, z: i === HERO ? 6 : i * -0.5, rotateZ: 0, duration: 1, ease: "expo.inOut" }, 3.4 + (4 - i) * 0.07));
  tl.to(cards.filter((_, i) => i !== HERO), { opacity: 0, duration: 0.3 }, 4.5);
  tl.to(world, { rotateX: 0, rotateZ: 0, scale: 1, duration: 0.8, ease: "expo.inOut" }, 4.4);
  // 5.2 → 7.4: the print splits into the agents' four layers
  tl.set(layers, { opacity: 1 }, 5.2);
  tl.set(cards, { opacity: 0 }, 5.21);
  tl.to(world, { rotateX: 58, rotateZ: -22, scale: 0.72, duration: 0.9 }, 5.25);
  layers.forEach((l, i) => tl.to(l, { z: (i - 1.5) * 230, duration: 1.2, ease: "expo.out" }, 5.9 + i * 0.08));
  tl.fromTo(layers, { "--wire": 0 }, { "--wire": 1, duration: 0.6 }, 5.9);
  tl.to(tags, { opacity: 1, duration: 0.5, stagger: 0.08 }, 6.3);
  // 7.4 → 9.2: the layers close; only the numbers glow as the page faces you again
  tl.to(tags, { opacity: 0, duration: 0.3 }, 7.5);
  layers.forEach((l, i) => tl.to(l, { z: 0, duration: 0.9, ease: "expo.inOut" }, 7.6 + (3 - i) * 0.06));
  tl.to(layers, { "--wire": 0, duration: 0.5 }, 8.2);
  tl.to(world, { rotateX: 0, rotateZ: 0, scale: 1, duration: 0.9, ease: "expo.inOut" }, 8.2);
  tl.fromTo(section.querySelectorAll(".player.l-facts .fact"), { "--glow": 0 }, { "--glow": 1, duration: 0.5 }, 8.8);
  tl.to({}, { duration: 0.6 }, 9.2);

  const marks = [0, 0.6, 3.5, 5.5, 7.7];
  // The timeline itself drives the words and labels, so they track the scrubbed motion.
  tl.eventCallback("onUpdate", () => {
    const t = tl.time();
    if (t > 5.8 && t < 7.9) placeTags();
    let n = 0;
    marks.forEach((m, i) => { if (t >= m) n = i; });
    setStep(n);
  });
  const mm = gsap.matchMedia();
  mm.add("all", () => {
    const st = ScrollTrigger.create({
      trigger: section,
      start: "top top",
      end: "+=520%",
      pin: section.querySelector(".prism-pin"),
      scrub: 0.9,
      animation: tl,
    });
    return () => st.kill();
  });
}
