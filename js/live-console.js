// Live console: a real-time, readable account of what each agent is doing, built only
// from the runtime's trace events (agent spans, model calls and their streamed text,
// tool calls with their arguments and results) and the page's own fact-lock events.
import { App } from "./app.js";

const STAGES = [
  ["read", "Read"],
  ["plan", "Plan"],
  ["layout", "Rebuild"],
  ["words", "Words"],
  ["lock", "Fact lock"],
  ["done", "Done"],
];

const AGENT_ROLE = {
  liquid: "front agent · plans and answers",
  architect: "rebuilds the page · blocks, layout, style",
  plain_writer: "words · plain language, translation",
  marrow_power: "partner site · Marrow Point Power & Light",
};

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

const fmtSecs = (ms) => `${(ms / 1000).toFixed(1)}s`;
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

// The tail of a JSON argument string as readable text: escapes undone, quotes dropped.
function readableTail(raw, max = 150) {
  const tail = raw.slice(-max * 2)
    .replace(/\\n/g, " ⏎ ")
    .replace(/\\"/g, "”")
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/[{}[\]"]/g, " ")
    .replace(/\s+/g, " ");
  return tail.slice(-max).trim();
}

function parseArgs(args) {
  if (!args) return {};
  if (typeof args === "string") { try { return JSON.parse(args); } catch { return {}; } }
  return args;
}

function lensSummary(a) {
  const parts = [];
  if (a.reader) parts.push(`for “${a.reader}”`);
  for (const k of ["type_scale", "density", "contrast", "font", "palette", "motion"]) if (a[k]) parts.push(`${k.replace("_", " ")}: ${a[k]}`);
  if (a.lang) parts.push(`language: ${a.lang}`);
  if (a.steps) parts.push("numbered steps");
  if (a.order?.length) parts.push(`first: ${a.order.slice(0, 2).join(", ")}`);
  if (a.collapse?.length) parts.push(`folded: ${a.collapse.join(", ")}`);
  if (a.highlight?.length) parts.push(`highlighted: ${a.highlight.join(", ")}`);
  return parts.join(" · ") || "no changes";
}

function toolStartText(name, args) {
  const a = parseArgs(args);
  switch (name) {
    case "website_read_page": return "Reading the page: 7 sections, their locked numbers and your browser signals";
    case "website_apply_lens": return `Reshaping the layout: ${lensSummary(a)}`;
    case "website_rewrite_sections": {
      const secs = a.sections || [];
      const chars = secs.reduce((n, s) => n + String(s.text || "").length, 0);
      return `Sending ${plural(secs.length, "rewritten section")} (${chars.toLocaleString()} characters) to the fact lock`;
    }
    case "website_reset_page": return "Putting the published page back";
    case "website_compose_page": {
      const bl = (a.blocks || []).map((b) => b?.type).filter(Boolean);
      return `Rebuilding the whole page as a ${a.layout || "new"} layout: ${bl.join(", ") || "blocks"}`;
    }
    case "architect":
    case "plain_writer": return `Briefing ${name}: “${String(a.request || "").slice(0, 220)}”`;
    case "liquid_agentic_web_power_marrow_power": return `Asking another agentic site, Marrow Point Power & Light: “${String(a.request || "").slice(0, 200)}”`;
    default: return `Calling ${name}`;
  }
}

function toolEndText(name, preview, status) {
  if (status === "error") return "failed";
  const p = String(preview || "");
  if (name === "website_read_page") {
    const s = App.browserSignals();
    return `read · browser says ${(s.languages || []).join(", ") || "?"}, ${s.viewport_width_px}px${s.touch_screen ? ", touch" : ""}${s.prefers_reduced_motion ? ", reduced motion" : ""}`;
  }
  if (name === "website_apply_lens") return /"ok":\s*false/.test(p) ? "refused by the page" : "applied";
  if (name === "website_compose_page") {
    const built = p.match(/"built":(\d+)/);
    if (/"refused":\[\{/.test(p)) return `fact lock refused some blocks${built ? `, built ${built[1]}` : ""}`;
    return built ? `page rebuilt: ${built[1]} blocks, every number checked` : "checked by the fact lock";
  }
  if (name === "website_rewrite_sections") {
    const acc = p.match(/"accepted":\[([^\]]*)\]/);
    const n = acc ? (acc[1].match(/"/g) || []).length / 2 : null;
    if (/"refused":\[\{/.test(p)) return `fact lock refused some sections${n !== null ? `, accepted ${n}` : ""}`;
    return n !== null ? `fact lock accepted ${n}` : "checked by the fact lock";
  }
  if (name === "architect" || name === "plain_writer" || name === "liquid_agentic_web_power_marrow_power") {
    // The reply comes wrapped in an envelope ({"cruse":1,"text":"..."}), maybe cut short.
    const m = p.match(/"text":"((?:[^"\\]|\\.)*)/);
    const text = (m ? m[1] : p).replace(/\\n/g, " ").replace(/\\"/g, "”").replace(/^"|"$/g, "");
    return `reported back: “${text.slice(0, 160)}”`;
  }
  return "done";
}

export class LiveConsole {
  constructor(root, trace) {
    this.root = root;
    this.trace = trace;
    this.cards = new Map(); // agent span id -> card
    this.tools = new Map(); // tool span id -> row
    this.modelToAgent = new Map();
    this.build();
    trace.addEventListener("event", (e) => this.onEvent(e.detail));
    App.page.on((kind, detail) => this.onPage(kind, detail));
    setInterval(() => this.tick(), 100);
  }

  build() {
    this.root.textContent = "";
    const head = el("div", "lc-head");
    this.clock = el("span", "lc-clock", "0.0s");
    this.summary = el("span", "lc-summary", "Waiting for a reader");
    const dl = el("button", "lc-dl", "⤓ trace");
    dl.type = "button";
    dl.title = "Download this run's full trace (no key inside)";
    dl.addEventListener("click", () => this.download());
    head.append(this.summary, this.clock, dl);
    this.stages = el("ol", "lc-stages");
    this.stageEls = {};
    for (const [key, label] of STAGES) {
      const li = el("li", "", label);
      li.dataset.stage = key;
      this.stages.append(li);
      this.stageEls[key] = li;
    }
    this.feed = el("div", "lc-feed");
    this.feed.setAttribute("aria-live", "polite");
    this.feed.setAttribute("data-lenis-prevent", "");
    const empty = el("p", "lc-empty", "Pick a reader. Every step the agents take will appear here as it happens: who is working, what they are reading, what they are writing, and what the page accepts or refuses.");
    this.feed.append(empty);
    this.root.append(head, this.stages, this.feed);
  }

  reset() {
    this.cards.clear();
    this.tools.clear();
    this.modelToAgent.clear();
    this.feed.textContent = "";
    for (const li of Object.values(this.stageEls)) li.className = "";
    this.started = performance.now();
    this.ended = null;
    this.calls = 0;
    this.swapNote = null;
    this.tokens = 0;
  }

  stage(key, state = "done") {
    const keys = STAGES.map(([k]) => k);
    const idx = keys.indexOf(key);
    keys.forEach((k, i) => {
      const li = this.stageEls[k];
      if (i < idx && state === "active" && !li.classList.contains("done")) li.className = "done";
    });
    const li = this.stageEls[key];
    if (state === "done" || !li.classList.contains("done")) li.className = state;
  }

  scroll() {
    this.feed.scrollTop = this.feed.scrollHeight;
  }

  card(spanId, agent, parentTool) {
    const c = { agent, start: performance.now(), end: null, calls: 0, status: "starting", tail: "", mode: "" };
    const node = el("article", `lc-card agent-${agent}`);
    const top = el("header", "lc-card-top");
    const name = el("b", "lc-name", agent);
    const role = el("span", "lc-role", AGENT_ROLE[agent] || "partner agent");
    c.timeEl = el("span", "lc-time", "0.0s");
    top.append(name, role, c.timeEl);
    c.statusEl = el("p", "lc-status", "starting");
    c.streamEl = el("p", "lc-stream");
    c.streamEl.hidden = true;
    c.toolsEl = el("ul", "lc-tools");
    node.append(top, c.statusEl, c.streamEl, c.toolsEl);
    c.node = node;
    // A specialist's card sits under the tool row that briefed it.
    const host = parentTool && this.tools.get(parentTool);
    if (host) host.node.append(node);
    else this.feed.append(node);
    this.cards.set(spanId, c);
    this.scroll();
    return c;
  }

  setStatus(c, text, mode = "") {
    c.status = text;
    c.mode = mode;
    c.statusEl.textContent = text;
    c.node.dataset.mode = mode;
  }

  agentCardFor(spanId) {
    let id = spanId;
    for (let g = 0; id && g < 30; g++) {
      if (this.cards.has(id)) return this.cards.get(id);
      id = this.trace.spans.get(id)?.parent;
    }
    return null;
  }

  onEvent(ev) {
    switch (ev.kind) {
      case "run":
        if (ev.phase === "start") {
          this.reset();
          this.summary.textContent = `Reader: “${String(ev.input || "").slice(0, 70)}”`;
        }
        if (ev.phase === "end") {
          this.ended = performance.now();
          if (ev.status === "error") {
            this.summary.textContent = `Stopped: ${String(ev.error || "error").slice(0, 120)}`;
            this.root.classList.add("is-error");
          } else {
            this.stage("done");
            this.summary.textContent = `Done · ${plural(this.calls, "model call")}${this.swapNote ? ` · busy model swapped: ${this.swapNote}` : ""}${this.tokens ? ` · ${this.tokens.toLocaleString()} tokens` : ""}`;
          }
        }
        break;
      case "agent":
        if (ev.phase === "start") {
          const c = this.card(ev.id, ev.agent, ev.parent);
          this.setStatus(c, "starting", "start");
          if (ev.agent !== "liquid") this.stage("plan");
        }
        if (ev.phase === "end") {
          const c = this.cards.get(ev.id);
          if (c) {
            c.end = performance.now();
            c.node.classList.add(ev.status === "error" ? "is-error" : "is-done");
            this.setStatus(c, ev.status === "error" ? `stopped: ${String(ev.error || "").slice(0, 140)}` : `finished after ${plural(c.calls, "model call")}`, "done");
            c.streamEl.hidden = !c.reply;
            if (c.reply) c.streamEl.textContent = c.reply.slice(0, 320);
          }
        }
        break;
      case "model_call": {
        const c = this.agentCardFor(ev.parent);
        if (!c) break;
        if (ev.phase === "start") {
          c.calls++;
          this.calls++;
          c.tail = "";
          c.argChars = 0;
          c.reply = "";
          c.streamEl.hidden = true;
          clearInterval(c.cd);
          this.setStatus(c, `thinking · call ${c.calls} to ${ev.model || "your model"}`, "think");
        } else if (ev.phase === "update") {
          if (ev.chunkKind === "retry" && ev.retry) {
            const secs = (ev.retry.waitMs / 1000).toFixed(1);
            this.setStatus(c, ev.retry.reason === "rate limit"
              ? `provider rate limit (HTTP 429) · waiting ${secs}s as it asks, then retry ${ev.retry.attempt} of ${ev.retry.of}`
              : `${ev.model} is overloaded at the provider (HTTP ${ev.retry.status}) · retry ${ev.retry.attempt} of ${ev.retry.of || 2} in ${secs}s`, "error");
            this.countdown(c, ev.retry.waitMs);
          }
          if (ev.chunkKind === "swap" && ev.swap) {
            this.setStatus(c, `${ev.swap.from} still overloaded · switched to ${ev.swap.to}`, "think");
            this.swapNote = `${ev.swap.from} → ${ev.swap.to}`;
          }
          if (ev.chunkKind === "reasoning" && ev.reasoningChunk) {
            c.tail = (c.tail + ev.reasoningChunk).slice(-400);
            this.setStatus(c, "reasoning…", "think");
            this.showStream(c, c.tail);
          }
          if (ev.chunkKind === "content" && ev.streamChunk) {
            c.reply = (c.reply || "") + ev.streamChunk;
            this.setStatus(c, "writing its answer…", "write");
            this.showStream(c, c.reply.slice(-260));
          }
          if (ev.chunkKind === "toolArgs" && ev.toolArgsChunk) {
            const t = ev.toolArgsChunk;
            c.args = c.args || {};
            c.args[t.index] = (c.args[t.index] || "") + t.chunk;
            const label = t.name ? t.name.replace("website_", "") : "a tool call";
            this.setStatus(c, `writing ${label} · ${t.chars.toLocaleString()} characters`, "write");
            this.showStream(c, readableTail(c.args[t.index]));
          }
        } else if (ev.phase === "end") {
          c.args = {};
          clearInterval(c.cd);
          if (ev.usage?.total_tokens) this.tokens += ev.usage.total_tokens;
          if (ev.status === "error") this.setStatus(c, `model error: ${String(ev.error || "").slice(0, 160)}`, "error");
          else if (ev.toolCalls?.length) this.setStatus(c, `calling ${ev.toolCalls.map((n) => n.replace("website_", "")).join(" + ")}`, "tool");
          else this.setStatus(c, "answer ready", "write");
        }
        break;
      }
      case "tool": {
        const c = this.agentCardFor(ev.parent);
        if (ev.phase === "start") {
          const li = el("li", "lc-tool");
          li.dataset.state = "running";
          const name = el("code", "", String(ev.tool || "").replace("website_", "page."));
          const text = el("span", "lc-tool-text", toolStartText(ev.tool, ev.args));
          const res = el("span", "lc-tool-res", "…");
          li.append(name, text, res);
          const row = { node: li, res, start: performance.now(), name: ev.tool };
          this.tools.set(ev.id, row);
          (c ? c.toolsEl : this.feed).append(li);
          if (ev.tool === "website_read_page") this.stage("read", "active");
          if (ev.tool === "architect" || ev.tool === "plain_writer") this.stage("plan");
          if (ev.tool === "website_apply_lens" || ev.tool === "website_compose_page") this.stage("layout", "active");
          if (ev.tool === "website_rewrite_sections") this.stage("lock", "active");
          this.scroll();
        }
        if (ev.phase === "end") {
          const row = this.tools.get(ev.id);
          if (!row) break;
          row.node.dataset.state = ev.status === "error" ? "error" : "ok";
          row.res.textContent = `${toolEndText(row.name, ev.resultPreview, ev.status)} · ${fmtSecs(performance.now() - row.start)}`;
          if (row.name === "website_read_page") this.stage("read");
          if (row.name === "website_apply_lens" || row.name === "website_compose_page") this.stage("layout");
          if (row.name === "plain_writer") this.stage("words");
        }
        break;
      }
      case "remote_fetch":
      case "remote_call":
        if (ev.phase === "start") {
          const li = el("div", "lc-tool lc-peer", `Contacting another agentic site: ${ev.peer || ev.url || ""}`);
          this.feed.append(li);
          this.scroll();
        }
        break;
      case "consent": {
        const li = el("div", "lc-tool lc-peer", `Consent for ${ev.peerOrigin}: ${ev.decision || "asked"}`);
        this.feed.append(li);
        break;
      }
      default:
        break;
    }
  }

  // A plain line outside an agent run (previews, resets).
  note(who, what, cls = "") {
    this.feed.querySelector(".lc-empty")?.remove();
    const li = el("div", `lc-note ${cls}`);
    li.append(el("b", "", who), el("span", "", what));
    this.feed.append(li);
    while (this.feed.children.length > 80) this.feed.firstChild.remove();
    this.scroll();
  }

  // Ticks the wait down in the card's stream line, so a pause never looks frozen.
  countdown(c, ms) {
    clearInterval(c.cd);
    const end = performance.now() + ms;
    c.streamEl.hidden = false;
    c.cd = setInterval(() => {
      const left = Math.max(0, end - performance.now());
      c.streamEl.textContent = `resuming in ${(left / 1000).toFixed(1)}s…`;
      if (!left) clearInterval(c.cd);
    }, 100);
  }

  download() {
    const data = { site: location.href, exportedAt: new Date().toISOString(), events: this.trace.export ? this.trace.export() : this.trace.events };
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
    a.download = `liquid-trace-${Date.now()}.json`;
    a.click();
  }

  showStream(c, text) {
    c.streamEl.hidden = false;
    c.streamEl.textContent = text;
  }

  onPage(kind, detail) {
    this.feed.querySelector(".lc-empty")?.remove();
    if (!this.started && kind !== "reset") this.summary.textContent = "Sample preview: no model was called";
    if (kind === "refused") {
      for (const r of detail) {
        const li = el("div", "lc-lock is-refused", `Fact lock refused “${r.id}”${r.missing ? `: it lost ${r.missing.join(", ")}` : ""}. Sent back to plain_writer to fix.`);
        this.feed.append(li);
      }
      this.stage("lock", "active");
      this.scroll();
    }
    if (kind === "rewrite") {
      const li = el("div", "lc-lock", `Fact lock passed ${plural(detail.length, "section")}: every number kept. The page is rewriting itself.`);
      this.feed.append(li);
      this.stage("words");
      this.stage("lock");
      this.scroll();
    }
    if ((kind === "lens" || kind === "compose") && this.started) this.stage("layout");
  }

  tick() {
    if (!this.started) return;
    const now = this.ended || performance.now();
    this.clock.textContent = fmtSecs(now - this.started);
    for (const c of this.cards.values()) c.timeEl.textContent = fmtSecs((c.end || now) - c.start);
  }
}
