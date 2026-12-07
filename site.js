// Boots the browser runtime and connects it to the page.
//
// The runtime's own chat, agent panel and model settings live in the engine room. The
// dock under the live page sends the visitor's words to the same engine, so both share
// one conversation, one consent policy and one key. The page keeps working when the
// runtime fails to load.
import { App } from "./js/app.js";
import { AgentGraph } from "./js/agent-graph.js";
import { LiveConsole } from "./js/live-console.js";

const $ = (s) => document.querySelector(s);

class Liquid {
  static engine = null;
  static busy = false;

  static async start() {
    Liquid.wireEngineRoom();
    Liquid.wireDock();
    Liquid.wireCompare();
    const status = $("#assistant-status");
    const siteBase = new URL("./", import.meta.url).href;
    Liquid.fillNetworkUrl(siteBase);
    try {
      const watchdog = setTimeout(() => {
        if (!Liquid.engine) status.textContent = "Still loading the agent network. A slow connection can take a few seconds; reload if this stays.";
      }, 12000);
      const { boot } = await import("./runtime/index.js");
      const booted = await boot("#agent-app", {
        originUrl: siteBase,
        sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
      });
      clearTimeout(watchdog);
      const engine = booted.engine;
      Liquid.engine = engine;
      window.LiquidEngine = engine;
      // Consent cards render in the runtime's chat, so show the engine room while one waits.
      const defaultConsent = engine.onConsent;
      engine.onConsent = async (info) => {
        Liquid.openEngine();
        return defaultConsent(info);
      };
      Liquid.graph = new AgentGraph($("#agent-graph"), engine.trace, {
        onLog: () => {},
        onState: Liquid.setPulse,
      });
      Liquid.console = new LiveConsole($("#live-console"), engine.trace);
      if (App.page.live) App.page.live.onStep = (who, what) => { if (Liquid.previewing) Liquid.console.note(who, what); };
      App.page.live?.watch(engine.trace);
      App.page.on((kind) => { if (kind === "refused") Liquid.graph.lockFlash(); });
      const ready = Liquid.hasModel();
      $(".nav-engine")?.classList.toggle("is-ready", ready);
      status.textContent = ready
        ? "Agent network loaded. Your model is connected."
        : "Agent network loaded. Add a model below to run it.";
      Liquid.setDock(ready
        ? "Ready. Pick a reader or describe yourself. The agents run in this tab, on your model."
        : null);
      if (!ready) Liquid.needModelMessage();
      if (ready && sessionStorage.getItem("liquid-return") === "demo") {
        sessionStorage.removeItem("liquid-return");
        setTimeout(() => document.querySelector("#demo")?.scrollIntoView({ behavior: "smooth" }), 600);
      }
      if (Liquid.queued) {
        const q = Liquid.queued;
        Liquid.queued = null;
        setTimeout(() => Liquid.reshape(q), 50);
      }
      return engine;
    } catch (error) {
      console.error("Runtime failed to load", error);
      Liquid.bootFailed = true;
      status.textContent = "The agent runtime could not load. The page itself still works.";
      Liquid.setDock(`The agent runtime could not load in this browser (${String(error?.message || error).slice(0, 120)}). The page itself still works; reload to try again.`);
      return null;
    }
  }

  static hasModel() {
    const e = Liquid.engine;
    if (!e) return false;
    return Boolean(e.mockLLM || e.publisherFundedLLM || (e.byokKey && e.byokKey !== "demo"));
  }

  // ---- engine room ------------------------------------------------------------------

  static wireEngineRoom() {
    for (const b of document.querySelectorAll("[data-open-engine]")) b.addEventListener("click", () => Liquid.openEngine());
    for (const b of document.querySelectorAll("[data-close-engine]")) b.addEventListener("click", () => Liquid.closeEngine());
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && $("#engine").classList.contains("is-open")) Liquid.closeEngine(); });
  }

  static openEngine({ settings = false } = {}) {
    const engineEl = $("#engine");
    if (engineEl.classList.contains("is-open")) return;
    Liquid.lastFocus = document.activeElement;
    engineEl.classList.add("is-open");
    engineEl.setAttribute("aria-hidden", "false");
    window.LiquidScroll?.stop();
    if (settings) {
      const details = engineEl.querySelector("[data-ns-slot='settings'] details");
      if (details) details.open = true;
    }
    setTimeout(() => engineEl.querySelector(".engine-close")?.focus(), 50);
  }

  static closeEngine() {
    const engineEl = $("#engine");
    engineEl.classList.remove("is-open");
    engineEl.setAttribute("aria-hidden", "true");
    window.LiquidScroll?.start();
    Liquid.lastFocus?.focus?.();
  }

  // ---- dock ---------------------------------------------------------------------------

  static wireDock() {
    const form = $("#dock");
    // On a phone the dock floats over the page while the live demo is on screen.
    new IntersectionObserver(([entry]) => document.body.classList.toggle("demo-in-view", entry.isIntersecting), { rootMargin: "-30% 0px -10% 0px" })
      .observe($("#demo"));
    const input = $("#dock-input");
    for (const chip of document.querySelectorAll(".chip")) {
      chip.addEventListener("click", () => {
        input.value = chip.dataset.reader;
        for (const c of document.querySelectorAll(".chip")) c.classList.toggle("is-active", c === chip);
        if (!Liquid.hasModel() && chip.dataset.preview) Liquid.preview(chip.dataset.preview);
        else form.requestSubmit();
      });
    }
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const text = input.value.trim();
      if (text) Liquid.reshape(text);
    });
    $("#dock-reset").addEventListener("click", () => {
      App.page.reset();
      Liquid.say("");
      Liquid.engine?.resetHistory();
      for (const c of document.querySelectorAll(".chip")) c.classList.remove("is-active");
      Liquid.log("page", "back to the published original");
    });
  }

  static setDock(text) {
    const s = $("#dock-status");
    if (text !== null) s.textContent = text;
  }

  static needModelMessage() {
    const s = $("#dock-status");
    s.textContent = "No model connected yet: the first three readers show a sample result. To run the agents live on your own words, connect a model in the ";
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = "engine room";
    b.addEventListener("click", () => { sessionStorage.setItem("liquid-return", "demo"); Liquid.openEngine({ settings: true }); });
    s.append(b, document.createTextNode(". Your key stays in this browser. Otari and OpenRouter can connect without copying a key."));
  }

  static async reshape(text) {
    if (Liquid.busy) return;
    if (!Liquid.engine) {
      // Still booting: keep the request and start it the moment the network is loaded.
      if (Liquid.bootFailed) { Liquid.setDock("The agent runtime could not load in this browser. Reload the page to try again."); return; }
      Liquid.queued = text;
      Liquid.setDock("Loading the agent network… your request will start by itself in a moment.");
      return;
    }
    if (!Liquid.hasModel()) { Liquid.needModelMessage(); sessionStorage.setItem("liquid-return", "demo"); Liquid.openEngine({ settings: true }); return; }
    Liquid.busy = true;
    $(".demo-side")?.classList.add("is-running");
    const go = $(".dock-go");
    go.disabled = true;
    go.classList.add("is-busy");
    Liquid.say("");
    $("#doc-scroll")?.scrollTo({ top: 0, behavior: "smooth" });
    Liquid.setDock("Liquid is reading the page and you… Follow every step in Agents at work.");
    Liquid.bringConsoleIntoView();
    const started = performance.now();
    try {
      const before = App.page.composeCount || 0;
      let result = await Liquid.engine.runTurn(text);
      // Small models sometimes answer in words (or with a question) instead of rebuilding.
      // The page holds them to it once: same conversation, a firmer ask.
      if ((App.page.composeCount || 0) === before) {
        Liquid.log("liquid", "answered without rebuilding the page: asking again, firmly");
        Liquid.console?.note("Liquid", "The model answered without rebuilding the page. Asking it again to rebuild now.", "lc-peer");
        Liquid.setDock("The model answered in words only. Asking it again to rebuild the whole page…");
        result = await Liquid.engine.runTurn(`Do not ask me anything. Rebuild the whole page for me now: call architect, then answer. My words were: "${text.slice(0, 300)}". If they do not say who I am, build it for a busy reader on a phone who wants a fresh, modern page.`);
      }
      const rebuilt = (App.page.composeCount || 0) > before;
      const secs = ((performance.now() - started) / 1000).toFixed(1);
      Liquid.say(result.text || "");
      Liquid.setDock(rebuilt
        ? `Rebuilt in ${secs}s. Every number on the page is the published one. Try another reader, or press Original.`
        : `This model did not rebuild the page (${secs}s). Try a larger model in the engine room, or one of the readers above.`);
    } catch (error) {
      console.error(error);
      Liquid.setPulse("error");
      Liquid.setDock(Liquid.friendlyError(error));
    } finally {
      Liquid.busy = false;
      $(".demo-side")?.classList.remove("is-running");
      go.disabled = false;
      go.classList.remove("is-busy");
    }
  }

  // A sample of the partner call: Liquid's agent asks Marrow Point Power & Light's agent
  // one question, and the saved answer becomes the facts a partner note may quote.
  static async previewPartner(partner) {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const c = Liquid.console;
    const doc = App.page.live?.doc;
    doc?.penSay("liquid", `asking ${partner.label}…`);
    c?.note("liquid → partner site", `${partner.label}: “${partner.question}”`, "lc-peer");
    Liquid.graph?.send("liquid", "peers", "lime", 8);
    await wait(1400);
    Liquid.graph?.send("peers", "liquid", "lime", 8);
    c?.note(`${partner.label}'s agent`, `answered: “${partner.answer}”`, "lc-peer is-answer");
    App.page.notePartner(partner.label, partner.answer);
    doc?.penSay("liquid", "partner answered · passing it to architect");
    await wait(1200);
  }

  // Without a model, three readers show a saved sample result through the same page
  // operations the agents use (so the fact lock still checks it). No model is called,
  // and the page says so.
  static async preview(name) {
    try {
      Liquid.previews = Liquid.previews || await (await fetch(new URL("./js/previews.json", import.meta.url))).json();
      const p = Liquid.previews[name];
      if (Liquid.busy) return;
      Liquid.busy = true;
      Liquid.previewing = true;
      const go = $(".dock-go");
      go.disabled = true;
      $(".demo-side")?.classList.add("is-running");
      Liquid.say("");
      $("#doc-scroll")?.scrollTo({ top: 0, behavior: "smooth" });
      Liquid.setDock("Sample run: watch the page change one detail at a time…");
      Liquid.bringConsoleIntoView();
      let r;
      try {
        App.page.reset();
        const live = App.page.live;
        // The writer's words first, then the architect rebuilds the page around them.
        if (live) {
          if (p.sections) r = await live.playRewrite({ headline: p.headline, sections: p.sections });
          if (p.partner) await Liquid.previewPartner(p.partner);
          if (p.compose) r = await live.playCompose(p.compose);
          else await live.playLens(p.lens);
        } else {
          if (p.sections) r = App.page.rewriteSections({ headline: p.headline, sections: p.sections });
          if (p.partner) App.page.notePartner(p.partner.label, p.partner.answer);
          if (p.compose) r = App.page.compose(p.compose);
          else App.page.applyLens(p.lens);
        }
      } finally {
        Liquid.busy = false;
        Liquid.previewing = false;
        go.disabled = false;
        $(".demo-side")?.classList.remove("is-running");
      }
      Liquid.log("preview", "sample result, no model was called");
      Liquid.say(p.say);
      const s = $("#dock-status");
      s.textContent = `Preview: a sample result${r.ok ? ", checked by the fact lock" : ""}. To run the agents live on your own words, connect a model in the `;
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = "engine room";
      b.addEventListener("click", () => { sessionStorage.setItem("liquid-return", "demo"); Liquid.openEngine({ settings: true }); });
      s.append(b, document.createTextNode("."));
    } catch (error) {
      console.error(error);
      Liquid.needModelMessage();
    }
  }

  // Wide screens: scroll so the sticky side column (and its live console) is fully in view.
  static bringConsoleIntoView() {
    const grid = $(".demo-grid");
    if (!grid || window.innerWidth <= 1000) return;
    const top = grid.getBoundingClientRect().top;
    if (top > 100) {
      if (window.LiquidScroll) window.LiquidScroll.scrollTo(grid, { offset: -96, duration: 1.1 });
      else window.scrollBy({ top: top - 96, behavior: "smooth" });
    }
  }

  // ---- before / after ------------------------------------------------------------------

  static wireCompare() {
    const ba = $("#ba");
    const note = $("#ba-note");
    if (!ba) return;
    const set = (before) => {
      window.LiquidDoc?.showBefore(before);
      ba.classList.toggle("is-before", before);
      for (const b of ba.querySelectorAll("button")) b.setAttribute("aria-pressed", String((b.dataset.ba === "before") === before));
      Liquid.compareNote(before);
    };
    Liquid.setCompare = set;
    for (const b of ba.querySelectorAll("button")) b.addEventListener("click", () => set(b.dataset.ba === "before"));
    // "B" flips between them while the demo is on screen and focus is not in a field.
    document.addEventListener("keydown", (e) => {
      if (ba.hidden || e.key.toLowerCase() !== "b" || e.metaKey || e.ctrlKey || e.altKey) return;
      if (/input|textarea|select/i.test(document.activeElement?.tagName || "")) return;
      if (!document.body.classList.contains("demo-in-view")) return;
      set(!ba.classList.contains("is-before"));
    });
    App.page.on((kind) => {
      if (kind === "refused") return;
      const changed = App.page.isChanged();
      const wasHidden = ba.hidden;
      ba.hidden = !changed;
      note.hidden = !changed;
      ba.classList.remove("is-before");
      for (const b of ba.querySelectorAll("button")) b.setAttribute("aria-pressed", String(b.dataset.ba === "after"));
      if (changed && wasHidden) {
        ba.classList.remove("is-new");
        void ba.offsetWidth;
        ba.classList.add("is-new");
      }
      Liquid.compareNote(false);
    });
  }

  static compareNote(before) {
    const note = $("#ba-note");
    if (!note || note.hidden) return;
    note.classList.toggle("is-before", before);
    note.textContent = "";
    const b = document.createElement("b");
    if (before) {
      b.textContent = "Before · ";
      note.append(b, document.createTextNode("the page as the city published it. Press After (or B) to see it shaped for this reader."));
    } else {
      b.textContent = "After · ";
      note.append(b, document.createTextNode(`${App.page.changeSummary() || "reshaped"}. Every number is the published one. Press Before (or B) to compare.`));
    }
  }

  static friendlyError(error) {
    const msg = String(error?.message || error);
    const code = Number((msg.match(/LLM HTTP (\d{3})/) || [])[1]);
    if (code === 503 || code === 529 || /high demand|overloaded|UNAVAILABLE/i.test(msg)) return "The model provider is overloaded right now. Liquid retried and tried a lighter model from the same provider, and both were busy. Try again in a minute, or pick another model or provider in the engine room. Nothing on the page was changed.";
    if (code === 429) return /per day|TPD|RPD|daily/i.test(msg)
      ? "This key hit the provider's daily limit. Pages already reshaped stay; try another model or provider in the engine room."
      : "The provider kept rate-limiting this key (free tiers allow only a few thousand tokens a minute). What the agents already changed stays on the page. Wait a minute and press Reshape again, or use a paid key.";
    if (code === 401 || code === 403) return "The model provider rejected the key. Check it in the engine room.";
    if (code === 404) return "The provider doesn't know this model name. Pick another model in the engine room.";
    return `The agents stopped: ${msg.slice(0, 200)}`;
  }

  static say(text) {
    const box = $("#liquid-says");
    const clean = String(text).replace(/[*_#`>]/g, "").trim();
    box.hidden = !clean;
    box.textContent = clean;
    if (clean && window.gsap) window.gsap.fromTo(box, { y: 20, opacity: 0, filter: "blur(8px)" }, { y: 0, opacity: 1, filter: "blur(0px)", duration: 0.8, ease: "expo.out" });
  }

  static log(who, what, cls = "") {
    Liquid.console?.note(who, what, cls);
  }

  static setPulse(state) {
    const s = $("#pulse-state");
    s.textContent = state === "live" ? "agents running" : state;
    s.classList.toggle("is-live", state === "live");
    s.classList.toggle("is-error", state === "error");
  }

  static fillNetworkUrl(siteBase) {
    const url = new URL("liquid", siteBase).href;
    for (const n of document.querySelectorAll("[data-network-url]")) n.textContent = url;
    for (const n of document.querySelectorAll("[data-network-origin]")) n.textContent = new URL(siteBase).origin;
  }
}

if (typeof window !== "undefined") {
  await Liquid.start();
}
