// Run: node --test "tests/*.test.mjs"
// The architect's composition: a whole new page of blocks, under the same fact lock.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkComposition, inventedNumbers, pageFacts, pageDates } from "../js/composition.js";
import { numberTokens } from "../js/content.js";
import { App } from "../js/app.js";
import { PAGE } from "../js/content.js";

const previews = JSON.parse(readFileSync(new URL("../js/previews.json", import.meta.url)));

test("every sample composition passes the fact lock and keeps every section", () => {
  for (const [name, p] of Object.entries(previews)) {
    const partnerFacts = new Map(p.partner ? [[p.partner.label, new Set(numberTokens(p.partner.answer))]] : []);
    const r = checkComposition(p.compose, { partnerFacts });
    assert.equal(r.ok, true, `${name}: ${JSON.stringify(r.refused)}`);
    const shown = new Set(r.composition.blocks.flatMap((b) => (b.type === "sections" ? b.ids : [])));
    assert.deepEqual([...shown].sort(), PAGE.sections.map((s) => s.id).sort(), name);
  }
});

test("a block with an invented number is refused, the rest still apply", () => {
  const page = new App();
  const r = page.compose({ layout: "bento", blocks: [
    { type: "answer", title: "You get", big: "$650" },
    { type: "contact", title: "Call", phone: "555-0142", hours: "8:30 to 5 pm" },
  ] });
  assert.equal(r.ok, false);
  assert.equal(r.built, 1);
  assert.deepEqual(r.refused[0].invented, ["650"]);
  assert.equal(page.composition.layout, "bento");
});

test("12-hour times and separators count as the page's numbers", () => {
  const facts = pageFacts();
  assert.deepEqual(inventedNumbers("Call 555-0142, 8:30 am to 5 pm. Up to $2,430.", facts), []);
  assert.deepEqual(inventedNumbers("Up to $9,999", facts), ["9999"]);
});

test("a countdown must use a date the page states", () => {
  assert.ok(pageDates().has("2027-03-31"));
  const bad = checkComposition({ layout: "story", blocks: [{ type: "countdown", title: "x", date: "2027-04-30" }, { type: "callout", text: "Hi" }] });
  assert.equal(bad.refused[0].type, "countdown");
});

test("a partner note may quote only what the partner answered", () => {
  const page = new App();
  const note = { type: "partner_note", partner: "Marrow Point Power", text: "No shut-offs while your application is pending, for up to 45 days." };
  const without = page.compose({ layout: "story", blocks: [note, { type: "callout", text: "ok" }] });
  assert.equal(without.refused[0].type, "partner_note");
  page.notePartner("Marrow Point Power", "We pause shut-offs for up to 45 days while a heat-relief application is pending.");
  const withIt = page.compose({ layout: "story", blocks: [note, { type: "callout", text: "ok" }] });
  assert.equal(withIt.ok, true);
});

test("reset puts the published page back", () => {
  const page = new App();
  page.compose(previews.rush.compose);
  assert.ok(page.isChanged());
  page.reset();
  assert.equal(page.composition, null);
  assert.equal(page.isChanged(), false);
});

test("a custom accent is applied only when it stands out on the palette", async () => {
  const { App } = await import("../js/app.js");
  const page = new App();
  const base = { layout: "bento", blocks: [{ type: "answer", title: "You get", big: "$420", text: "Most homes." }, { type: "contact", title: "Call", phone: "555-0142" }] };
  const good = page.compose({ ...base, style: { palette: "neon", accent: "#00f0ff" } });
  assert.equal(good.applied.palette, "neon");
  assert.equal(good.applied.accent, "#00f0ff");
  const faint = page.compose({ ...base, style: { palette: "paper", accent: "#fff8f0" } });
  assert.equal(faint.applied.palette, "paper");
  assert.equal(faint.applied.accent, undefined);
  assert.match(faint.design_notes.join(" "), /too faint/);
  assert.equal(page.applyLens({ accent: "pink" }).ok, false);
});
