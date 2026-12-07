// The page object. The page's own controls, the agents (through site-actions.js) and
// the replay previews all change the document through these same methods, so one set of
// rules applies to everyone. Operations refuse bad input by returning
// {ok: false, reason} and change nothing then.
import { PAGE, lockedFacts, missingFacts, numberTokens } from "./content.js";
import { checkComposition } from "./composition.js";
import { describeDesign } from "./design.js";

export const LENS_OPTIONS = {
  type_scale: ["compact", "regular", "large", "xlarge"],
  density: ["airy", "regular", "dense"],
  contrast: ["standard", "high"],
  motion: ["full", "reduced"],
  font: ["serif", "sans", "readable", "mono"],
  palette: ["ink", "ember", "tide", "moss", "paper", "neon", "noir", "royal", "candy"],
};

// Page background of each palette, so a custom accent can be checked for contrast.
export const PALETTE_BG = { ink: "#f5f2eb", ember: "#fff4ea", tide: "#eaf3f7", moss: "#eef2e6", paper: "#fbf8f0", neon: "#0a0614", noir: "#0d0d0f", royal: "#0b1030", candy: "#fff0f6" };

function luminance(hex) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
export function contrastRatio(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}

const RTL_LANGS = new Set(["ar", "he", "fa", "ur", "ps", "yi", "dv", "ku", "sd", "ug"]);

const BASE_LENS = Object.freeze({
  reader: "",
  type_scale: "regular",
  density: "regular",
  contrast: "standard",
  motion: "full",
  font: "serif",
  palette: "ink",
  accent: "",
  lang: "en",
  order: [],
  collapse: [],
  highlight: [],
  steps: false,
});

// The published look of whatever page is open: its sections in their own order.
export function defaultLens() {
  return { ...JSON.parse(JSON.stringify(BASE_LENS)), order: PAGE.sections.map((s) => s.id) };
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

export class App {
  static page = null;

  constructor() {
    this.lens = defaultLens();
    this.rewrites = {}; // section id -> {title, text}
    this.headline = null; // {title, subtitle} rewritten header, or null
    this.composition = null; // a whole new page from the architect (composition.js), or null
    this.partnerFacts = new Map(); // partner label -> numbers its agent answered this run
    this.history = []; // what changed, newest last, for the page's own log
    this.listeners = new Set();
    this.root = null;
  }

  static sectionIds() {
    return PAGE.sections.map((s) => s.id);
  }

  // ---- reading ------------------------------------------------------------------------

  // Signals the browser already exposes. They help the agents choose a lens; nothing here
  // identifies the visitor. They go to the visitor's own model provider with the page.
  static browserSignals() {
    if (typeof window === "undefined") return {};
    const mq = (q) => (window.matchMedia ? window.matchMedia(q).matches : false);
    return {
      languages: (navigator.languages || [navigator.language]).slice(0, 4),
      prefers_reduced_motion: mq("(prefers-reduced-motion: reduce)"),
      prefers_more_contrast: mq("(prefers-contrast: more)"),
      prefers_dark: mq("(prefers-color-scheme: dark)"),
      viewport_width_px: window.innerWidth,
      touch_screen: mq("(pointer: coarse)"),
      local_time: new Date().toTimeString().slice(0, 5),
    };
  }

  getState({ outline = false } = {}) {
    return {
      page: { agency: PAGE.agency, title: PAGE.title, updated: PAGE.updated, url: PAGE.url || "" },
      ...(PAGE.links?.length ? { links: PAGE.links.slice(0, 30).map((l, i) => `${i}: ${l.label}`) } : {}),
      ...(PAGE.images?.length ? { images: PAGE.images.map((m, i) => `${i}: ${m.alt || "image"}`) } : {}),
      sections: PAGE.sections.map((s) => (outline
        ? { id: s.id, title: s.title, locked_fact_count: lockedFacts(s.text).length, rewritten: Boolean(this.rewrites[s.id]) }
        : {
          id: s.id,
          title: s.title,
          text: s.text,
          locked_facts: lockedFacts(s.text),
          shown_now: this.rewrites[s.id] ? clone(this.rewrites[s.id]) : "original",
        })),
      lens: clone(this.lens),
      browser_signals: App.browserSignals(),
    };
  }

  checkLens(input) {
    const ids = App.sectionIds();
    const next = clone(this.lens);
    for (const [key, values] of Object.entries(LENS_OPTIONS)) {
      if (input[key] === undefined) continue;
      if (!values.includes(input[key])) return { ok: false, field: key, reason: `${key} must be one of ${values.join(", ")}.` };
      next[key] = input[key];
    }
    if (input.accent !== undefined && input.accent !== "") {
      if (!/^#[0-9a-fA-F]{6}$/.test(input.accent)) return { ok: false, field: "accent", reason: "accent must be a hex color such as #ff2bd6, or empty." };
      const bg = PALETTE_BG[next.palette] || PALETTE_BG.ink;
      const ratio = contrastRatio(input.accent, bg);
      if (ratio < 3) return { ok: false, field: "accent", reason: `accent ${input.accent} is too faint on the ${next.palette} palette (contrast ${ratio.toFixed(1)}, needs 3). Pick a ${luminance(bg) > 0.5 ? "darker" : "brighter"} color.` };
      next.accent = input.accent.toLowerCase();
    } else if (input.accent === "") next.accent = "";
    else if (next.accent && contrastRatio(next.accent, PALETTE_BG[next.palette] || PALETTE_BG.ink) < 3) next.accent = "";
    if (input.reader !== undefined) next.reader = String(input.reader).slice(0, 60);
    if (input.lang !== undefined) {
      if (!/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/.test(input.lang)) return { ok: false, field: "lang", reason: "lang must be a language code such as en, uk, ar or es-MX." };
      next.lang = input.lang;
    }
    if (input.order !== undefined) {
      const seen = new Set(input.order);
      if (seen.size !== input.order.length || input.order.some((id) => !ids.includes(id))) {
        return { ok: false, field: "order", reason: `order must list section ids without repeats, from: ${ids.join(", ")}.` };
      }
      // Sections left out keep their place after the ones listed.
      next.order = [...input.order, ...ids.filter((id) => !seen.has(id))];
    }
    for (const key of ["collapse", "highlight"]) {
      if (input[key] === undefined) continue;
      if (input[key].some((id) => !ids.includes(id))) return { ok: false, field: key, reason: `${key} may only list section ids: ${ids.join(", ")}.` };
      next[key] = [...new Set(input[key])];
    }
    if (next.collapse.length >= ids.length) return { ok: false, field: "collapse", reason: "Keep at least one section open." };
    if (input.steps !== undefined) next.steps = Boolean(input.steps);
    return { ok: true, lens: next };
  }

  applyLens(input) {
    const check = this.checkLens(input || {});
    if (!check.ok) return check;
    this.lens = check.lens;
    this.log("lens", this.lens.reader || "custom lens");
    this.emit("lens");
    return { ok: true, lens: clone(this.lens) };
  }

  // Each rewrite must keep every locked fact of its section (the fact lock). The whole
  // call is checked first; a refused section changes nothing, and accepted ones apply.
  // The fact lock for one rewritten section: {ok, title, text} or {ok: false, refusal}.
  checkSection(item) {
    const ids = App.sectionIds();
    const original = PAGE.sections.find((s) => s.id === item?.id);
    if (!original) return { ok: false, refusal: { id: item?.id, reason: `Unknown section id. Use one of: ${ids.join(", ")}.` } };
    const text = String(item.text || "").trim();
    const title = String(item.title || "").trim();
    if (!text || !title) return { ok: false, refusal: { id: item.id, reason: "Both title and text are needed." } };
    const missing = missingFacts(original.text, `${title}\n${text}`);
    if (missing.length) {
      return { ok: false, refusal: { id: item.id, reason: `Fact lock: the rewrite dropped or changed ${missing.join(", ")}. Keep every number from the original, written with digits.`, missing } };
    }
    return { ok: true, title, text };
  }

  rewriteSections(input) {
    const ids = App.sectionIds();
    const accepted = [];
    const refused = [];
    const items = Array.isArray(input?.sections) ? input.sections : [];
    if (!items.length) return { ok: false, field: "sections", reason: "Give at least one section to rewrite." };
    for (const item of items) {
      const c = this.checkSection(item);
      if (c.ok) accepted.push({ id: item.id, title: c.title, text: c.text });
      else refused.push(c.refusal);
    }
    for (const item of accepted) this.rewrites[item.id] = { title: item.title, text: item.text };
    if (input?.headline && accepted.length) {
      this.headline = { title: String(input.headline).slice(0, 120) };
    }
    if (accepted.length) {
      this.log("rewrite", `${accepted.length} section${accepted.length > 1 ? "s" : ""} rewritten, facts locked`);
      this.emit("rewrite", accepted.map((a) => a.id));
    }
    if (refused.length) this.emit("refused", refused);
    return {
      ok: refused.length === 0,
      accepted: accepted.map((a) => a.id),
      refused,
      reason: refused.length ? "Some sections were refused by the fact lock; they still show their previous text. Fix and resend only those." : undefined,
    };
  }

  // A whole new page for this reader, built from the block kit. Every block passes the
  // fact lock (composition.js); refused blocks are left out and reported back.
  compose(input) {
    const check = checkComposition(input, { partnerFacts: this.partnerFacts });
    if (!check.composition) return check;
    const c = check.composition;
    if (!check.built) return { ok: false, refused: check.refused, reason: "Every block was refused, so the page did not change. " + (check.reason || "") };
    this.composition = c;
    this.composeCount = (this.composeCount || 0) + 1;
    const lensPart = { ...c.style, accent: c.style.accent || "" };
    delete lensPart.shape;
    if (c.reader) lensPart.reader = c.reader;
    let l = this.checkLens(lensPart);
    let styleNote = "";
    if (!l.ok && l.field === "accent") {
      styleNote = l.reason + " The page uses the palette's own accent instead.";
      lensPart.accent = "";
      l = this.checkLens(lensPart);
    }
    if (l.ok) this.lens = l.lens;
    if (c.headline) this.headline = { title: c.headline };
    this.design = c.design || null;
    this.log("compose", `page rebuilt: ${c.layout}, ${check.built} blocks`);
    this.emit("compose", c);
    if (check.refused.length) this.emit("refused-blocks", check.refused);
    const ln = this.lens;
    const applied = c.design
      ? { layout: c.layout, design: describeDesign(c.design), type_scale: ln.type_scale, contrast: ln.contrast, ...(ln.contrast === "high" ? { note: "high contrast overrides the design's colours" } : {}) }
      : { layout: c.layout, palette: ln.palette, font: ln.font, type_scale: ln.type_scale, contrast: ln.contrast, shape: c.style.shape, ...(ln.accent ? { accent: ln.accent } : {}) };
    const notes = [...(check.design_notes || []), ...(styleNote ? [styleNote] : [])];
    return { ok: check.ok, built: check.built, layout: c.layout, applied, ...(notes.length ? { design_notes: notes } : {}), refused: check.refused, reason: check.reason };
  }

  // What a partner site's agent answered, so a partner_note may quote its numbers.
  notePartner(label, text) {
    const facts = new Set(numberTokens(String(text || "")));
    this.partnerFacts.set(String(label || "partner"), facts);
  }

  // Liquid's browser opened another page: it becomes the page everyone works on.
  load(page) {
    PAGE.agency = page.agency || "";
    PAGE.title = page.title || "Untitled page";
    PAGE.updated = page.updated || "";
    PAGE.url = page.url || "";
    PAGE.sections = page.sections;
    PAGE.links = page.links || [];
    PAGE.images = page.images || [];
    this.reset({ silent: true });
    this.history = [];
    this.emit("load", page);
  }

  reset({ silent = false } = {}) {
    this.design = null;
    this.lens = defaultLens();
    this.rewrites = {};
    this.headline = null;
    this.composition = null;
    this.partnerFacts = new Map();
    this.log("reset", "original page");
    if (!silent) this.emit("reset");
    return { ok: true, lens: clone(this.lens) };
  }

  // ---- plumbing -----------------------------------------------------------------------

  log(kind, text) {
    this.history.push({ kind, text, at: Date.now() });
    if (this.history.length > 50) this.history.shift();
  }

  on(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit(kind, detail) {
    for (const fn of this.listeners) {
      try { fn(kind, detail, this); } catch (error) { console.error(error); }
    }
  }

  isRtl() {
    return RTL_LANGS.has(this.lens.lang.split("-")[0]);
  }

  // True when the page differs from the published one (any lens change or rewrite).
  isChanged() {
    return JSON.stringify(this.lens) !== JSON.stringify(defaultLens()) || Object.keys(this.rewrites).length > 0 || Boolean(this.headline) || Boolean(this.composition);
  }

  // What changed, in a few words, for the before/after switch.
  changeSummary() {
    const parts = [];
    if (this.composition) parts.push(`page rebuilt as ${this.composition.layout}: ${this.composition.blocks.filter((b) => !b.auto).length} blocks`);
    if (this.design) parts.push(this.design.vibe ? `own design “${this.design.vibe}”` : "own design");
    const n = Object.keys(this.rewrites).length;
    if (n) parts.push(`${n} section${n > 1 ? "s" : ""} rewritten`);
    const d = defaultLens();
    const l = this.lens;
    if (l.lang !== d.lang) parts.push(`language: ${l.lang}`);
    if (l.type_scale !== d.type_scale) parts.push(`type ${l.type_scale}`);
    if (l.contrast !== d.contrast) parts.push(`${l.contrast} contrast`);
    if (l.font !== d.font) parts.push(`${l.font} font`);
    if (l.density !== d.density) parts.push(`${l.density} spacing`);
    if (l.palette !== d.palette && !this.design) parts.push(`${l.palette} palette`);
    const moved = l.order.filter((id, i) => d.order[i] !== id).length;
    if (moved) parts.push(`${moved} sections reordered`);
    if (l.collapse.length) parts.push(`${l.collapse.length} folded`);
    if (l.steps) parts.push("numbered steps");
    return parts.join(" · ");
  }

  sectionView(id) {
    const original = PAGE.sections.find((s) => s.id === id);
    const rewrite = this.rewrites[id];
    return {
      id,
      title: rewrite ? rewrite.title : original.title,
      text: rewrite ? rewrite.text : original.text,
      rewritten: Boolean(rewrite),
      facts: lockedFacts(original.text),
      collapsed: this.lens.collapse.includes(id),
      highlighted: this.lens.highlight.includes(id),
    };
  }
}

App.page = new App();
