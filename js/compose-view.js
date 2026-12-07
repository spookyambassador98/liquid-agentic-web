// Renders the architect's composition (composition.js) inside the document, and plays the
// rebuild: the architect first draws a blueprint over the old page (one wireframe per
// block, as its tool call streams in), then the old page lifts away and the real blocks
// assemble into the blueprint, one by one. Every block works: the checker asks, the
// lookup answers, the steps tick off, the countdown runs, the call button dials.
import { PAGE } from "./content.js";
import { bodyNodes, factText, linkButton } from "./doc-view.js";

const TYPE_LABEL = {
  answer: "answer", checker: "eligibility check", lookup: "lookup", steps: "steps", cards: "cards", quote: "quote", image: "picture", links: "links", countdown: "deadline",
  contact: "call card", callout: "callout", partner_note: "partner check", sections: "page sections",
};
const UI = {
  en: { types: {}, yes: "Yes", no: "No", next: "Next", back: "Back", again: "Start again", days: "days", hours: "hours", min: "min", cal: "Add to calendar", call: "Call", rest: "Everything else on the page", done: "done", of: "of", verified: "answered by its agent, live", passed: "Passed the fact lock", step: "Step" },
  uk: { types: { answer: "відповідь", checker: "перевірка права", lookup: "довідка", steps: "кроки", countdown: "дедлайн", contact: "дзвінок", callout: "важливо", partner_note: "перевірка партнера", sections: "розділи сторінки" }, yes: "Так", no: "Ні", next: "Далі", back: "Назад", again: "Почати знову", days: "днів", hours: "год", min: "хв", cal: "Додати в календар", call: "Подзвонити", rest: "Усе інше на сторінці", done: "готово", of: "з", verified: "відповів його агент, наживо", passed: "Пройшло фактлок", step: "Крок" },
  es: { types: { answer: "respuesta", checker: "¿me corresponde?", lookup: "consulta", steps: "pasos", countdown: "fecha límite", contact: "llamar", callout: "importante", partner_note: "verificado por un socio", sections: "secciones" }, yes: "Sí", no: "No", next: "Siguiente", back: "Atrás", again: "Empezar de nuevo", days: "días", hours: "horas", min: "min", cal: "Añadir al calendario", call: "Llamar", rest: "Todo lo demás de la página", done: "hecho", of: "de", verified: "respondió su agente, en vivo", passed: "Pasó el bloqueo de datos", step: "Paso" },
  ar: { types: { answer: "الجواب", checker: "هل يحق لي؟", lookup: "استعلام", steps: "الخطوات", countdown: "الموعد النهائي", contact: "اتصال", callout: "مهم", partner_note: "تحقّق من شريك", sections: "أقسام الصفحة" }, yes: "نعم", no: "لا", next: "التالي", back: "رجوع", again: "ابدأ من جديد", days: "أيام", hours: "ساعات", min: "دقيقة", cal: "أضف إلى التقويم", call: "اتصل", rest: "باقي الصفحة", done: "تم", of: "من", verified: "أجاب وكيله مباشرة", passed: "اجتاز قفل الحقائق", step: "خطوة" },
};

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

function button(cls, text, onClick) {
  const b = el("button", cls, text);
  b.type = "button";
  b.addEventListener("click", onClick);
  return b;
}

export class ComposeView {
  constructor(docView, app) {
    this.doc = docView;
    this.app = app;
    this.root = docView.root;
    this.box = el("div", "cmp");
    this.root.insertBefore(this.box, docView.pen);
    this.plan = el("div", "cmp-plan");
    this.plan.setAttribute("aria-hidden", "true");
    this.root.append(this.plan);
    this.timers = [];
  }

  t(key) {
    const lang = (this.app.lens.lang || "en").split("-")[0];
    return (UI[lang] || UI.en)[key];
  }

  get reduce() {
    return this.app.lens.motion === "reduced" || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  }

  // ---- blueprint: the architect's plan, drawn while the tool call streams ---------------

  blueprint(blocks, layout = "story") {
    if (this.doc.before) return;
    this.root.classList.add("is-planning");
    this.plan.dataset.layout = layout;
    const head = this.root.querySelector(".doc-head");
    if (head) this.plan.style.top = `${head.offsetTop + head.offsetHeight + 12}px`;
    const have = this.plan.children.length;
    blocks.forEach((b, i) => {
      if (!b || !b.type) return;
      let card = this.plan.children[i];
      if (!card) {
        card = el("div", "cmp-wire");
        card.append(el("b"), el("span"));
        this.plan.append(card);
        if (window.gsap && !this.reduce) {
          window.gsap.fromTo(card, { opacity: 0, scale: 0.92, y: 16 }, { opacity: 1, scale: 1, y: 0, duration: 0.5, ease: "expo.out" });
        }
      }
      card.dataset.size = b.size || "m";
      card.dataset.type = b.type;
      card.firstChild.textContent = TYPE_LABEL[b.type] || b.type;
      card.lastChild.textContent = b.title || b.big || b.partner || "";
    });
    if (blocks.length > have) {
      const last = blocks[blocks.length - 1];
      this.doc.penSay("architect", `drawing · ${TYPE_LABEL[last?.type] || "block"} ${blocks.length}`);
    }
  }

  clearPlan() {
    this.root.classList.remove("is-planning");
    this.plan.textContent = "";
  }

  // ---- the real page ----------------------------------------------------------------

  clear() {
    for (const t of this.timers) clearInterval(t);
    this.timers = [];
    this.box.textContent = "";
    this.root.classList.remove("is-composed");
    delete this.root.dataset.layout;
    delete this.root.dataset.shape;
    this.clearPlan();
  }

  // Build the page. With animate, the old sections lift away and the blocks assemble.
  async render(c, { animate = true, onBlock } = {}) {
    for (const t of this.timers) clearInterval(t);
    this.timers = [];
    const gsap = window.gsap;
    const play = animate && gsap && !this.reduce;
    if (play && !this.root.classList.contains("is-composed")) {
      const old = this.root.querySelectorAll(".doc-sec");
      await new Promise((done) => {
        gsap.to(old, {
          opacity: 0, y: -40, rotateX: 28, z: -120, filter: "blur(6px)", transformOrigin: "50% 0%",
          duration: 0.55, ease: "power3.in", stagger: 0.05, onComplete: done,
        });
      });
      gsap.set(old, { clearProps: "all" });
    }
    this.box.textContent = "";
    if (c.design?.marquee) {
      const bar = el("div", "cmp-marquee");
      bar.setAttribute("aria-label", c.design.marquee);
      const run = el("div", "cmp-marquee-run");
      for (let i = 0; i < 4; i++) run.append(el("span", "", `${c.design.marquee}  ${c.design.ornament || "✦"}  `));
      run.setAttribute("aria-hidden", "true");
      bar.setAttribute("role", "note");
      bar.append(run);
      this.box.append(bar);
    }
    this.root.classList.add("is-composed");
    this.root.dataset.layout = c.layout;
    this.root.dataset.shape = c.style?.shape || "round";
    this.wizardAt = 0;
    const cards = c.blocks.map((b, i) => this.block(b, i));
    if (c.layout === "wizard") this.box.append(this.wizardNav(cards));
    const grid = el("div", "cmp-grid");
    grid.append(...cards);
    this.box.append(grid);
    if (c.layout === "wizard") this.showStep(0, false);
    this.clearPlan();
    if (!play) return;
    const shown = c.layout === "wizard" ? [cards[0], ...cards.filter((x) => x.classList.contains("is-rest"))] : cards;
    gsap.set(shown, { opacity: 0 });
    for (const [i, card] of shown.entries()) {
      onBlock?.(c.blocks[cards.indexOf(card)], card, i);
      this.doc.penTo?.(card, "architect", `building · ${TYPE_LABEL[card.dataset.type]}`);
      gsap.fromTo(card,
        { opacity: 0, y: 70, rotateX: -32, scale: 0.9, filter: "blur(14px)", transformOrigin: "50% 100%" },
        { opacity: 1, y: 0, rotateX: 0, scale: 1, filter: "blur(0px)", duration: 0.9, ease: "expo.out", clearProps: "transform,filter" });
      const big = card.querySelector(".cmp-big");
      if (big) this.countUp(big);
      gsap.fromTo(card.querySelectorAll(".fact"), { "--glow": 1 }, { "--glow": 0, duration: 2, delay: 0.4 });
      await new Promise((r) => setTimeout(r, card.dataset.type === "sections" ? 260 : 380));
    }
  }

  // A number that rolls up to its value, e.g. "$640".
  countUp(node) {
    const m = node.textContent.match(/^(\D*)([\d,]+)(.*)$/);
    if (!m || !window.gsap) return;
    const target = Number(m[2].replace(/,/g, ""));
    const o = { v: 0 };
    window.gsap.to(o, {
      v: target, duration: 1.2, ease: "expo.out",
      // Keep the page's own way of writing it: "1994" stays a year, "2,430" keeps its comma.
      onUpdate: () => { const v = Math.round(o.v); node.textContent = `${m[1]}${m[2].includes(",") ? v.toLocaleString("en-US") : v}${m[3]}`; },
    });
  }

  block(b, index) {
    const card = el("section", `cmp-card cmp-${b.type}`);
    card.dataset.type = b.type;
    card.dataset.size = b.size || "m";
    if (b.tone) card.dataset.tone = b.tone;
    if (b.auto) card.classList.add("is-rest");
    if (b.ids) card.dataset.ids = b.ids.join(",");
    const orn = this.app.design?.ornament;
    const label = b.auto ? this.t("rest") : this.t("types")[b.type] || TYPE_LABEL[b.type];
    const kicker = el("p", "cmp-kicker", orn ? `${orn} ${label}` : label);
    card.append(kicker);
    if (b.title && b.type !== "answer") card.append(el("h4", "cmp-title", b.title));
    const make = this[`make_${b.type}`];
    if (make) make.call(this, card, b, index);
    return card;
  }

  text(parent, cls, text) {
    if (!text) return;
    const p = el("p", cls);
    factText(p, text);
    parent.append(p);
  }

  make_answer(card, b) {
    if (b.title) card.append(el("h4", "cmp-title", b.title));
    if (b.big) card.append(el("p", "cmp-big", b.big));
    this.text(card, "cmp-text", b.text);
  }

  make_cards(card, b) {
    const grid = el("div", "cmp-cardgrid");
    for (const it of b.items) {
      const c = el("div", "cmp-mini");
      c.append(el("b", "", it.title));
      this.text(c, "cmp-text", it.text);
      grid.append(c);
    }
    card.append(grid);
  }

  make_quote(card, b) {
    const q = el("blockquote", "cmp-quote-text");
    factText(q, b.text);
    card.append(q);
    if (b.by) card.append(el("p", "cmp-muted cmp-by", `— ${b.by}`));
  }

  make_image(card, b) {
    const fig = el("figure", "cmp-figure");
    const img = document.createElement("img");
    img.src = b.src;
    img.alt = b.alt || b.title || "";
    img.loading = "lazy";
    img.referrerPolicy = "no-referrer";
    img.addEventListener("error", () => { fig.textContent = ""; fig.append(el("p", "cmp-muted", b.alt || "The picture could not load.")); });
    fig.append(img);
    if (b.text) { const cap = el("figcaption", "cmp-muted"); factText(cap, b.text); fig.append(cap); }
    card.append(fig);
  }

  make_links(card, b) {
    const list = el("div", "cmp-linklist");
    for (const l of b.links) list.append(linkButton(l, "cmp-linkbtn"));
    card.append(list);
  }

  make_callout(card, b) {
    this.text(card, "cmp-text", b.text);
  }

  make_partner_note(card, b) {
    const badge = el("p", "cmp-partner");
    badge.append(el("i"), el("b", "", b.partner), el("span", "", ` · ${this.t("verified")}`));
    card.insertBefore(badge, card.children[1] || null);
    this.text(card, "cmp-text", b.text);
  }

  make_checker(card, b) {
    const body = el("div", "cmp-check");
    const dots = el("div", "cmp-dots");
    b.questions.forEach(() => dots.append(el("i")));
    card.append(dots, body);
    const ask = (i) => {
      body.textContent = "";
      [...dots.children].forEach((d, k) => d.classList.toggle("is-on", k < i));
      if (i >= b.questions.length) return result(true);
      body.append(el("p", "cmp-q", b.questions[i]));
      const row = el("div", "cmp-yn");
      row.append(button("cmp-btn is-yes", this.t("yes"), () => ask(i + 1)), button("cmp-btn", this.t("no"), () => result(false)));
      body.append(row);
      this.pop(body);
    };
    const result = (yes) => {
      body.textContent = "";
      card.classList.toggle("is-yes", yes);
      card.classList.toggle("is-no", !yes);
      if (yes && b.yes_title) body.append(el("p", "cmp-result", b.yes_title));
      this.text(body, "cmp-text", yes ? b.yes_text : b.no_text);
      if (yes && b.bonus_question) {
        const bonus = el("div", "cmp-bonus");
        bonus.append(el("p", "cmp-q", b.bonus_question));
        const row = el("div", "cmp-yn");
        row.append(button("cmp-btn is-yes", this.t("yes"), () => { bonus.textContent = ""; this.text(bonus, "cmp-text cmp-win", b.bonus_text); this.pop(bonus); }),
          button("cmp-btn", this.t("no"), () => bonus.remove()));
        bonus.append(row);
        body.append(bonus);
      }
      body.append(button("cmp-link", this.t("again"), () => { card.classList.remove("is-yes", "is-no"); ask(0); }));
      this.pop(body);
    };
    ask(0);
  }

  make_lookup(card, b) {
    if (b.label) card.append(el("p", "cmp-label", b.label));
    const seg = el("div", "cmp-seg");
    const out = el("p", "cmp-big");
    const pick = (i) => {
      [...seg.children].forEach((x, k) => x.classList.toggle("is-on", k === i));
      out.textContent = b.options[i].value;
      this.pop(out);
    };
    b.options.forEach((o, i) => seg.append(button("cmp-segbtn", o.label, () => pick(i))));
    card.append(seg, out);
    pick(0);
  }

  make_steps(card, b) {
    const bar = el("div", "cmp-progress");
    const fill = el("i");
    const count = el("span");
    bar.append(fill, count);
    const list = el("ol", "cmp-steps");
    const update = () => {
      const done = list.querySelectorAll(".is-done").length;
      fill.style.width = `${(done / b.items.length) * 100}%`;
      count.textContent = `${done} ${this.t("of")} ${b.items.length} ${this.t("done")}`;
    };
    b.items.forEach((it, i) => {
      const li = el("li");
      const tick = button("cmp-tick", String(i + 1), () => { li.classList.toggle("is-done"); update(); });
      tick.setAttribute("aria-label", `${this.t("step")} ${i + 1}: ${it.title}`);
      const txt = el("div");
      txt.append(el("b", "", it.title));
      this.text(txt, "cmp-text", it.text);
      li.append(tick, txt);
      list.append(li);
    });
    card.append(bar, list);
    update();
  }

  make_countdown(card, b) {
    const [y, mo, d] = b.date.split("-").map(Number);
    const [hh, mm] = (b.time || "23:59").split(":").map(Number);
    const end = new Date(y, mo - 1, d, hh, mm);
    const clock = el("div", "cmp-clock");
    const cells = ["days", "hours", "min"].map((k) => {
      const c = el("div");
      const n = el("b", "", "0");
      c.append(n, el("span", "", this.t(k)));
      clock.append(c);
      return n;
    });
    const tick = () => {
      const left = Math.max(0, end - Date.now());
      cells[0].textContent = String(Math.floor(left / 864e5));
      cells[1].textContent = String(Math.floor(left / 36e5) % 24);
      cells[2].textContent = String(Math.floor(left / 6e4) % 60);
    };
    tick();
    this.timers.push(setInterval(tick, 30000));
    card.append(clock);
    this.text(card, "cmp-text", b.text);
    const cal = button("cmp-btn is-ghost", this.t("cal"), () => {
      const pad = (n) => String(n).padStart(2, "0");
      const stamp = `${y}${pad(mo)}${pad(d)}T${pad(hh)}${pad(mm)}00`;
      const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Liquid//EN", "BEGIN:VEVENT", `UID:liquid-${stamp}@marrowpoint`,
        `DTSTART:${stamp}`, `DTEND:${stamp}`, `SUMMARY:${(b.title || PAGE.title).replace(/[\r\n,;]/g, " ")}`, "END:VEVENT", "END:VCALENDAR"].join("\r\n");
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([ics], { type: "text/calendar" }));
      a.download = "deadline.ics";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    });
    card.append(cal);
  }

  make_contact(card, b) {
    const tel = el("a", "cmp-call");
    tel.href = `tel:${b.phone.replace(/[^\d+]/g, "")}`;
    tel.append(el("i"), el("span", "", this.t("call")), el("b", "", b.phone));
    card.append(tel);
    this.text(card, "cmp-text", b.hours);
    this.text(card, "cmp-text cmp-muted", b.place);
    this.text(card, "cmp-text", b.text);
  }

  make_sections(card, b) {
    for (const id of b.ids) {
      const v = this.app.sectionView(id);
      if (b.look === "accordion") {
        const det = el("details", "cmp-acc");
        det.append(el("summary", "", v.title));
        const body = el("div", "cmp-secbody");
        body.append(bodyNodes(v.text));
        det.append(body);
        card.append(det);
      } else {
        const sec = el("div", `cmp-sec is-${b.look}`);
        sec.append(el("h5", "", v.title));
        const body = el("div", "cmp-secbody");
        body.append(bodyNodes(v.text));
        sec.append(body);
        card.append(sec);
      }
    }
  }

  // The writer finished after the architect: show its words in the section blocks.
  refreshSections(ids = []) {
    for (const card of this.box.querySelectorAll(".cmp-sections")) {
      const b = this.app.composition?.blocks.find((x) => x.type === "sections" && card.dataset.ids === x.ids.join(","));
      if (!b || !b.ids.some((id) => ids.includes(id))) continue;
      card.querySelectorAll(".cmp-acc, .cmp-sec").forEach((n) => n.remove());
      this.make_sections(card, b);
      this.pop(card);
    }
  }

  // ---- wizard layout: one block at a time ---------------------------------------------

  wizardNav(cards) {
    const steps = cards.filter((c) => !c.classList.contains("is-rest"));
    this.wizardCards = steps;
    const nav = el("div", "cmp-wiz");
    this.wizBar = el("div", "cmp-wizbar");
    steps.forEach(() => this.wizBar.append(el("i")));
    this.wizBack = button("cmp-btn is-ghost", this.t("back"), () => this.showStep(this.wizardAt - 1));
    this.wizNext = button("cmp-btn is-yes", this.t("next"), () => this.showStep(this.wizardAt + 1));
    nav.append(this.wizBack, this.wizBar, this.wizNext);
    return nav;
  }

  showStep(i, animate = true) {
    const cards = this.wizardCards || [];
    if (!cards.length) return;
    i = Math.max(0, Math.min(cards.length - 1, i));
    const dir = i >= this.wizardAt ? 1 : -1;
    this.wizardAt = i;
    cards.forEach((c, k) => { c.hidden = k !== i; });
    [...this.wizBar.children].forEach((d, k) => d.classList.toggle("is-on", k <= i));
    this.wizBack.disabled = i === 0;
    this.wizNext.disabled = i === cards.length - 1;
    if (animate && window.gsap && !this.reduce) {
      window.gsap.fromTo(cards[i], { opacity: 0, x: 60 * dir, rotateY: -12 * dir }, { opacity: 1, x: 0, rotateY: 0, duration: 0.6, ease: "expo.out", clearProps: "transform" });
    }
  }

  pop(node) {
    if (window.gsap && !this.reduce) window.gsap.fromTo(node, { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.45, ease: "expo.out" });
  }
}
