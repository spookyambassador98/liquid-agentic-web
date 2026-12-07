// Motion layer: preloader, smooth scroll, split-text reveals, counters, the pinned
// 3D prism scene, the network diagram and the custom cursor. The page works without any
// of it: every effect checks for its library and for reduced motion first.
import { startHeroGL } from "./gl.js";
import { startTesseract } from "./tesseract.js";
import { startPrism } from "./prism.js";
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
  const heroState = startHeroGL(document.querySelector(".hero-gl"));
  let tess = null;
  try { tess = startTesseract(document.querySelector(".hero-4d"), heroState); } catch (error) { console.warn("4D object off:", error); }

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
    // One page rebuilds itself for four readers (Flip moves the same six blocks between
    // layouts), then flies at you and opens the site.
    const frame = document.querySelector(".ld-frame");
    const blocks = frame.querySelectorAll(".ld-b");
    const cap = document.querySelector(".ld-cap");
    const pct = document.querySelector(".ld-pct");
    const looks = [
      ["is-bento", "Rebuilt for two minutes on a phone."],
      ["is-wizard", "For someone new in the city."],
      ["is-story", "For eyes that need it big."],
    ];
    const say = (text) => {
      const old = cap.querySelector("span");
      const next = document.createElement("span");
      next.textContent = text;
      cap.append(next);
      gsap.fromTo(next, { yPercent: 70, opacity: 0, filter: "blur(8px)" }, { yPercent: 0, opacity: 1, filter: "blur(0px)", duration: 0.5, ease: "expo.out" });
      if (old) gsap.to(old, { yPercent: -70, opacity: 0, filter: "blur(8px)", duration: 0.35, ease: "power2.in", onComplete: () => old.remove() });
    };
    const rebuild = (cls, text) => {
      const state = Flip.getState(blocks);
      frame.className = `ld-frame ${cls}`;
      Flip.from(state, { duration: 0.62, ease: "expo.inOut", stagger: 0.025 });
      say(text);
    };
    const count = { v: 0 };
    tl.fromTo(".ld-stage", { y: 40, opacity: 0, scale: 0.92 }, { y: 0, opacity: 1, scale: 1, duration: 0.9 }, 0)
      .from(".ld-foot", { opacity: 0, duration: 0.6 }, 0.1)
      .to(count, { v: 100, duration: 2.9, ease: "power1.inOut", onUpdate: () => { pct.textContent = String(Math.round(count.v)).padStart(3, "0"); } }, 0.1);
    looks.forEach(([cls, text], i) => tl.add(() => rebuild(cls, text), 0.75 + i * 0.72));
    tl.add(() => say("Rebuilt for you."), 0.75 + looks.length * 0.72)
      .to(frame, { scale: 9, rotate: -6, opacity: 0, filter: "blur(6px)", duration: 1, ease: "expo.in" }, "+=.45")
      .to(".ld-cap, .ld-foot", { opacity: 0, duration: 0.4 }, "<")
      .to(".loader", { clipPath: "circle(0% at 50% 50%)", duration: 0.9, ease: "expo.inOut" }, "-=.35")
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

  // ---- hero scroll: the hero holds while the tesseract turns inside out and the camera
  // flies through it; the title lifts away ----
  if (!reduce) {
    const heroTl = gsap.timeline({ defaults: { ease: "none" } })
      .to(".hero-inner", { yPercent: -35, opacity: 0, duration: 0.22 }, 0)
      .to(".hero-scroll", { opacity: 0, duration: 0.1 }, 0)
      .fromTo(".hero-unfold", { opacity: 0, y: 40, filter: "blur(10px)" }, { opacity: 1, y: 0, filter: "blur(0px)", duration: 0.08, ease: "power2.out" }, 0.56)
      .fromTo(".hero-unfold .hu-line", { opacity: 0, yPercent: 60 }, { opacity: 1, yPercent: 0, stagger: 0.04, duration: 0.08, ease: "power2.out" }, 0.58)
      .to(".hero-unfold", { opacity: 0, y: -30, filter: "blur(8px)", duration: 0.07 }, 0.84)
      .to({}, { duration: 0.09 }, 0.91);
    ScrollTrigger.create({
      trigger: ".hero", start: "top top", end: "+=230%", pin: true, scrub: true, animation: heroTl,
      onUpdate: (s) => {
        if (tess) tess.progress = s.progress;
        if (heroState) heroState.scroll = Math.max(0, (s.progress - 0.8) / 0.2);
      },
    });
  } else if (heroState) {
    ScrollTrigger.create({ trigger: ".hero", start: "top top", end: "bottom top", onUpdate: (s) => { heroState.scroll = s.progress; } });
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

  // ---- 3D prism scene ----
  const prism = document.querySelector(".prism");
  if (prism) startPrism(prism, { gsap, ScrollTrigger, reduce });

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
