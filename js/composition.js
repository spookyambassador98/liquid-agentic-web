// A composition is a whole new page the architect agent builds for one reader, out of a
// small kit of blocks: a big answer, an eligibility checker, a lookup, steps, a deadline
// countdown, a call card, a callout, a note from a partner site, and the page's own
// sections. This module is the page's rule book for it (no DOM here, so it is testable):
//
// - Facts: every number in every block must be one the published page states (or, in a
//   partner note, one the partner's agent actually answered). An invented number refuses
//   that block, and the agent is told which number to fix.
// - Nothing lost: a section no block shows is added at the end, under "Everything else",
//   so the whole published page stays one tap away.
import { PAGE, lockedFacts, numberTokens } from "./content.js";
import { LENS_OPTIONS } from "./app.js";
import { cleanDesign } from "./design.js";

export const LAYOUTS = ["story", "bento", "wizard", "split", "masonry"];
export const SHAPES = ["round", "square"];
export const TONES = ["urgent", "info", "calm"];
export const LOOKS = ["cards", "accordion", "plain"];
export const SIZES = ["s", "m", "l"];
export const BLOCK_TYPES = ["answer", "checker", "lookup", "steps", "cards", "quote", "image", "links", "countdown", "contact", "callout", "partner_note", "sections"];
export const MAX_BLOCKS = 8;

// The page can change (Liquid's browser opens other sites), so read it each time.
const sectionIds = () => PAGE.sections.map((s) => s.id);
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

// Every number the published page states.
export function pageFacts() {
  const facts = new Set();
  for (const s of PAGE.sections) for (const f of lockedFacts(s.text)) facts.add(f);
  return facts;
}

// Dates the page states, as YYYY-MM-DD: "31 March 2027" -> "2027-03-31".
export function pageDates() {
  const out = new Set();
  const re = /(\d{1,2}) (January|February|March|April|May|June|July|August|September|October|November|December) (\d{4})/gi;
  for (const s of PAGE.sections) {
    for (const m of s.text.matchAll(re)) {
      out.add(`${m[3]}-${String(MONTHS.indexOf(m[2].toLowerCase()) + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}`);
    }
  }
  return out;
}

// Numbers in `text` that are not in `facts`. Times may be written in 12-hour form
// ("5 pm" for 17:00) and "8:30" counts as its hour too.
export function inventedNumbers(text, facts) {
  const hours = new Map(); // "5" -> true when some fact is 17:xx or 5:xx
  for (const f of facts) {
    if (!f.includes(":")) continue;
    const h = Number(f.split(":")[0]);
    hours.set(String(h), true);
    hours.set(String(h % 12 || 12), true);
  }
  const bad = [];
  for (const t of numberTokens(text)) {
    if (facts.has(t)) continue;
    if (t.includes(":")) {
      const [h, m] = t.split(":");
      const h24 = [h, String(Number(h) + 12)];
      if (h24.some((x) => facts.has(`${x}:${m}`))) continue;
    } else if (hours.has(t)) continue;
    bad.push(t);
  }
  return [...new Set(bad)];
}

const str = (v, max = 400) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const strings = (v, max, n) => (Array.isArray(v) ? v.map((x) => str(x, max)).filter(Boolean).slice(0, n) : []);

// One block, cleaned: {ok, block} or {ok: false, reason}.
function cleanBlock(raw, dates) {
  if (!raw || typeof raw !== "object") return { ok: false, reason: "A block must be an object." };
  const type = raw.type;
  if (!BLOCK_TYPES.includes(type)) return { ok: false, reason: `type must be one of ${BLOCK_TYPES.join(", ")}.` };
  const b = { type, title: str(raw.title, 120), size: SIZES.includes(raw.size) ? raw.size : "m" };
  switch (type) {
    case "answer":
      b.text = str(raw.text, 400);
      b.big = str(raw.big, 24);
      if (!b.title && !b.big) return { ok: false, reason: "answer needs a title or big." };
      break;
    case "checker":
      b.questions = strings(raw.questions, 160, 4);
      b.yes_title = str(raw.yes_title, 120);
      b.yes_text = str(raw.yes_text, 400);
      b.no_text = str(raw.no_text, 400);
      b.bonus_question = str(raw.bonus_question, 160);
      b.bonus_text = str(raw.bonus_text, 300);
      if (!b.questions.length || !b.yes_text || !b.no_text) return { ok: false, reason: "checker needs questions, yes_text and no_text." };
      break;
    case "lookup":
      b.label = str(raw.label, 120);
      b.options = (Array.isArray(raw.options) ? raw.options : []).slice(0, 8)
        .map((o) => ({ label: str(o?.label, 40), value: str(o?.value, 40) })).filter((o) => o.label && o.value);
      if (b.options.length < 2) return { ok: false, reason: "lookup needs at least 2 options, each {label, value}." };
      break;
    case "cards":
      b.items = (Array.isArray(raw.items) ? raw.items : []).slice(0, 9)
        .map((o) => ({ title: str(o?.title, 100), text: str(o?.text, 300) })).filter((o) => o.title);
      if (b.items.length < 2) return { ok: false, reason: "cards needs at least 2 items, each {title, text}." };
      break;
    case "quote":
      b.text = str(raw.text, 400);
      b.by = str(raw.by, 80);
      if (!b.text) return { ok: false, reason: "quote needs text: words the page itself says." };
      break;
    case "image": {
      const imgs = PAGE.images || [];
      const i = Number(raw.image);
      if (!Number.isInteger(i) || !imgs[i]) return { ok: false, reason: imgs.length ? `image must be an index from read_page images, 0 to ${imgs.length - 1}.` : "This page has no images. Leave the image block out." };
      b.src = imgs[i].url;
      b.alt = str(imgs[i].alt, 160);
      b.text = str(raw.text, 200);
      break;
    }
    case "links": {
      const all = PAGE.links || [];
      const ids = (Array.isArray(raw.link_ids) ? raw.link_ids : []).map(Number).filter((i) => Number.isInteger(i) && all[i]);
      b.links = [...new Set(ids)].slice(0, 12).map((i) => ({ label: all[i].label, url: all[i].url }));
      if (!b.links.length) return { ok: false, reason: all.length ? `links needs link_ids from read_page links, 0 to ${all.length - 1}.` : "This page has no links. Leave the links block out." };
      break;
    }
    case "steps":
      b.items = (Array.isArray(raw.items) ? raw.items : []).slice(0, 7)
        .map((o) => ({ title: str(o?.title, 100), text: str(o?.text, 300) })).filter((o) => o.title);
      if (b.items.length < 2) return { ok: false, reason: "steps needs at least 2 items, each {title, text}." };
      break;
    case "countdown":
      b.date = str(raw.date, 10);
      b.time = /^\d{1,2}:\d{2}$/.test(str(raw.time, 5)) ? str(raw.time, 5) : "";
      b.text = str(raw.text, 300);
      if (!dates.has(b.date)) return { ok: false, reason: `countdown date must be one the page states, as YYYY-MM-DD: ${[...dates].join(", ")}.` };
      break;
    case "contact":
      b.phone = str(raw.phone, 30);
      b.hours = str(raw.hours, 120);
      b.place = str(raw.place, 160);
      b.text = str(raw.text, 200);
      if (!b.phone) return { ok: false, reason: "contact needs the page's phone number." };
      break;
    case "callout":
      b.tone = TONES.includes(raw.tone) ? raw.tone : "info";
      b.text = str(raw.text, 400);
      if (!b.text) return { ok: false, reason: "callout needs text." };
      break;
    case "partner_note":
      b.partner = str(raw.partner, 60);
      b.text = str(raw.text, 400);
      if (!b.partner || !b.text) return { ok: false, reason: "partner_note needs partner and text: what the partner site's agent answered." };
      break;
    case "sections":
      b.ids = (Array.isArray(raw.ids) ? raw.ids : []).filter((id) => sectionIds().includes(id));
      b.ids = [...new Set(b.ids)];
      b.look = LOOKS.includes(raw.look) ? raw.look : "cards";
      if (!b.ids.length) return { ok: false, reason: `sections needs ids from: ${sectionIds().join(", ")}.` };
      break;
    default:
      break;
  }
  return { ok: true, block: b };
}

// All the text in a block, for the fact check. The sections block shows the page's own
// (fact-locked) sections, so it adds nothing to check beyond its title.
function blockText(b) {
  const parts = [b.title, b.text, b.by, b.big, b.label, b.yes_title, b.yes_text, b.no_text, b.bonus_question, b.bonus_text, b.phone, b.hours, b.place];
  for (const q of b.questions || []) parts.push(q);
  for (const o of b.options || []) parts.push(o.label, o.value);
  for (const it of b.items || []) parts.push(it.title, it.text);
  return parts.filter(Boolean).join("\n");
}

// Check a whole composition. Refused blocks are left out and reported; the rest apply.
// `partnerFacts` maps a partner label to the numbers its agent answered in this run.
export function checkComposition(input, { partnerFacts = new Map() } = {}) {
  const facts = pageFacts();
  const dates = pageDates();
  const style = {};
  const s = input?.style && typeof input.style === "object" ? input.style : {};
  for (const [key, values] of Object.entries(LENS_OPTIONS)) if (values.includes(s[key])) style[key] = s[key];
  if (typeof s.lang === "string" && /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/.test(s.lang)) style.lang = s.lang;
  style.shape = SHAPES.includes(s.shape) ? s.shape : "round";
  if (typeof s.accent === "string" && /^#[0-9a-fA-F]{6}$/.test(s.accent)) style.accent = s.accent.toLowerCase();

  // The architect's own design (design.js): clamped, readable, never raw CSS. A marquee
  // is text, so it passes the fact lock like any block.
  const { design, notes } = cleanDesign(input?.design);
  if (design?.marquee) {
    const bad = inventedNumbers(design.marquee, facts);
    if (bad.length) { notes.push(`marquee removed by the fact lock: ${bad.join(", ")} is not on the page.`); design.marquee = ""; }
  }

  const layout = LAYOUTS.includes(input?.layout) ? input.layout : "story";
  const rawBlocks = Array.isArray(input?.blocks) ? input.blocks.slice(0, MAX_BLOCKS) : [];
  if (!rawBlocks.length) return { ok: false, field: "blocks", reason: `Give 2 to ${MAX_BLOCKS} blocks.` };

  const blocks = [];
  const refused = [];
  rawBlocks.forEach((raw, index) => {
    const c = cleanBlock(raw, dates);
    if (!c.ok) { refused.push({ index, type: raw?.type, reason: c.reason }); return; }
    const b = c.block;
    let allowed = facts;
    if (b.type === "partner_note") {
      const pf = partnerFacts.get(b.partner) || [...partnerFacts.values()][0];
      if (!pf) { refused.push({ index, type: b.type, reason: "No partner site answered in this run. Ask the partner first, or leave this block out." }); return; }
      allowed = new Set([...facts, ...pf]);
    }
    const invented = inventedNumbers(blockText(b), allowed);
    if (invented.length) {
      refused.push({ index, type: b.type, invented, reason: `Fact lock: ${invented.join(", ")} ${invented.length > 1 ? "are" : "is"} not on the published page. Use only the page's numbers, in digits, or say it without a number.` });
      return;
    }
    blocks.push(b);
  });

  // Nothing lost: every section the blocks leave out goes under "Everything else".
  const shown = new Set(blocks.flatMap((b) => (b.type === "sections" ? b.ids : [])));
  const rest = sectionIds().filter((id) => !shown.has(id));
  if (rest.length) blocks.push({ type: "sections", title: "", ids: rest, look: "accordion", size: "l", auto: true });

  const composition = {
    reader: str(input?.reader, 60),
    headline: str(input?.headline, 120),
    layout,
    style,
    design,
    blocks,
  };
  return {
    ok: refused.length === 0,
    composition,
    built: blocks.filter((b) => !b.auto).length,
    refused,
    design_notes: notes,
    reason: refused.length ? "Some blocks were refused and left out; the rest are on the page. Fix only those and send compose_page again with all blocks." : undefined,
  };
}
