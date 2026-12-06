// Motion layer: preloader, smooth scroll, split-text reveals, counters, the pinned
// morph story, the network diagram and the custom cursor. The page works without any
// of it: every effect checks for its library and for reduced motion first.
import { startHeroGL } from "./gl.js";
import { MORPHS } from "./morph-data.js";
import { App } from "./app.js";
import { DocView } from "./doc-view.js";
import { LiveEdits } from "./live-edits.js";

const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function whenLibs() {
  return new Promise((resolve) => {
    const ready = () => window.gsap && window.ScrollTrigger && window.Flip && window.Lenis;
    if (ready()) return resolve();
    window.addEventListener("load", () => resolve(), { once: true });
  });
}

// The live document renders at once, even before the motion libraries load.
const docRoot = document.querySelector("#doc");
const docView = docRoot ? new DocView(docRoot, App.page) : null;
window.LiquidDoc = docView;
window.LiquidLive = docView ? new LiveEdits(docView) : null;

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

function factNodes(parent, text) {
  const re = /([$€£]?\d[\d,.:\-]*\d|[$€£]?\d)/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > last) parent.append(document.createTextNode(text.slice(last, m.index)));
    parent.append(el("span", "fact", m[0]));
    last = m.index + m[0].length;
  }
  if (last < text.length) parent.append(document.createTextNode(text.slice(last)));
}

function renderMorph(card, variant) {
  const v = MORPHS[variant];
  card.textContent = "";
  card.dataset.variant = String(variant);
  card.lang = v.style.lang;
  card.dir = v.style.dir;
  Object.assign(card.style, { background: v.style.bg, color: v.style.fg, fontFamily: v.style.font, fontSize: `${v.style.size}px`, lineHeight: String(v.style.lh) });
  card.style.setProperty("--accent", v.style.accent);
  const tag = el("p", "mc-tag", v.tag);
  const title = el("h3", "mc-title", v.title);
  title.style.fontSize = `${v.style.titleSize}px`;
  title.style.fontFamily = v.style.font;
  const body = el("div", "mc-body");
  let list = null;
  for (const line of v.text.split("\n")) {
    const step = line.match(/^\d+\.\s+(.*)$/);
    if (step) {
      if (!list) { list = el("ol"); body.append(list); }
      const li = el("li");
      factNodes(li, step[1]);
      list.append(li);
    } else {
      list = null;
      const p = el("p");
      factNodes(p, line);
      body.append(p);
    }
  }
  const lock = el("span", "mc-lock", "6 facts locked");
  card.append(tag, title, body, lock);
  for (const f of card.querySelectorAll(".fact")) {
    f.style.background = `color-mix(in srgb, ${v.style.accent} 18%, transparent)`;
    f.style.boxShadow = `inset 0 -2px 0 ${v.style.accent}`;
  }
  return { tag, title, body, lock };
}

function splitWords(node) {
  const words = node.textContent.trim().split(/\s+/);
  node.textContent = "";
  node.setAttribute("aria-label", words.join(" "));
  const inners = [];
  words.forEach((word, i) => {
    const outer = el("span", "sw");
    outer.setAttribute("aria-hidden", "true");
    const inner = el("span", "", word);
    outer.append(inner);
    node.append(outer);
    if (i < words.length - 1) node.append(document.createTextNode(" "));
    inners.push(inner);
  });
  return inners;
}

async function init() {
  const morphCard = document.querySelector(".morph-card");
  if (morphCard) renderMorph(morphCard, 0);
  const heroState = startHeroGL(document.querySelector(".hero-gl"));

  await whenLibs();
  const { gsap, ScrollTrigger, Flip } = window;
  if (!gsap) {
    document.body.classList.remove("is-loading");
    document.querySelector(".loader")?.remove();
    return;
  }
  gsap.registerPlugin(ScrollTrigger, Flip);
  if (window.CustomEase) {
    gsap.registerPlugin(window.CustomEase);
    window.CustomEase.create("liquid", "M0,0 C0.16,1 0.3,1 1,1");
  }

  // Smooth scroll, driven by GSAP's ticker so ScrollTrigger stays in sync.
  let lenis = null;
  if (window.Lenis && !reduce) {
    lenis = new window.Lenis({ lerp: 0.09, smoothWheel: true });
    lenis.on("scroll", ScrollTrigger.update);
    gsap.ticker.add((time) => lenis.raf(time * 1000));
    gsap.ticker.lagSmoothing(0);
    window.LiquidScroll = lenis;
    for (const a of document.querySelectorAll('a[href^="#"]')) {
      a.addEventListener("click", (e) => {
        const target = document.querySelector(a.getAttribute("href"));
        if (!target) return;
        e.preventDefault();
        lenis.scrollTo(target, { duration: 1.6, offset: a.getAttribute("href") === "#demo" ? -40 : 0 });
      });
    }
  }

  // ---- preloader -> hero entrance ----
  const tl = gsap.timeline({ defaults: { ease: "expo.out" } });
  if (!reduce && document.querySelector(".loader")) {
    tl.to(".loader-word span", { y: 0, filter: "blur(0px)", duration: 1.2, stagger: 0.06 })
      .to(".loader-bar i", { scaleX: 1, duration: 1, ease: "power2.inOut" }, 0.1)
      .to(".loader-word span", { y: "-110%", filter: "blur(10px)", duration: 0.8, stagger: 0.04, ease: "expo.in" }, "+=.15")
      .to(".loader", { clipPath: "inset(0 0 100% 0)", duration: 1, ease: "expo.inOut" }, "-=.35")
      .set(".loader", { display: "none" });
  } else {
    document.querySelector(".loader")?.remove();
  }
  tl.add(() => document.body.classList.remove("is-loading"), reduce ? 0 : "-=.6");
  if (!reduce) {
    tl.from(".hero-title .word", { yPercent: 115, rotate: 4, duration: 1.4, stagger: 0.08 }, "-=.7")
      .from(".hero-eyebrow, .hero-lede, .hero-foot .btn, .hero-scroll, .nav", { opacity: 0, y: 20, duration: 1, stagger: 0.08 }, "-=1");
  }

  // ---- morphing hero word ----
  const morphWord = document.querySelector(".morph-word");
  if (morphWord && !reduce) {
    const words = morphWord.dataset.words.split("|");
    let i = 0;
    setInterval(() => {
      i = (i + 1) % words.length;
      gsap.timeline()
        .to(morphWord, { yPercent: -40, opacity: 0, filter: "blur(12px)", duration: 0.45, ease: "power3.in" })
        .add(() => { morphWord.textContent = words[i]; })
        .fromTo(morphWord, { yPercent: 40, opacity: 0, filter: "blur(12px)" }, { yPercent: 0, opacity: 1, filter: "blur(0px)", duration: 0.8, ease: "expo.out" });
    }, 2600);
  }

  // ---- hero scroll: liquid darkens, title drifts ----
  if (heroState) {
    ScrollTrigger.create({ trigger: ".hero", start: "top top", end: "bottom top", onUpdate: (s) => { heroState.scroll = s.progress; } });
  }
  if (!reduce) {
    gsap.to(".hero-inner", { yPercent: -18, opacity: 0.2, ease: "none", scrollTrigger: { trigger: ".hero", start: "top top", end: "bottom top", scrub: true } });
  }

  // ---- nav hides on scroll down ----
  const nav = document.querySelector(".nav");
  ScrollTrigger.create({
    start: 80,
    onUpdate: (s) => {
      nav.classList.toggle("is-scrolled", s.scroll() > 80);
      nav.classList.toggle("is-hidden", s.direction === 1 && s.scroll() > 600);
    },
  });

  // ---- marquee, sped by scroll velocity ----
  const track = document.querySelector(".marquee-track");
  if (track && !reduce) {
    track.append(...[...track.children].map((n) => n.cloneNode(true)));
    let x = 0;
    let boost = 0;
    ScrollTrigger.create({ onUpdate: (s) => { boost = Math.min(Math.abs(s.getVelocity()) / 300, 12); } });
    gsap.ticker.add(() => {
      x -= 0.6 + boost;
      boost *= 0.92;
      const half = track.scrollWidth / 2;
      if (-x >= half) x += half;
      track.style.transform = `translate3d(${x}px,0,0) skewX(${-Math.min(boost, 8)}deg)`;
    });
  }

  // ---- split reveals ----
  for (const node of document.querySelectorAll(".split-reveal")) {
    const words = splitWords(node);
    if (reduce) continue;
    gsap.from(words, { yPercent: 110, rotate: 3, duration: 1.2, ease: "expo.out", stagger: 0.025, scrollTrigger: { trigger: node, start: "top 82%" } });
  }

  // ---- counters ----
  for (const node of document.querySelectorAll("[data-count]")) {
    const end = Number(node.dataset.count);
    const decimals = Number(node.dataset.decimals || 0);
    const obj = { v: reduce ? end : 0 };
    node.textContent = obj.v.toFixed(decimals);
    if (reduce) continue;
    gsap.to(obj, { v: end, duration: 2.2, ease: "power3.out", scrollTrigger: { trigger: node, start: "top 85%" }, onUpdate: () => { node.textContent = obj.v.toFixed(decimals); } });
  }
  if (!reduce) {
    gsap.from(".stat", { y: 60, opacity: 0, duration: 1.2, ease: "expo.out", stagger: 0.12, scrollTrigger: { trigger: ".stats", start: "top 80%" } });
  }

  // ---- pinned morph story ----
  if (morphCard) {
    const readers = [...document.querySelectorAll(".morph-readers li")];
    const bar = document.querySelector(".morph-progress i");
    let current = 0;
    const show = (i) => {
      if (i === current) return;
      current = i;
      readers.forEach((li, j) => li.classList.toggle("is-on", j === i));
      if (reduce) { renderMorph(morphCard, i); return; }
      const state = Flip.getState(morphCard);
      const parts = renderMorph(morphCard, i);
      Flip.from(state, { duration: 0.9, ease: "expo.inOut" });
      gsap.fromTo([parts.tag, parts.title], { y: 30, opacity: 0, filter: "blur(10px)" }, { y: 0, opacity: 1, filter: "blur(0px)", duration: 0.9, ease: "expo.out", stagger: 0.06 });
      gsap.fromTo(parts.body.children, { y: 24, opacity: 0, filter: "blur(8px)" }, { y: 0, opacity: 1, filter: "blur(0px)", duration: 0.9, ease: "expo.out", stagger: 0.07, delay: 0.1 });
      gsap.fromTo(parts.body.querySelectorAll(".fact"), { scale: 1.6, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.7, ease: "back.out(3)", stagger: 0.05, delay: 0.45 });
      gsap.fromTo(morphCard, { rotateX: 6, scale: 0.97 }, { rotateX: 0, scale: 1, duration: 1.1, ease: "expo.out" });
    };
    const mm = gsap.matchMedia();
    mm.add("(min-width: 861px)", () => {
      ScrollTrigger.create({
        trigger: ".morph", start: "top top", end: `+=${MORPHS.length * 70}%`, pin: ".morph-pin", scrub: true,
        onUpdate: (s) => {
          bar.style.transform = `scaleX(${s.progress})`;
          show(Math.min(MORPHS.length - 1, Math.floor(s.progress * MORPHS.length * 0.999)));
        },
      });
    });
    mm.add("(max-width: 860px)", () => {
      readers.forEach((li, i) => li.addEventListener("click", () => show(i)));
      let auto = 0;
      const id = setInterval(() => show((auto = (auto + 1) % MORPHS.length)), 3200);
      return () => clearInterval(id);
    });
    readers.forEach((li, i) => {
      li.style.cursor = "pointer";
      li.addEventListener("click", () => {
        const st = ScrollTrigger.getAll().find((t) => t.pin && t.trigger === document.querySelector(".morph"));
        if (st && lenis) lenis.scrollTo(st.start + (st.end - st.start) * ((i + 0.5) / MORPHS.length), { duration: 1.2 });
        else show(i);
      });
    });
  }

  // ---- network diagram draws itself ----
  const edges = document.querySelectorAll(".net-edges path:not(.dash)");
  for (const p of edges) {
    const len = p.getTotalLength();
    p.style.strokeDasharray = `${len}`;
    p.style.strokeDashoffset = reduce ? "0" : `${len}`;
  }
  if (!reduce) {
    const ntl = gsap.timeline({ scrollTrigger: { trigger: ".net-grid", start: "top 70%", end: "center 50%", scrub: 1 } });
    ntl.from(".net-nodes > g", { scale: 0, transformOrigin: "50% 50%", opacity: 0, stagger: 0.15, ease: "back.out(2)" })
      .to(edges, { strokeDashoffset: 0, stagger: 0.1, ease: "none" }, 0.2)
      .from(".net-edges .dash", { opacity: 0 }, 0.6);
    gsap.utils.toArray(".net-steps li").forEach((li) => {
      gsap.from(li, { x: 60, opacity: 0, duration: 1, ease: "expo.out", scrollTrigger: { trigger: li, start: "top 85%" } });
    });
    gsap.from(".call-card", { y: 80, opacity: 0, duration: 1.2, ease: "expo.out", stagger: 0.12, scrollTrigger: { trigger: ".call-grid", start: "top 80%" } });
    gsap.from(".demo-doc-wrap", { y: 120, rotateX: 8, opacity: 0, duration: 1.4, ease: "expo.out", scrollTrigger: { trigger: ".demo-grid", start: "top 85%" } });
    gsap.from(".footer-big", { yPercent: 40, ease: "none", scrollTrigger: { trigger: ".footer", start: "top bottom", end: "bottom bottom", scrub: true } });
  }

  // ---- cursor + magnetic buttons ----
  const cursor = document.querySelector(".cursor");
  if (cursor && window.matchMedia("(pointer: fine)").matches && !reduce) {
    const label = cursor.querySelector(".cursor-label");
    const xTo = gsap.quickTo(cursor, "x", { duration: 0.35, ease: "power3" });
    const yTo = gsap.quickTo(cursor, "y", { duration: 0.35, ease: "power3" });
    window.addEventListener("pointermove", (e) => { xTo(e.clientX); yTo(e.clientY); });
    document.addEventListener("pointerover", (e) => {
      const t = e.target.closest("[data-cursor]");
      cursor.classList.toggle("is-big", Boolean(t));
      label.textContent = t ? t.dataset.cursor : "";
    });
    for (const m of document.querySelectorAll(".magnetic")) {
      const mx = gsap.quickTo(m, "x", { duration: 0.6, ease: "elastic.out(1,.4)" });
      const my = gsap.quickTo(m, "y", { duration: 0.6, ease: "elastic.out(1,.4)" });
      m.addEventListener("pointermove", (e) => {
        const r = m.getBoundingClientRect();
        mx((e.clientX - r.left - r.width / 2) * 0.35);
        my((e.clientY - r.top - r.height / 2) * 0.35);
      });
      m.addEventListener("pointerleave", () => { mx(0); my(0); });
    }
  }

  // Fonts change line breaks; measure again once they are in.
  document.fonts?.ready.then(() => ScrollTrigger.refresh());
}

init().catch((error) => {
  console.error("Motion layer failed; the page still works.", error);
  document.body.classList.remove("is-loading");
  document.querySelector(".loader")?.remove();
});
