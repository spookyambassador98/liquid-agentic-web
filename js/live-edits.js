// Live edits: the visitor watches the agents change the page one detail at a time,
// instead of seeing only the final result.
//
// Two sources feed it:
// 1. While a model streams a rewrite_sections call, the half-written arguments are
//    parsed as they arrive and typed straight into the page as drafts.
// 2. When a site action runs, its change is played out before it is committed: lens
//    fields land one by one (type, contrast, order, folds…), and any rewritten section
//    the visitor has not yet watched is typed in. Providers that send a tool call in one
//    piece, and the no-key previews, therefore look the same as a streamed run.
// The fact lock still decides: a refused section is flagged red and goes back.
import { App } from "./app.js";

const LENS_STEPS = [
  ["reader", (v) => `shaping for “${v}”`],
  ["lang", (v) => `language → ${v}`],
  ["palette", (v) => `palette → ${v}`],
  ["contrast", (v) => `contrast → ${v}`],
  ["font", (v) => `font → ${v}`],
  ["type_scale", (v) => `type size → ${v}`],
  ["density", (v) => `spacing → ${v}`],
  ["order", (v) => `moving ${v[0]} to the top`],
  ["highlight", (v) => `highlighting ${v.join(", ")}`],
  ["collapse", (v) => `folding ${v.join(", ")}`],
  ["steps", (v) => (v ? "numbered steps on" : "steps off")],
  ["motion", (v) => `motion → ${v}`],
];

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Parse a JSON prefix by closing whatever is still open. Returns null if it cannot.
export function parsePartialJson(raw) {
  const src = String(raw || "");
  let inStr = false;
  let esc = false;
  const stack = [];
  for (const ch of src) {
    if (inStr) {
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === "{" || ch === "[") stack.push(ch);
    else if (ch === "}" || ch === "]") stack.pop();
  }
  let text = src;
  if (inStr) {
    text = text.replace(/\\u[0-9a-fA-F]{0,3}$/, "").replace(/\\$/, "");
    text += '"';
  }
  const close = () => stack.slice().reverse().map((c) => (c === "{" ? "}" : "]")).join("");
  const attempts = [
    text,
    text.replace(/,\s*$/, ""),
    text.replace(/,?\s*"[^"]*"\s*:\s*$/, ""),
    text.replace(/,?\s*"[^"]*"\s*:\s*[^,{}\[\]"]*$/, ""),
    text.replace(/,?\s*"[^"]*"\s*$/, ""),
  ];
  for (const t of attempts) {
    try { return JSON.parse(t + close()); } catch { /* next */ }
  }
  return null;
}

// Partner tool names (from the network URL) and the label the page shows for them.
const PARTNER_LABELS = { liquid_agentic_web_power_marrow_power: "Marrow Point Power & Light" };

export class LiveEdits {
  constructor(docView, app = App.page) {
    this.doc = docView;
    this.app = app;
    this.streams = new Map(); // "span:index" -> raw argument text
    this.remoteTools = new Map(); // tool span id -> partner tool name
    this.streamed = new Map(); // section id -> characters already shown from a stream
    this.follow = true;
    this.reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    app.live = this;
    this.onStep = null; // (who, what) for each visible change, e.g. to log a preview
    // Following the edit scrolls the page; a visitor who scrolls takes over.
    for (const ev of ["wheel", "touchmove", "keydown"]) {
      window.addEventListener(ev, () => { if (this.busy) this.follow = false; }, { passive: true });
    }
  }

  // Listen to the runtime's trace for streamed tool arguments.
  watch(trace) {
    trace.addEventListener("event", (e) => {
      const ev = e.detail;
      if (ev.kind === "run" && ev.phase === "start") { this.follow = true; this.streamed.clear(); }
      if (ev.kind === "run" && ev.phase === "end") { this.doc.endDrafts([]); this.doc.endDraftTitle(); this.doc.penHide(); if (!this.composing) this.doc.composeView.clearPlan(); this.planned = false; }
      // A partner site's answer: its numbers are the only ones a partner note may add.
      if (ev.kind === "tool" && ev.phase === "start" && ev.toolKind === "remote network") this.remoteTools.set(ev.id, ev.tool);
      if (ev.kind === "tool" && ev.phase === "end" && this.remoteTools.has(ev.id)) {
        const label = this.remoteTools.get(ev.id);
        this.remoteTools.delete(ev.id);
        const m = String(ev.resultPreview || "").match(/"text":"((?:[^"\\]|\\.)*)/);
        this.app.notePartner(PARTNER_LABELS[label] || label, m ? m[1] : ev.resultPreview);
      }
      if (ev.kind !== "model_call") return;
      if (ev.phase === "update" && ev.chunkKind === "toolArgs" && ev.toolArgsChunk) this.onArgs(ev);
      if (ev.phase === "end") {
        for (const key of [...this.streams.keys()]) if (key.startsWith(`${ev.id}:`)) this.streams.delete(key);
      }
    });
  }

  onArgs(ev) {
    const t = ev.toolArgsChunk;
    if (/compose_page$/.test(t.name || "")) return this.onComposeArgs(ev);
    if (!/rewrite_sections$/.test(t.name || "")) return;
    const key = `${ev.id}:${t.index}`;
    this.streams.set(key, (this.streams.get(key) || "") + (t.chunk || ""));
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = null;
      const args = parsePartialJson(this.streams.get(key));
      if (!args) return;
      if (typeof args.headline === "string" && args.headline) this.doc.draftTitle(args.headline);
      const secs = Array.isArray(args.sections) ? args.sections : [];
      const last = secs[secs.length - 1];
      for (const s of secs) {
        if (!s || !s.id || typeof s.text !== "string") continue;
        this.doc.draft(s.id, s.title, s.text, { caret: s === last });
        this.streamed.set(s.id, s.text.length);
      }
      if (last?.id) {
        this.doc.penTo(last.id, "plain_writer", `writing · ${last.text?.length || 0} chars`);
        this.followTo(last.id);
      }
    });
  }

  // The architect's compose_page call, streaming: its blocks appear as a blueprint.
  onComposeArgs(ev) {
    const t = ev.toolArgsChunk;
    const key = `${ev.id}:${t.index}`;
    this.streams.set(key, (this.streams.get(key) || "") + (t.chunk || ""));
    if (this.cframe) return;
    this.cframe = requestAnimationFrame(() => {
      this.cframe = null;
      const args = parsePartialJson(this.streams.get(key));
      const blocks = Array.isArray(args?.blocks) ? args.blocks.filter((b) => b && b.type) : [];
      if (!blocks.length) return;
      this.planned = true;
      this.followTo("head");
      this.doc.composeView.blueprint(blocks, args.layout);
    });
  }

  followTo(id) {
    if (!this.follow) return;
    const node = id === "head" ? this.doc.titleNode : this.doc.nodes.get(id)?.node;
    if (!node) return;
    const box = node.getBoundingClientRect();
    // Wide screens: the page has its own scroll window; follow the edit inside it.
    const sc = document.querySelector("#doc-scroll");
    if (sc && sc.scrollHeight > sc.clientHeight + 4 && getComputedStyle(sc).overflowY !== "visible") {
      const r = sc.getBoundingClientRect();
      if (box.top > r.top + 40 && box.top < r.top + r.height * 0.55) return;
      sc.scrollTo({ top: sc.scrollTop + box.top - r.top - 60, behavior: "smooth" });
      return;
    }
    const vh = window.innerHeight;
    if (box.top > 110 && box.top < vh * 0.55) return;
    let target = window.scrollY + box.top - 140;
    // Never scroll past the demo, or the agents panel beside it would leave the screen.
    const grid = document.querySelector(".demo-grid");
    if (grid) {
      const g = grid.getBoundingClientRect();
      target = Math.min(target, window.scrollY + g.bottom - window.innerHeight + 24);
      target = Math.max(target, window.scrollY + g.top - 96);
    }
    if (window.LiquidScroll) window.LiquidScroll.scrollTo(target, { duration: 0.9 });
    else window.scrollTo({ top: target, behavior: "smooth" });
  }


  // ---- played site actions -----------------------------------------------------------

  // Played changes take turns: a layout move and a rewrite at once would fight over the
  // same boxes mid-animation.
  serial(fn) {
    const run = (this.queue || Promise.resolve()).then(fn, fn);
    this.queue = run.catch(() => {});
    return run;
  }

  playLens(args) {
    return this.serial(() => this._playLens(args));
  }

  playRewrite(args) {
    return this.serial(() => this._playRewrite(args));
  }

  playCompose(args) {
    return this.serial(() => this._playCompose(args));
  }

  // The rebuild: the blueprint (drawn here when it did not stream in), the fact lock's
  // verdict on each block, then the old page lifts away and the blocks assemble.
  async _playCompose(args) {
    const view = this.doc.composeView;
    if (this.reduce) return this.app.compose(args);
    this.busy = true;
    this.composing = true;
    try {
      this.followTo("head");
      const blocks = Array.isArray(args?.blocks) ? args.blocks.filter((b) => b && b.type) : [];
      if (!this.planned) {
        this.onStep?.("architect", `plan: a ${args?.layout || "story"} page of ${blocks.length} blocks`);
        for (let i = 0; i < blocks.length; i++) {
          view.blueprint(blocks.slice(0, i + 1), args?.layout);
          await wait(240);
        }
        await wait(300);
      }
      this.doc.penSay("fact lock", "checking every number in every block");
      await wait(500);
      const result = this.app.compose(args);
      for (const r of result.refused || []) {
        const wire = view.plan.children[r.index];
        if (wire) wire.classList.add("is-refused");
        this.doc.penSay("fact lock", `refused ${r.type || "block"}${r.invented ? `: ${r.invented.join(", ")} is not on the page` : ""}`);
        this.onStep?.("fact lock", `refused block ${r.index + 1} (${r.type}): ${r.reason}`);
        await wait(900);
      }
      if (this.app.composition && result.built) {
        await view.render(this.app.composition, {
          animate: true,
          onBlock: (b) => { if (!b.auto) this.onStep?.("architect", `built ${b.type}${b.title ? `: “${b.title.slice(0, 40)}”` : ""}`); },
        });
      } else view.clearPlan();
      await wait(400);
      return result;
    } finally {
      this.busy = false;
      this.composing = false;
      this.planned = false;
      setTimeout(() => this.doc.penHide(), 900);
    }
  }

  async _playLens(args) {
    const check = this.app.checkLens(args || {});
    if (!check.ok || this.reduce) return this.app.applyLens(args || {});
    this.busy = true;
    try {
      this.followTo("head");
      for (const [key, label] of LENS_STEPS) {
        const v = args[key];
        if (v === undefined || (Array.isArray(v) && !v.length)) continue;
        const target = key === "order" ? v[0] : key === "highlight" || key === "collapse" ? v[0] : "head";
        this.doc.penTo(target, "architect", label(v));
        this.onStep?.("architect", label(v));
        await wait(260);
        this.app.applyLens({ [key]: v });
        await wait(key === "order" ? 1100 : 520);
      }
      const result = this.app.applyLens(args);
      await wait(700); // let the last move settle before anything else changes the boxes
      return result;
    } finally {
      this.busy = false;
      setTimeout(() => this.doc.penHide(), 600);
    }
  }

  async _playRewrite(args) {
    const items = Array.isArray(args?.sections) ? args.sections : [];
    if (this.reduce || !items.length) {
      const r = this.app.rewriteSections(args);
      this.doc.endDrafts(r.accepted || []);
      return r;
    }
    this.busy = true;
    try {
      const verdicts = items.map((item) => ({ item, check: this.app.checkSection(item) }));
      if (args.headline && verdicts.some((v) => v.check.ok)) {
        this.followTo("head");
        this.doc.penTo("head", "plain_writer", "new headline");
        this.onStep?.("plain_writer", `headline: “${args.headline.slice(0, 60)}”`);
        await this.type((n) => this.doc.draftTitle(args.headline.slice(0, n)), args.headline.length, 500);
      }
      // Type each accepted section the visitor has not already watched stream in.
      const toType = verdicts.filter((v) => v.check.ok && (this.streamed.get(v.item.id) || 0) < v.check.text.length * 0.9);
      const budget = Math.min(6500, 900 * toType.length + 2500);
      const total = toType.reduce((n, v) => n + v.check.text.length, 0) || 1;
      for (const { item, check } of toType) {
        this.followTo(item.id);
        this.doc.penTo(item.id, "plain_writer", `rewriting “${check.title.slice(0, 32)}”`);
        this.onStep?.("plain_writer", `rewriting “${check.title.slice(0, 40)}”`);
        const ms = Math.max(450, Math.round((check.text.length / total) * budget));
        await this.type((n) => this.doc.draft(item.id, check.title, check.text.slice(0, n)), check.text.length, ms);
      }
      for (const { item, check } of verdicts) {
        if (check.ok) continue;
        this.doc.penTo(item.id, "fact lock", "refused");
        this.doc.flagRefused(item.id, check.refusal.missing);
        this.onStep?.("fact lock", `refused ${item.id}: lost ${(check.refusal.missing || []).join(", ")}`);
        await wait(700);
      }
      this.doc.penSay("fact lock", "checking every number");
      await wait(350);
      const result = this.app.rewriteSections(args);
      this.doc.endDraftTitle();
      this.doc.endDrafts(result.accepted || []);
      return result;
    } finally {
      this.busy = false;
      for (const v of items) this.streamed.delete(v?.id);
      setTimeout(() => this.doc.penHide(), 900);
    }
  }

  // Calls draw(n) with a growing character count over about ms milliseconds.
  type(draw, length, ms) {
    return new Promise((resolve) => {
      const start = performance.now();
      const step = () => {
        const k = Math.min(1, (performance.now() - start) / ms);
        draw(Math.max(1, Math.round(length * k)));
        if (k < 1) requestAnimationFrame(step);
        else resolve();
      };
      requestAnimationFrame(step);
    });
  }
}
