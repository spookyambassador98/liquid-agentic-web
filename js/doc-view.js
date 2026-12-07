// Renders the civic document and animates every change: sections glide to their new
// order (GSAP Flip), typography morphs through CSS custom properties, and rewritten text
// dissolves and re-forms word by word. Locked facts glow so the visitor can see that
// numbers survived the rewrite.
import { PAGE, lockedFacts } from "./content.js";
import { defaultLens } from "./app.js";
import { ComposeView } from "./compose-view.js";
import { designVars, fontUrls } from "./design.js";

const DESIGN_VARS = Object.keys(designVars({
  colors: { bg: "#000000", text: "#ffffff", muted: "#999999", accent: "#ff0000", accent2: "#ff0000", on_accent: "#000000", line: "#333333", surface: "#111111", card_text: "#ffffff", card_muted: "#999999", card_accent: "#ff0000", card_on_accent: "#000000", card_line: "#333333" },
  background: { kind: "solid", angle: 0, color: "#000000" }, fonts: { heading: { family: "", fallback: "serif" }, body: { family: "", fallback: "sans" } },
  heading: { weight: 400, case: "none", scale: 1, tracking: 0, italic: false }, border: { width: 1, style: "solid" }, shadow: "none", width: "normal",
}));
const loadedFonts = new Set();

// Fetch the design's fonts from Google Fonts, once each. A name Google does not know
// simply falls back to the design's generic family.
function loadFonts(design) {
  for (const href of fontUrls(design)) {
    if (loadedFonts.has(href)) continue;
    loadedFonts.add(href);
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = href;
    link.crossOrigin = "anonymous";
    document.head.append(link);
  }
}

const FACT_RE = /([$€£]?\d[\d,.:\-  ]*\d%?|[$€£]?\d%?|[٠-٩۰-۹]+)/g;

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

// Text with locked numbers wrapped in <span class="fact">.
export function factText(parent, text) {
  let last = 0;
  for (const match of text.matchAll(FACT_RE)) {
    if (match.index > last) parent.append(document.createTextNode(text.slice(last, match.index)));
    const fact = el("span", "fact", match[0]);
    parent.append(fact);
    last = match.index + match[0].length;
  }
  if (last < text.length) parent.append(document.createTextNode(text.slice(last)));
}

// Plain text with optional "- " bullets and "1. " steps, built without innerHTML.
export function bodyNodes(text) {
  const frag = document.createDocumentFragment();
  let list = null;
  for (const raw of String(text).split(/\n+/)) {
    const line = raw.trim();
    if (!line) continue;
    const bullet = line.match(/^(?:[-•*]|\d+[.)])\s+(.*)$/);
    if (bullet) {
      const ordered = /^\d/.test(line);
      if (!list || list.dataset.ordered !== String(ordered)) {
        list = el(ordered ? "ol" : "ul", "doc-list");
        list.dataset.ordered = String(ordered);
        frag.append(list);
      }
      const li = el("li");
      factText(li, bullet[1]);
      list.append(li);
    } else {
      list = null;
      const p = el("p");
      factText(p, line);
      frag.append(p);
    }
  }
  return frag;
}

// A link of a page opened in Liquid's browser: it opens there, not in a new tab.
export function linkButton(l, cls = "doc-link") {
  const a = el("a", cls, l.label);
  a.href = l.url;
  a.rel = "noopener noreferrer";
  a.title = l.url;
  a.addEventListener("click", (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    window.LiquidBrowse?.(l.url);
  });
  return a;
}

function wrapWords(container) {
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  const texts = [];
  while (walker.nextNode()) texts.push(walker.currentNode);
  for (const node of texts) {
    if (node.parentElement?.classList.contains("fact")) {
      node.parentElement.classList.add("w");
      continue;
    }
    const frag = document.createDocumentFragment();
    for (const part of node.textContent.split(/(\s+)/)) {
      if (!part) continue;
      if (/^\s+$/.test(part)) frag.append(document.createTextNode(part));
      else frag.append(el("span", "w", part));
    }
    node.replaceWith(frag);
  }
  return container.querySelectorAll(".w");
}

export class DocView {
  constructor(root, app) {
    this.root = root;
    this.app = app;
    this.nodes = new Map();
    this.before = false; // true while the visitor looks at the published original
    this.drafting = new Set(); // sections an agent is writing into right now
    this.typed = new Set(); // sections whose new text the visitor already watched being typed
    this.build();
    this.composeView = new ComposeView(this, app);
    app.on((kind, detail) => this.update(kind, detail));
  }

  // Another page was opened in Liquid's browser: build the document again from it.
  rebuild() {
    this.composeView.clear();
    this.nodes = new Map();
    this.drafting.clear();
    this.typed.clear();
    this.before = false;
    this.root.classList.remove("is-before", "is-composed");
    this.build();
    this.composeView = new ComposeView(this, this.app);
    this.root.parentElement?.scrollTo?.({ top: 0 });
  }

  // Links and pictures of a page opened in the browser, under the published text, so the
  // visitor can keep surfing from the original too.
  buildExtras() {
    const links = PAGE.links || [];
    const images = PAGE.images || [];
    if (images.length) {
      const strip = el("div", "doc-gallery");
      for (const m of images.slice(0, 4)) {
        const img = document.createElement("img");
        img.src = m.url;
        img.alt = m.alt || "";
        img.loading = "lazy";
        img.referrerPolicy = "no-referrer";
        img.addEventListener("error", () => img.remove());
        strip.append(img);
      }
      this.root.querySelector(".doc-head")?.after(strip);
    }
    if (links.length) {
      const nav = el("nav", "doc-links");
      nav.setAttribute("aria-label", "Links on this page");
      nav.append(el("p", "doc-links-title", "Links on this page · open them here"));
      const list = el("div", "doc-links-list");
      for (const l of links.slice(0, 30)) list.append(linkButton(l));
      nav.append(list);
      this.root.append(nav);
    }
  }
  build() {
    const { root } = this;
    root.textContent = "";
    const head = el("header", "doc-head");
    head.append(el("p", "doc-agency", PAGE.agency));
    this.titleNode = el("h3", "doc-title", PAGE.title);
    head.append(this.titleNode);
    const meta = el("div", "doc-meta");
    if (PAGE.updated) meta.append(el("span", "doc-updated", PAGE.url ? PAGE.updated : `Updated ${PAGE.updated}`));
    this.readerBadge = el("span", "doc-reader");
    this.readerBadge.hidden = true;
    meta.append(this.readerBadge);
    head.append(meta);
    root.append(head);
    this.list = el("div", "doc-sections");
    root.append(this.list);
    // The agent's pen: a tag that travels to whatever part of the page is being changed.
    this.pen = el("div", "agent-pen");
    this.pen.setAttribute("aria-hidden", "true");
    this.penWho = el("b", "", "");
    this.penWhat = el("span", "", "");
    this.pen.append(el("i"), this.penWho, this.penWhat);
    root.append(this.pen);
    PAGE.sections.forEach((section, index) => {
      const node = el("section", "doc-sec");
      node.dataset.id = section.id;
      const bar = el("div", "doc-sec-bar");
      const num = el("span", "doc-num", String(index + 1).padStart(2, "0"));
      const h = el("h4", "doc-sec-title");
      const toggle = el("button", "doc-toggle", "Show");
      toggle.type = "button";
      toggle.addEventListener("click", () => this.toggle(section.id));
      bar.append(num, h, toggle);
      const body = el("div", "doc-body");
      const lock = el("span", "doc-lock", "facts locked");
      node.append(bar, body, lock);
      this.list.append(node);
      this.nodes.set(section.id, { node, h, body, num, lock });
    });
    this.buildExtras();
    this.paint(false, []);
  }

  toggle(id) {
    const lens = this.app.lens;
    const collapse = lens.collapse.includes(id) ? lens.collapse.filter((x) => x !== id) : [...lens.collapse, id];
    this.app.applyLens({ collapse });
  }

  // Before/after: show the published original without touching the reader's version.
  showBefore(on) {
    on = Boolean(on);
    if (on === this.before) return;
    this.before = on;
    this.root.classList.toggle("is-before", on);
    this.paint(true, [...this.nodes.keys()]);
  }

  view(id) {
    if (!this.before) return this.app.sectionView(id);
    const original = PAGE.sections.find((s) => s.id === id);
    return { id, title: original.title, text: original.text, rewritten: false, facts: lockedFacts(original.text), collapsed: false, highlighted: false };
  }

  update(kind, detail) {
    if (kind === "refused" || kind === "refused-blocks") return;
    if (kind === "load") { this.rebuild(); return; }
    if (kind === "compose") {
      if (this.before) { this.before = false; this.root.classList.remove("is-before"); }
      this.paint(false, []);
      if (!this.app.live?.composing) this.composeView.render(detail, { animate: true });
      return;
    }
    if (kind === "reset") this.composeView.clear();
    if (kind === "rewrite" && this.app.composition) this.composeView.refreshSections(detail);
    // A change from the agents always brings the visitor back to the new version.
    if (this.before && kind !== "reset") {
      this.before = false;
      this.root.classList.remove("is-before");
      this.paint(true, [...this.nodes.keys()]);
      return;
    }
    if (kind === "reset") { this.before = false; this.root.classList.remove("is-before"); }
    const changed = kind === "rewrite" ? detail : kind === "reset" ? [...this.nodes.keys()] : [];
    this.paint(true, changed);
  }

  paint(animate, changedIds) {
    const { app, root } = this;
    const lens = this.before ? defaultLens() : app.lens;
    const gsap = window.gsap;
    const Flip = window.Flip;
    const reduce = lens.motion === "reduced" || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const canFlip = animate && gsap && Flip && !reduce;
    const state = canFlip ? Flip.getState(root.querySelectorAll(".doc-sec, .doc-head, .doc-title"), { props: "fontSize,padding" }) : null;

    // Typography and color are CSS custom properties keyed off these attributes.
    Object.assign(root.dataset, {
      scale: lens.type_scale, density: lens.density, contrast: lens.contrast,
      font: lens.font, palette: lens.palette, motion: lens.motion, steps: String(lens.steps),
    });
    const design = !this.before && app.composition ? app.design : null;
    this.applyDesign(design, lens.contrast === "high");
    if (!design) {
      if (lens.accent && lens.contrast !== "high" && !this.before) root.style.setProperty("--d-accent", lens.accent);
      else root.style.removeProperty("--d-accent");
    }
    root.lang = lens.lang;
    root.dir = !this.before && app.isRtl() ? "rtl" : "ltr";
    this.readerBadge.hidden = !lens.reader;
    this.readerBadge.textContent = lens.reader ? `Shaped for: ${lens.reader}` : "";
    const headline = app.headline && !this.before ? app.headline.title : PAGE.title;
    if (this.titleNode.textContent !== headline) this.titleNode.textContent = headline;

    lens.order.forEach((id, index) => {
      const view = this.view(id);
      const parts = this.nodes.get(id);
      this.list.append(parts.node); // moves it to its new place
      parts.num.textContent = String(index + 1).padStart(2, "0");
      parts.node.classList.toggle("is-collapsed", view.collapsed);
      parts.node.classList.toggle("is-highlight", view.highlighted);
      parts.node.classList.toggle("is-rewritten", view.rewritten);
      parts.node.querySelector(".doc-toggle").textContent = view.collapsed ? "Show" : "Hide";
      parts.node.querySelector(".doc-toggle").setAttribute("aria-expanded", String(!view.collapsed));
      const needsText = !parts.body.childNodes.length || changedIds.includes(id);
      if (needsText) {
        parts.h.textContent = view.title;
        parts.body.textContent = "";
        parts.body.append(bodyNodes(view.text));
        if (this.typed.has(id)) { this.typed.delete(id); if (gsap && !reduce) this.lockFlash(parts); }
        else if (animate && gsap && !reduce) this.liquidIn(parts);
      }
    });

    if (canFlip) {
      Flip.from(state, {
        duration: 1.1,
        ease: "expo.inOut",
        stagger: 0.035,
        nested: true,
        absolute: false,
        onEnter: (els) => gsap.fromTo(els, { opacity: 0, scale: 0.96 }, { opacity: 1, scale: 1, duration: 0.6 }),
      });
    }
  }

  // The architect's own design (design.js), as custom properties on the page.
  // High contrast keeps the design's type and shape but uses the high-contrast colours.
  applyDesign(design, highContrast = false) {
    const { root } = this;
    for (const k of DESIGN_VARS) root.style.removeProperty(k);
    if (!design) {
      for (const k of ["design", "effects", "glass", "align"]) delete root.dataset[k];
      return;
    }
    const vars = designVars(design);
    const colour = new Set(["--d-bg", "--d-fg", "--d-muted", "--d-accent", "--d-accent2", "--d-on-accent", "--d-line", "--d-card", "--d-bg-image", "--d-card-fg", "--d-card-muted", "--d-card-accent", "--d-card-on-accent", "--d-card-line"]);
    for (const [k, v] of Object.entries(vars)) if (!highContrast || !colour.has(k)) root.style.setProperty(k, v);
    root.dataset.design = "on";
    if (!highContrast) root.dataset.palette = "custom";
    root.dataset.font = "custom";
    root.dataset.effects = design.effects.join(" ");
    root.dataset.glass = String(design.glass);
    root.dataset.align = design.align;
    loadFonts(design);
  }

  // ---- live editing: the visitor watches each change happen ---------------------------

  // Write (part of) a section's new text into the page, with a caret at the end.
  draft(id, title, text, { caret = true } = {}) {
    const parts = this.nodes.get(id);
    if (!parts || this.before) return;
    if (!this.drafting.has(id)) {
      this.drafting.add(id);
      parts.node.classList.add("is-drafting");
    }
    if (title !== undefined && parts.h.textContent !== title) parts.h.textContent = title;
    parts.body.textContent = "";
    parts.body.append(bodyNodes(text || ""));
    if (caret) {
      const last = parts.body.lastElementChild?.lastElementChild || parts.body.lastElementChild;
      const c = el("span", "draft-caret");
      (last && last.tagName === "LI" ? last : parts.body.lastElementChild || parts.body).append(c);
    }
  }

  // Finish drafting. Accepted ids keep the typed text (no second reveal); the rest go back.
  endDrafts(acceptedIds = []) {
    const back = [];
    for (const id of this.drafting) {
      this.nodes.get(id)?.node.classList.remove("is-drafting");
      if (acceptedIds.includes(id)) this.typed.add(id);
      else back.push(id);
    }
    this.drafting.clear();
    if (back.length) this.paint(false, back);
  }

  draftTitle(text) {
    if (this.before) return;
    this.titleNode.textContent = text;
    this.titleNode.classList.add("is-drafting");
  }

  endDraftTitle() {
    this.titleNode.classList.remove("is-drafting");
  }

  // Red verdict on a section the fact lock refused.
  flagRefused(id, missing) {
    const parts = this.nodes.get(id);
    if (!parts) return;
    const tag = el("span", "refused-tag", `fact lock refused · lost ${(missing || []).join(", ")}`);
    parts.node.append(tag);
    parts.node.classList.add("is-refused");
    const gsap = window.gsap;
    if (gsap) gsap.fromTo(parts.node, { x: -6 }, { x: 0, duration: 0.5, ease: "elastic.out(1, 0.3)" });
    setTimeout(() => { tag.remove(); parts.node.classList.remove("is-refused"); }, 3600);
  }

  // Move the pen to a section (or "head") and say who is doing what.
  penTo(target, who, what) {
    const node = target instanceof Element ? target : target === "head" ? this.titleNode : this.nodes.get(target)?.node;
    if (!node) return;
    this.penWho.textContent = who;
    this.penWhat.textContent = what;
    this.pen.dataset.who = who;
    const rootBox = this.root.getBoundingClientRect();
    const box = node.getBoundingClientRect();
    const x = Math.max(8, Math.min(rootBox.width - this.pen.offsetWidth - 8, box.right - rootBox.left - this.pen.offsetWidth - 12));
    const y = box.top - rootBox.top + 10;
    const gsap = window.gsap;
    this.pen.classList.add("is-on");
    if (gsap) gsap.to(this.pen, { x, y, duration: 0.55, ease: "expo.out", overwrite: true });
    else this.pen.style.transform = `translate(${x}px, ${y}px)`;
  }

  penSay(who, what) {
    this.penWho.textContent = who;
    this.penWhat.textContent = what;
    this.pen.dataset.who = who;
    this.pen.classList.add("is-on");
  }

  penHide() {
    this.pen.classList.remove("is-on");
  }

  // Typed text that passed the fact lock: its numbers glow once.
  lockFlash(parts) {
    const gsap = window.gsap;
    const facts = parts.body.querySelectorAll(".fact");
    gsap.fromTo(facts, { "--glow": 1 }, { "--glow": 0, duration: 2.2, ease: "power2.out" });
    gsap.fromTo(parts.lock, { opacity: 0, x: -8 }, { opacity: 1, x: 0, duration: 0.5 });
  }

  // New words condense out of a blur, like ink settling in water.
  liquidIn(parts) {
    const gsap = window.gsap;
    const words = wrapWords(parts.body);
    gsap.fromTo(parts.h, { opacity: 0, y: 18, filter: "blur(10px)" }, { opacity: 1, y: 0, filter: "blur(0px)", duration: 0.9, ease: "expo.out" });
    gsap.fromTo(words,
      { opacity: 0, y: 14, filter: "blur(8px)" },
      { opacity: 1, y: 0, filter: "blur(0px)", duration: 0.7, ease: "power3.out", stagger: { each: 0.008, from: "start" }, delay: 0.15 });
    const facts = parts.body.querySelectorAll(".fact");
    gsap.fromTo(facts, { "--glow": 1 }, { "--glow": 0, duration: 2.4, ease: "power2.out", delay: 0.6 });
    gsap.fromTo(parts.lock, { opacity: 0, x: -8 }, { opacity: 1, x: 0, duration: 0.5, delay: 0.5 });
  }
}
