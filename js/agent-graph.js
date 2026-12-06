// Live view of the agent network, driven only by the runtime's trace bus: every agent
// start, model call, page action and peer call becomes light travelling along an edge.
// Nothing here is simulated; with no trace events, nothing moves.

const NODES = {
  you: { label: "you", x: 0.5, y: 0.08, r: 9 },
  liquid: { label: "liquid", x: 0.5, y: 0.36, r: 18 },
  typesetter: { label: "typesetter", x: 0.18, y: 0.62, r: 13 },
  plain_writer: { label: "plain_writer", x: 0.82, y: 0.62, r: 13 },
  page: { label: "page · fact lock", x: 0.5, y: 0.9, r: 12 },
  model: { label: "your model", x: 0.08, y: 0.22, r: 10 },
  peers: { label: "other sites", x: 0.92, y: 0.22, r: 10 },
};

const EDGES = [
  ["you", "liquid"], ["liquid", "typesetter"], ["liquid", "plain_writer"],
  ["typesetter", "page"], ["plain_writer", "page"], ["liquid", "page"],
  ["liquid", "model"], ["typesetter", "model"], ["plain_writer", "model"], ["liquid", "peers"],
];

const COLORS = { lime: "212,255,58", violet: "155,123,255", ember: "255,107,61", white: "242,239,232" };

export class AgentGraph {
  constructor(canvas, trace, { onLog, onState } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.trace = trace;
    this.onLog = onLog || (() => {});
    this.onState = onState || (() => {});
    this.particles = [];
    this.heat = Object.fromEntries(Object.keys(NODES).map((k) => [k, 0]));
    this.active = new Map(); // span id -> agent name
    this.flash = { page: null };
    this.resize();
    window.addEventListener("resize", () => this.resize());
    trace.addEventListener("event", (e) => this.onEvent(e.detail));
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const r = this.canvas.getBoundingClientRect();
    this.w = r.width;
    this.h = r.height;
    this.canvas.width = r.width * dpr;
    this.canvas.height = r.height * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  pos(name) {
    const n = NODES[name];
    return [n.x * this.w, n.y * this.h];
  }

  send(from, to, color = "lime", count = 6) {
    if (!NODES[from] || !NODES[to]) return;
    for (let i = 0; i < count; i++) {
      this.particles.push({ from, to, t: -i * 0.06, speed: 0.012 + Math.random() * 0.006, color, jitter: (Math.random() - 0.5) * 14 });
    }
    this.heat[to] = Math.min(1, this.heat[to] + 0.6);
  }

  agentOf(spanId) {
    let id = spanId;
    for (let guard = 0; id && guard < 30; guard++) {
      if (this.active.has(id)) return this.active.get(id);
      id = this.trace.spans.get(id)?.parent;
    }
    return "liquid";
  }

  onEvent(ev) {
    const nodeFor = (agent) => (NODES[agent] ? agent : "liquid");
    switch (ev.kind) {
      case "run":
        if (ev.phase === "start") { this.send("you", "liquid", "white", 8); this.onState("live"); this.onLog("you", "asked Liquid to reshape the page"); }
        if (ev.phase === "end") { this.onState(ev.status === "error" ? "error" : "idle"); if (ev.status === "error") this.onLog("error", ev.error || "run failed", "err"); }
        break;
      case "agent":
        if (ev.phase === "start") {
          this.active.set(ev.id, ev.agent);
          if (ev.agent !== "liquid" && NODES[ev.agent]) { this.send("liquid", ev.agent, "violet", 8); this.onLog(ev.agent, "picked up the task"); }
        }
        if (ev.phase === "end" && NODES[ev.agent] && ev.agent !== "liquid") this.send(ev.agent, "liquid", "violet", 5);
        break;
      case "model_call": {
        const agent = nodeFor(this.agentOf(ev.parent));
        if (ev.phase === "start") this.send(agent, "model", "white", 4);
        if (ev.phase === "end") {
          this.send("model", agent, ev.status === "error" ? "ember" : "white", 4);
          if (ev.status === "error") this.onLog(agent, `model error: ${String(ev.error || "").slice(0, 80)}`, "err");
        }
        break;
      }
      case "tool": {
        const agent = nodeFor(this.agentOf(ev.parent));
        const tool = String(ev.tool || "");
        if (!tool.startsWith("website_")) break;
        if (ev.phase === "start") {
          this.send(agent, "page", "lime", 7);
          this.onLog(agent, tool.replace("website_", ""));
        }
        if (ev.phase === "end") {
          this.send("page", agent, "lime", 5);
        }
        break;
      }
      case "remote_fetch":
      case "remote_call":
        if (ev.phase === "start") { this.send("liquid", "peers", "lime", 6); this.onLog("peer", ev.peer || ev.url || "calling another site"); }
        break;
      case "consent":
        this.onLog("consent", `${ev.peerOrigin}: ${ev.decision || "asked"}`);
        break;
      default:
        break;
    }
  }

  // The page's fact lock refused a rewrite: flash the page node violet.
  lockFlash() {
    this.flash.page = { t: 1, color: "violet" };
    this.heat.page = 1;
  }

  loop() {
    requestAnimationFrame(this.loop);
    const { ctx, w, h } = this;
    if (!w) return;
    ctx.clearRect(0, 0, w, h);
    // edges
    for (const [a, b] of EDGES) {
      const [x1, y1] = this.pos(a);
      const [x2, y2] = this.pos(b);
      const heat = Math.max(this.heat[a], this.heat[b]);
      ctx.strokeStyle = `rgba(${COLORS.white},${0.08 + heat * 0.25})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.quadraticCurveTo((x1 + x2) / 2 + (y2 - y1) * 0.12, (y1 + y2) / 2 - (x2 - x1) * 0.12, x2, y2);
      ctx.stroke();
    }
    // particles
    ctx.globalCompositeOperation = "lighter";
    this.particles = this.particles.filter((p) => p.t < 1);
    for (const p of this.particles) {
      p.t += p.speed;
      if (p.t < 0) continue;
      const [x1, y1] = this.pos(p.from);
      const [x2, y2] = this.pos(p.to);
      const cx = (x1 + x2) / 2 + (y2 - y1) * 0.12 + p.jitter;
      const cy = (y1 + y2) / 2 - (x2 - x1) * 0.12;
      const t = p.t;
      const x = (1 - t) * (1 - t) * x1 + 2 * (1 - t) * t * cx + t * t * x2;
      const y = (1 - t) * (1 - t) * y1 + 2 * (1 - t) * t * cy + t * t * y2;
      const g = ctx.createRadialGradient(x, y, 0, x, y, 9);
      g.addColorStop(0, `rgba(${COLORS[p.color]},.95)`);
      g.addColorStop(1, `rgba(${COLORS[p.color]},0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, 9, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalCompositeOperation = "source-over";
    // nodes
    for (const [name, n] of Object.entries(NODES)) {
      const [x, y] = this.pos(name);
      const heat = this.heat[name];
      this.heat[name] *= 0.965;
      if (heat > 0.02) {
        const g = ctx.createRadialGradient(x, y, n.r, x, y, n.r * 3.2);
        g.addColorStop(0, `rgba(${name === "page" ? COLORS.lime : COLORS.violet},${heat * 0.5})`);
        g.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, n.r * 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = name === "page" ? `rgba(${COLORS.lime},${0.75 + heat * 0.25})` : "#15151d";
      if (name === "page" && this.flash.page) {
        ctx.fillStyle = `rgba(${COLORS.violet},${0.6 + this.flash.page.t * 0.4})`;
        this.flash.page.t -= 0.01;
        if (this.flash.page.t <= 0) this.flash.page = null;
      }
      ctx.strokeStyle = `rgba(${COLORS.white},${0.3 + heat * 0.6})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(x, y, n.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = `rgba(${COLORS.white},${0.55 + heat * 0.45})`;
      ctx.font = "500 10px 'JetBrains Mono', monospace";
      ctx.textAlign = "center";
      ctx.fillText(n.label, x, y + n.r + 14 > h - 2 ? y - n.r - 6 : y + n.r + 14);
    }
  }
}
