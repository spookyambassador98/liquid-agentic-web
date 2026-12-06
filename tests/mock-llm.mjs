// A scripted OpenAI-compatible chat endpoint for checking the page without a key.
// It plays the three agents' moves for the "78, eyesight fading" reader, including one
// rewrite that drops a number, so the fact lock's refusal path runs too.
// Run: node tests/mock-llm.mjs 8091
import http from "node:http";
import { readFileSync } from "node:fs";

const fixture = JSON.parse(readFileSync(new URL("./fixtures/plain-en.json", import.meta.url)));
const port = Number(process.argv[2] || 8091);
let callId = 0;

function sse(res, { content = "", toolCalls = [] }) {
  res.writeHead(200, { "Content-Type": "text/event-stream", "Access-Control-Allow-Origin": "*" });
  const send = (delta, finish = null) => res.write(`data: ${JSON.stringify({ id: "mock", model: "mock-scripted", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`);
  if (content) for (const piece of content.match(/.{1,24}/gs)) send({ content: piece });
  toolCalls.forEach((call, index) => send({ tool_calls: [{ index, id: `call_${++callId}`, type: "function", function: { name: call.name, arguments: JSON.stringify(call.args) } }] }));
  send({}, toolCalls.length ? "tool_calls" : "stop");
  res.end("data: [DONE]\n\n");
}

function plan(body) {
  const system = body.messages[0]?.content || "";
  const tools = (body.tools || []).map((t) => t.function.name);
  const toolMsgs = body.messages.filter((m) => m.role === "tool");
  const find = (re) => tools.find((n) => re.test(n));
  if (/Liquid's typesetter/.test(system)) {
    if (!toolMsgs.length) return { toolCalls: [{ name: find(/apply_lens/), args: fixture.lens }] };
    return { content: "Set xlarge sans type, high contrast, airy spacing; money and how to apply first." };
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
  // front agent
  if (!toolMsgs.length) return { toolCalls: [{ name: find(/read_page/), args: {} }] };
  if (toolMsgs.length === 1) {
    return { toolCalls: [
      { name: find(/typesetter/), args: { request: "Reader: 78, low vision. Needs: amounts and apply first." } },
      { name: find(/plain_writer/), args: { request: "Reader: 78, low vision. English, plain words, short lines. Amounts and apply matter most." } },
    ] };
  }
  return { content: "I made the text much bigger, put the money and the phone number first, and used plain words. Your next step: call 555-0142." };
}

http.createServer((req, res) => {
  if (req.method === "OPTIONS") {
    res.writeHead(204, { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "POST, GET, OPTIONS" });
    return res.end();
  }
  if (req.url.endsWith("/models")) {
    res.writeHead(200, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" });
    return res.end(JSON.stringify({ data: [{ id: "mock-scripted" }] }));
  }
  let raw = "";
  req.on("data", (c) => { raw += c; });
  req.on("end", () => {
    let body = {};
    try { body = JSON.parse(raw || "{}"); } catch {}
    if (!Array.isArray(body.messages)) { res.writeHead(404, { "Access-Control-Allow-Origin": "*" }); return res.end(); }
    setTimeout(() => sse(res, plan(body)), 350);
  });
}).listen(port, () => console.log(`mock LLM on http://127.0.0.1:${port}/v1`));
