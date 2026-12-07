// A scripted OpenAI-compatible chat endpoint for checking the page without a key.
// It plays the three agents' moves for the "78, eyesight fading" reader, including one
// rewrite that drops a number and one block that invents one, so both refusal paths run.
// Run: node tests/mock-llm.mjs 8091
import http from "node:http";
import { readFileSync } from "node:fs";

const fixture = JSON.parse(readFileSync(new URL("./fixtures/plain-en.json", import.meta.url)));
const previews = JSON.parse(readFileSync(new URL("../js/previews.json", import.meta.url)));
const composeFix = previews.elderly.compose;
const port = Number(process.argv[2] || 8091);
let callId = 0;
const STEP = Number(process.env.MOCK_STEP_MS || 25);
let busyOnce = process.env.MOCK_BUSY_ONCE === "1";
// MOCK_BUSY_MODEL=<name>: that model always answers 503, and /models also lists "<name>-lite".
const busyModel = process.env.MOCK_BUSY_MODEL || "";
// MOCK_429_EVERY=n: every n-th chat call is rate-limited once, asking for a 1.2 s wait.
const every429 = Number(process.env.MOCK_429_EVERY || 0);
let chatCalls = 0;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Streams like a real model: a little reasoning, then text or tool-call arguments in
// small pieces, so the page's live console has something to show.
async function sse(res, { content = "", toolCalls = [] }) {
  res.writeHead(200, { "Content-Type": "text/event-stream", "Access-Control-Allow-Origin": "*" });
  const send = (delta, finish = null) => res.write(`data: ${JSON.stringify({ id: "mock", model: "mock-scripted", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`);
  for (const piece of "Looking at what the reader needs and which tool fits. ".match(/.{1,12}/gs)) { send({ reasoning_content: piece }); await sleep(STEP); }
  if (content) for (const piece of content.match(/.{1,24}/gs)) { send({ content: piece }); await sleep(STEP); }
  for (const [index, call] of toolCalls.entries()) {
    send({ tool_calls: [{ index, id: `call_${++callId}`, type: "function", function: { name: call.name, arguments: "" } }] });
    for (const piece of JSON.stringify(call.args).match(/.{1,60}/gs) || ["{}"]) { send({ tool_calls: [{ index, function: { arguments: piece } }] }); await sleep(STEP); }
  }
  send({}, toolCalls.length ? "tool_calls" : "stop");
  res.end("data: [DONE]\n\n");
}

function plan(body) {
  const system = body.messages[0]?.content || "";
  const tools = (body.tools || []).map((t) => t.function.name);
  const toolMsgs = body.messages.filter((m) => m.role === "tool");
  const find = (re) => tools.find((n) => re.test(n));
  if (/assistant of Marrow Point Power & Light/.test(system)) return { content: previews.shutoff.partner.answer };
  if (/Liquid's architect/.test(system)) {
    if (!toolMsgs.length) return { toolCalls: [{ name: find(/read_page/), args: {} }] };
    const brief = body.messages.find((m) => m.role === "user")?.content || "";
    if (/Marrow Point Power/.test(brief)) {
      return toolMsgs.length === 1 ? { toolCalls: [{ name: find(/compose_page/), args: previews.shutoff.compose }] } : { content: "Built an urgent page with the partner's answer." };
    }
    // First try invents a number, so the fact lock's refusal of a block runs too.
    if (toolMsgs.length === 1) {
      const broken = { ...composeFix, blocks: composeFix.blocks.map((b, i) => (i === 0 ? { ...b, big: "$650" } : b)) };
      return { toolCalls: [{ name: find(/compose_page/), args: broken }] };
    }
    if (toolMsgs.length === 2 && /"refused":\[\{/.test(toolMsgs[1].content)) return { toolCalls: [{ name: find(/compose_page/), args: composeFix }] };
    return { content: "Built a calm story page: the $640 answer, a call card, an eligibility check, the deadline and the key sections." };
  }
  if (/plain-language writer/.test(system)) {
    if (!toolMsgs.length) return { toolCalls: [{ name: find(/read_page/), args: {} }] };
    if (toolMsgs.length === 1) {
      const broken = fixture.sections.map((s) => s.id === "apply" ? { ...s, text: s.text.replace("Room 114, ", "") } : s);
      return { toolCalls: [{ name: find(/rewrite_sections/), args: { headline: fixture.headline, sections: broken } }] };
    }
    if (toolMsgs.length === 2 && /refused/.test(toolMsgs[1].content) && /"refused":\[\{/.test(toolMsgs[1].content)) {
      return { toolCalls: [{ name: find(/rewrite_sections/), args: { sections: fixture.sections.filter((s) => s.id === "apply") } }] };
    }
    return { content: "Rewrote 7 sections in plain English." };
  }
  // front agent: read, writer, the partner when the reader has a shut-off, architect
  const userText = body.messages.find((m) => m.role === "user")?.content || "";
  const partner = find(/marrow_power/);
  // MOCK_ASK_FIRST=1: like a small model, the first turn answers with a question instead of tools.
  if (process.env.MOCK_ASK_FIRST === "1" && body.messages.filter((m) => m.role === "user").length === 1 && !toolMsgs.length) {
    return { content: "Could you tell me a bit about who will read this page?" };
  }
  const steps = [
    { toolCalls: [{ name: find(/read_page/), args: { outline: true } }] },
    { toolCalls: [{ name: find(/plain_writer/), args: { request: "Reader: 78, low vision. English, plain words, short lines. Amounts and apply matter most." } }] },
  ];
  if (partner && /shut|قطع/i.test(userText)) steps.push({ toolCalls: [{ name: partner, args: { request: "Does a pending Winter Heat Relief application stop a heating shut-off?" } }] });
  const said = toolMsgs.find((m) => /cruse/.test(m.content) && /45 days/.test(m.content));
  steps.push({ toolCalls: [{ name: find(/architect/), args: { request: `Reader needs help now. ${said ? `Marrow Point Power & Light answered: ${previews.shutoff.partner.answer}` : "Needs the amount and how to apply first."}` } }] });
  if (toolMsgs.length < steps.length) return steps[toolMsgs.length];
  return { content: "I made the text much bigger, put the money and the phone number first, and used plain words. Your next step: call 555-0142." };
}

http.createServer((req, res) => {
  if (req.method === "OPTIONS") {
    res.writeHead(204, { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "POST, GET, OPTIONS" });
    return res.end();
  }
  if (req.url.endsWith("/models")) {
    res.writeHead(200, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" });
    return res.end(JSON.stringify({ data: [{ id: "mock-scripted" }, ...(busyModel ? [{ id: busyModel }, { id: `${busyModel}-lite` }] : [])] }));
  }
  let raw = "";
  req.on("data", (c) => { raw += c; });
  req.on("end", () => {
    let body = {};
    try { body = JSON.parse(raw || "{}"); } catch {}
    if (!Array.isArray(body.messages)) { res.writeHead(404, { "Access-Control-Allow-Origin": "*" }); return res.end(); }
    if (every429 && ++chatCalls % every429 === 0) {
      res.writeHead(429, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" });
      return res.end(JSON.stringify({ error: { message: "Rate limit reached for model `mock-scripted` on tokens per minute (TPM): Limit 8000, Used 7900, Requested 2400. Please try again in 1.2s.", type: "tokens", code: "rate_limit_exceeded" } }));
    }
    if (busyOnce || (busyModel && body.model === busyModel)) {
      busyOnce = false;
      res.writeHead(503, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" });
      return res.end(JSON.stringify({ error: { code: 503, message: "This model is currently experiencing high demand.", status: "UNAVAILABLE" } }));
    }
    setTimeout(() => sse(res, plan(body)), 350);
  });
}).listen(port, () => console.log(`mock LLM on http://127.0.0.1:${port}/v1`));
