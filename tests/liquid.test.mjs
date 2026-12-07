// Run: node --test "tests/*.test.mjs"
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PAGE, lockedFacts, missingFacts } from "../js/content.js";
import { App } from "../js/app.js";
import { MORPHS } from "../js/morph-data.js";
import { registerActions } from "../site-actions.js";
import { ActionRegistry } from "../runtime/actions.js";

const fixture = JSON.parse(readFileSync(new URL("./fixtures/plain-en.json", import.meta.url)));
const section = (id) => PAGE.sections.find((s) => s.id === id);

test("fact lock: list markers are not facts, amounts are", () => {
  const facts = lockedFacts(section("documents").text);
  assert.deepEqual(facts, ["30"]);
  assert.ok(lockedFacts(section("eligibility").text).includes("2430"));
});

test("fact lock: separators, Arabic-Indic digits and 12-hour times match", () => {
  const original = "Pay $2,430 by 17:00, call 555-0142.";
  assert.deepEqual(missingFacts(original, "Pay 2 430 dollars by 5 pm, call 555-0142."), []);
  assert.deepEqual(missingFacts("Up to $1,200 in 14 days", "حتى ١٢٠٠ خلال ١٤ يومًا"), []);
  assert.deepEqual(missingFacts(original, "Pay $2,340 by 17:00, call 555-0142."), ["2430"]);
});

test("every scroll-story illustration keeps all locked facts", () => {
  for (const m of MORPHS) assert.deepEqual(missingFacts(section("amounts").text, `${m.title}\n${m.text}`), [], m.tag);
});

test("the plain-English fixture keeps all locked facts", () => {
  for (const s of fixture.sections) assert.deepEqual(missingFacts(section(s.id).text, `${s.title}\n${s.text}`), [], s.id);
});

test("rewriteSections applies passing sections and refuses the rest", () => {
  const page = new App();
  const good = fixture.sections.find((s) => s.id === "amounts");
  const bad = { id: "apply", title: "Apply", text: "Call us or visit City Hall." };
  const result = page.rewriteSections({ sections: [good, bad] });
  assert.equal(result.ok, false);
  assert.deepEqual(result.accepted, ["amounts"]);
  assert.equal(result.refused[0].id, "apply");
  assert.ok(result.refused[0].missing.includes("142"));
  assert.equal(page.sectionView("amounts").rewritten, true);
  assert.equal(page.sectionView("apply").rewritten, false);
});

test("applyLens validates every field and changes nothing on refusal", () => {
  const page = new App();
  assert.equal(page.applyLens({ type_scale: "huge" }).ok, false);
  assert.equal(page.applyLens({ order: ["apply", "apply"] }).ok, false);
  assert.equal(page.applyLens({ collapse: App.sectionIds() }).ok, false);
  assert.equal(page.lens.type_scale, "regular");
  const ok = page.applyLens(fixture.lens);
  assert.equal(ok.ok, true);
  assert.equal(ok.lens.order[0], "amounts");
  assert.equal(ok.lens.order.length, PAGE.sections.length);
});

test("applyLens sets reading direction from the language", () => {
  const page = new App();
  page.applyLens({ lang: "ar" });
  assert.equal(page.isRtl(), true);
  page.applyLens({ lang: "uk" });
  assert.equal(page.isRtl(), false);
});

test("reset restores the published page", () => {
  const page = new App();
  page.applyLens(fixture.lens);
  page.rewriteSections({ sections: fixture.sections });
  page.reset();
  assert.equal(page.lens.type_scale, "regular");
  assert.equal(Object.keys(page.rewrites).length, 0);
});

test("site actions register with the runtime's registry and schema rules", () => {
  const registry = new ActionRegistry();
  const scope = { base: "https://liquid.example", network: "liquid" };
  registerActions({ register: (def) => registry.register(scope, def) });
  const names = registry.catalog(scope).map((a) => a.name).sort();
  assert.deepEqual(names, ["apply_lens", "compose_page", "read_page", "reset_page", "rewrite_sections"]);
  const manifest = JSON.parse(readFileSync(new URL("../agent-manifest.json", import.meta.url)));
  assert.deepEqual([...manifest.actions.agentTools].sort(), names);
  for (const a of registry.catalog(scope)) assert.notEqual(a.effect, "irreversible");
});

test("published network matches the manifest", () => {
  const net = JSON.parse(readFileSync(new URL("../liquid.network.json", import.meta.url)));
  const manifest = JSON.parse(readFileSync(new URL("../agent-manifest.json", import.meta.url)));
  assert.equal(manifest.networks[0].front_man, net.tools[0].name);
  assert.deepEqual(net.tools.map((t) => t.name), ["liquid", "architect", "plain_writer"]);
  assert.deepEqual(net.metadata.sample_queries, manifest.networks[0].sample_queries);
});

test("every no-key preview keeps all locked facts and a valid lens", () => {
  const previews = JSON.parse(readFileSync(new URL("../js/previews.json", import.meta.url)));
  for (const [name, p] of Object.entries(previews)) {
    const page = new App();
    if (p.lens) assert.equal(page.applyLens(p.lens).ok, true, name);
    assert.ok(p.sections || p.compose, name);
    if (!p.sections) continue; // a design-only sample: compose.test.mjs checks its blocks
    const r = page.rewriteSections({ headline: p.headline, sections: p.sections });
    assert.deepEqual(r.refused, [], name);
    assert.equal(r.accepted.length, PAGE.sections.length, name);
  }
});
