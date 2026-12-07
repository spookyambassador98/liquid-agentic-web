import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanDesign, contrast, designVars, fontUrls } from "../js/design.js";
import { parseReader, normalizeUrl } from "../js/browse.js";

test("any design is accepted, clamped and made readable", () => {
  const { design, notes } = cleanDesign({
    vibe: "90s GeoCities", colors: { bg: "#000080", text: "#000099", accent: "#00f", accent2: "#ff00ff" },
    background: { kind: "stars" }, heading_font: { family: "Comic Neue", fallback: "handwriting" },
    heading: { weight: 1200, scale: 9, case: "upper" }, radius: -5, border: { width: 30, style: "ridge" },
    effects: ["blink", "rainbow", "explode"], marquee: "Welcome to my homepage!!!", ornament: "★1★",
  });
  assert.ok(contrast(design.colors.text, design.colors.bg) >= 4.5);
  assert.ok(contrast(design.colors.accent, design.colors.bg) >= 3);
  assert.ok(notes.some((n) => /too faint/.test(n)));
  assert.equal(design.heading.weight, 900);
  assert.equal(design.heading.scale, 2.2);
  assert.equal(design.radius, 0);
  assert.equal(design.border.width, 8);
  assert.deepEqual(design.effects, ["blink", "rainbow"]);
  assert.equal(design.ornament, "★★");
  assert.equal(design.fonts.heading.family, "Comic Neue");
  assert.ok(fontUrls(design)[0].includes("family=Comic+Neue"));
  const vars = designVars(design);
  assert.match(vars["--d-font"], /^"Comic Neue", /);
});

test("design values cannot smuggle CSS", () => {
  const { design } = cleanDesign({ colors: { bg: "red;}body{display:none" }, heading_font: { family: "x\"; } * { color: red" }, vibe: "<script>" });
  assert.equal(design.colors.bg, "#f5f2eb");
  assert.equal(design.fonts.heading.family, "");
  assert.ok(!design.vibe.includes("<"));
  for (const v of Object.values(designVars(design))) assert.ok(!/[;{}]/.test(v.replace(/data:image\/svg\+xml[^"]*/g, "")), v);
});

test("a marquee with an invented number is removed by the fact lock", async () => {
  const { checkComposition } = await import("../js/composition.js");
  const r = checkComposition({ layout: "bento", design: { marquee: "Get $999 now" }, blocks: [{ type: "answer", big: "$420", title: "x" }, { type: "callout", text: "Call us." }] });
  assert.equal(r.composition.design.marquee, "");
  assert.ok(r.design_notes.some((n) => /marquee/.test(n)));
});

test("the reader's Markdown becomes a page with sections, links and pictures", () => {
  const page = parseReader({ data: {
    title: "Tea - Wikipedia", url: "https://en.wikipedia.org/wiki/Tea",
    content: "Tea is an aromatic beverage[1] made from [Camellia sinensis](https://en.wikipedia.org/wiki/Camellia_sinensis \"Camellia\").\n![A cup](https://upload.wikimedia.org/tea.jpg)\n\nHistory\n-------\n\nTea originated in **China** around 2737 BC.\n\n| Year | Event |\n|---|---|\n| 1610 | Dutch import |\n\n## Edit\n[Jump to content](#top) [edit](https://en.wikipedia.org/w/index.php?edit)",
  } }, "https://en.wikipedia.org/wiki/Tea");
  assert.equal(page.agency, "en.wikipedia.org");
  assert.equal(page.sections[0].id, "s1");
  assert.ok(page.sections.some((s) => s.title === "History" && /2737/.test(s.text) && /1610 · Dutch import/.test(s.text)));
  assert.ok(!page.sections[0].text.includes("[1]"));
  assert.deepEqual(page.links.map((l) => l.label), ["Camellia sinensis"]);
  assert.equal(page.images[0].url, "https://upload.wikimedia.org/tea.jpg");
  assert.equal(normalizeUrl("localhost:8080"), null);
  assert.equal(normalizeUrl("gov.uk/x"), "https://gov.uk/x");
});
