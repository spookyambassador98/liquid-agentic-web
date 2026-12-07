# Liquid — one page, every reader

Liquid is an **open agentic website**: a public page that publishes its own agent network as JSON, runs it in the visitor's browser on the visitor's own model, and uses it to **reshape the page itself** for whoever is reading: their language, reading level, eyesight, time and device. It never changes a number.

It was built for the [Open Agentic Web Challenge](https://cognizant-agenticweb.devpost.com/) and follows the [Minimum Viable Specification for a Worldwide Agentic Web](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/worldwide_agentic_web_mvp_spec.md) (MVP Profile 0.3).

The demo page is a city's Winter Heat Relief program: a dense public-services page of the kind that people who most need it find hardest to read. Marrow Point and its program are fictional; the network is real.

## Why

Public pages are written once, for nobody in particular. About 54% of U.S. adults read below a sixth-grade level (APM Research Lab, 2020), 1.3 billion people live with a significant disability (WHO, 2023), and 304 million people live outside the country they were born in (UN DESA, 2024). Chatbots answer questions *about* a page; the page itself stays the same for everyone.

Liquid takes the hint at the end of spec section 7, *"agents auto redesigning a web page as it is being used"*, and makes it safe for pages where getting a number wrong hurts someone.


## Any wish, any site

**No themes.** The architect is the designer. From the visitor's own words ("a 90s GeoCities page", "black and gold like a luxury watch", "calm, for my grandma") it writes design tokens in its `compose_page` call: real hex colours, any Google Fonts family, heading weight/case/scale, radius, borders, shadow, glass, tilt, a background pattern built from its colours, motion effects, a marquee, columns and width. [`js/design.js`](js/design.js) clamps every value, refuses anything that is not a colour, number or known word (so nothing reaches CSS raw), and nudges text, muted text and accent until they are readable on their background (4.5:1 / 3:1), separately for the page and the cards. Reader needs still win: high contrast keeps the design's type but swaps in high-contrast colours, and reduced motion stops every effect. A marquee is text, so the fact lock checks it.

**Liquid's browser.** The address bar above the demo opens any public website inside the page. GitHub Pages is static and other sites forbid cross-origin reads, so the page is fetched from the visitor's own browser through [Jina Reader](https://jina.ai/reader/) (`r.jina.ai`, CORS open), and [`js/browse.js`](js/browse.js) turns its Markdown into the same shape as the civic page: sections, links, pictures. From then on the same agents read it, rebuild it and fact-lock it against that site's numbers; links on the rebuilt page open inside Liquid too, and "Rebuild every page I open with my last wish" carries the visitor's wish from site to site. Limits: only what a reader sees (no logins, scripts or forms that post back), the first ~7,000 characters of long pages, and sites that block readers do not open.

## How it works

| Piece | File |
| --- | --- |
| Agent manifest (network, front agent, router, peer policy, actions) | [`agent-manifest.json`](agent-manifest.json) |
| Network definition, resolved JSON (from the HOCON source) | [`liquid.network.json`](liquid.network.json) ← [`liquid.hocon`](liquid.hocon) |
| Browser runtime (agentify-website copy of nsDeploy; one file changed, see below) | [`runtime/`](runtime/) |
| Site actions: the only way agents change the page | [`site-actions.js`](site-actions.js) → [`js/app.js`](js/app.js) |
| Fact lock | [`js/content.js`](js/content.js) (`lockedFacts`, `missingFacts`) |
| Hero: a 4D glass tesseract turning through the fourth dimension; scroll turns it inside out, bursts it open into its net of eight glass cubes (the Dali cross) and flies the camera through it | [`js/tesseract.js`](js/tesseract.js) |
| 3D scroll scene: five prints fan out, merge, and split into the agents' layers | [`js/prism.js`](js/prism.js) |
| Live agent graph, driven by the runtime's trace bus | [`js/agent-graph.js`](js/agent-graph.js) |
| Live edits: half-written tool calls are typed into the page as they stream; each layout change and rewrite is played out one detail at a time, with the agent's pen moving to what it changes | [`js/live-edits.js`](js/live-edits.js) |
| Live console: every agent, model call, streamed argument, tool call and fact-lock verdict as it happens | [`js/live-console.js`](js/live-console.js) |
| Peer-link map, discovery files, action bridge | `links.json`, `.well-known/`, `agent-mcp.json`, `bridge/` |

**Three agents.** `liquid` (front agent) reads the page and the reader, then asks two specialists at once: `typesetter` sets the layout lens, `plain_writer` rewrites the words.

**Four site actions.** `read_page` (read), `apply_lens` (write), `rewrite_sections` (write), `reset_page` (write). All are undoable. The lens is a typed set of design tokens (scale, density, contrast, motion, font, palette, language direction, section order, folds, highlights, steps), so agents never touch raw styles or the DOM.

**The fact lock.** Every number in the published page (amounts, dates, hours, phone numbers, limits) is locked. `rewrite_sections` refuses any section whose rewrite drops or changes one, in the page's own code, not in a prompt. The writer gets the missing numbers back and must fix them. It understands thousands separators, Arabic-Indic digits and 12-hour times, so translation is free to change everything except the facts.

**Your model, your key.** Open the engine room to pick a provider (hosted Otari by default, OpenRouter, OpenAI and other OpenAI-compatible routers) or use Connect with Otari / OpenRouter. The key stays in the browser and is sent only to that provider. Without a model, three readers show a saved sample result that still passes through the fact lock, and the page says so.

**Callable by other sites.** Any agentic site can add `https://<host>/liquid` to an agent's `tools` and send a text plus a description of the reader. Liquid runs in that visitor's browser on their key and returns the adapted text with every number intact.

## Run it locally

Needs Node.js 22+. From this folder:

```shell
node tools/serve_site.mjs . --port 8080        # or any static server that sends CORS on the JSON files
```

Open http://127.0.0.1:8080/, scroll to **Live**, open **Engine room** to add a model, then pick a reader.

To rebuild the network after editing `liquid.hocon`, use the agentify-website skill's build script from the [agentic-web repo](https://github.com/cognizant-ai-labs/agentic-web):

```shell
node <agentic-web>/skills/agentify-website/scripts/build_network.mjs liquid.hocon --manifest agent-manifest.json --check
```

## Tests

```shell
node --test "tests/*.test.mjs"
```

They check the fact lock (separators, scripts, times), every lens and rewrite rule, that all illustrations and previews keep every locked number, that the actions register with the runtime's own registry, and that the network matches the manifest. `tests/mock-llm.mjs` is a scripted OpenAI-compatible endpoint that plays the three agents end to end, including a rewrite the fact lock refuses, so the page can be checked in a browser without a key.

## Hosting

Any static host. Serve `agent-manifest.json`, `liquid.network.json`, `links.json`, `agent-mcp.json` and `.well-known/*` with `Access-Control-Allow-Origin: *` (GitHub Pages does this by default). Use HTTPS.

## Credits and license

Runtime change: `runtime/llm.js` also emits trace updates for streamed reasoning and tool-call arguments (tagged `chunkKind`), so the live console can show a long rewrite being written, waits out rate limits (HTTP 429) for as long as the provider asks, retries an overloaded provider (5xx) twice, and if the model is still overloaded switches once to a lighter model from the same provider's own /models list (remembered for the tab). `runtime/runner.js` also honours an optional per-agent `website_tools` list in the network, so each agent's model calls carry only the site-action schemas it uses (about a third fewer tokens per run, which matters on free tiers). Nothing else in `runtime/` is changed.

Runtime: nsDeploy browser runtime as patched by the agentify-website skill, Apache-2.0 (`runtime/LICENSE.txt`). Motion: GSAP and Lenis (MIT/standard licenses, in `vendor/`). Fonts: Fraunces, Inter Tight, JetBrains Mono (SIL OFL). Everything else in this repository: Apache-2.0.

## The architect: the whole page, rebuilt per reader

The architect agent does not tweak the published page: it builds a new one for the reader,
with one call to `website_compose_page`. It picks a layout (`story`, `bento` or `wizard`), a
style, and up to 8 working blocks from a kit: a big answer, an eligibility checker, a
lookup (income limit by household size), steps to tick off, a deadline countdown with
add-to-calendar, a call card, a callout, a partner note, and the page's own sections in the
writer's words. As the call streams, the page shows the architect's blueprint; then the old
page lifts away and the blocks assemble ([`js/compose-view.js`](js/compose-view.js)).

The fact lock covers every block ([`js/composition.js`](js/composition.js)): a block with a
number the published page does not state is refused and sent back, a countdown must use a
date the page states, and any section no block shows is kept under "Everything else", so
nothing published is ever lost.

## Linked site: Marrow Point Power & Light

[`power/`](power/) is a second, separate agentic website: the town's (fictional) energy
company, with its own page, manifest and network (`marrow_power`). When a reader mentions a
shut-off, Liquid's front agent asks it once whether a pending application stops a shut-off,
then the architect adds a partner note with its answer. The partner's network runs in the
visitor's browser on the visitor's key. The request never holds names, phone numbers or
account numbers. Partner URL:
`https://spookyambassador98.github.io/liquid-agentic-web/power/marrow_power`. It is on the
same host as Liquid, so the runtime shows no consent card; a partner on another host would
get one. A partner note may only quote numbers that the partner's agent answered in that
run.

## Every message rebuilds the page

The front agent treats any visitor message, even "reshape the whole website", as a request to rebuild the page, and never answers with a question. Small models sometimes do anyway, so the page holds them to it: if a turn ends without a `compose_page` call, Liquid asks once more in the same conversation, firmly, and says plainly if the model still did not rebuild. The mock (`MOCK_ASK_FIRST=1 node tests/mock-llm.mjs 8091`) plays a model that asks a question first.
