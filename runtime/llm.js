// llm.js — the LlmClient intrinsic: an OpenAI-compatible chat-completions client.
// Changed by Liquid: streams reasoningChunk/toolArgsChunk updates tagged with chunkKind, retries 429/5xx (see README).
// Changed by agentic-web. See README.md in this folder for what changed.

import { assertModelForRouter, normalizeModelName } from "./model.js";
import { ProviderError } from "./provider-error.js";

function hostOf(url) {
  try { return new URL(url).host; } catch { return url || "?"; }
}

export function isMockResponse(configuredMock, routeKind, model) {
  return !!configuredMock || routeKind === "mock" || /neuro-san-mock/.test(model || "");
}

export function browserMockCompletion(messages = [], tools = []) {
  const called = new Set(messages.filter((m) => m?.role === "tool" && m.name).map((m) => m.name));
  const available = (tools || []).map((tool) => tool?.function).filter((fn) => fn?.name);
  const next = available.find((fn) => !called.has(fn.name));
  const lastUser = [...messages].reverse().find((m) => m?.role === "user");
  const request = typeof lastUser?.content === "string" ? lastUser.content : JSON.stringify(lastUser?.content || "");
  if (next) {
    const args = {};
    const schema = next.parameters || {};
    for (const name of schema.required || []) args[name] = request;
    for (const name of ["request", "inquiry", "search_terms", "query", "input"]) {
      if (schema.properties?.[name] || (schema.required || []).includes(name)) args[name] ??= request;
    }
    return {
      content: "",
      toolCalls: [{
        id: `call_${next.name}`,
        type: "function",
        function: { name: next.name, arguments: JSON.stringify(args) },
      }],
      finishReason: "tool_calls",
      usage: null,
      model: "neuro-san-mock-browser",
    };
  }
  const results = messages.filter((m) => m?.role === "tool").map((m) => String(m.content || ""));
  const content = results.length
    ? `(mock summary) Based on the tools I consulted: ${results.join(" ").slice(0, 1200)}`
    : "(mock) I have no grounded tool output to summarize for this request.";
  return { content, toolCalls: [], finishReason: "stop", usage: null, model: "neuro-san-mock-browser" };
}

//
// In production this is @langchain/openai's ChatOpenAI pointed at a router base
// URL. Here it is a direct fetch to any OpenAI-compatible endpoint (LiteLLM,
// OpenRouter, vLLM, Ollama, Docker Model Runner, or the demo mock router). The
// BYOK key is never put in the URL and is sent only to the chosen router as
// Authorization.

// How long a 429 asks to wait, in ms: the Retry-After header, or "try again in 1m2.5s"
// / "7.66s" / "450ms" in the body. Null when neither says (Liquid).
function retryAfterMs(header, text) {
  const h = Number(header);
  if (header && Number.isFinite(h)) return h * 1000;
  const m = String(text || "").match(/try again in\s+(?:(\d+)h)?(?:(\d+)m(?!s))?(?:([\d.]+)(ms|s))?/i);
  if (!m || (!m[1] && !m[2] && !m[3])) return null;
  return (Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60) * 1000 + (m[3] ? Number(m[3]) * (m[4] === "ms" ? 1 : 1000) : 0);
}

// Overloaded model -> stand-in, per router, for the life of this tab (Liquid).
const BUSY_SWAP = new Map();

export class LlmClient {
  constructor({ baseUrl, apiKey, trace, mock, publisherFunded }) {
    this.baseUrl = (baseUrl || "").replace(/\/$/, "");
    this.trace = trace;
    this.mock = !!mock;
    // A publisher-funded router is paid for by the site. It needs no key and
    // never receives the visitor's.
    this.publisherFunded = !!publisherFunded;
    this.apiKey = this.publisherFunded ? "" : apiKey || "";
  }

  // messages: [{role, content, tool_calls?, tool_call_id?, name?}]
  // tools: [{type:'function', function:{name, description, parameters}}]
  // onContentDelta: (text) => void  — streamed natural-language tokens
  async chat({ model, messages, tools, origin, parentSpan, onContentDelta, signal }) {
    model = normalizeModelName(model);
    // A real (non-mock) router with no API key: refuse rather than forward the
    // placeholder "demo" to a live provider (which returns a confusing 401). This
    // happens e.g. when a shared/reloaded URL keeps the proxy router but no saved
    // BYOK profile/key is available in this browser.
    if (!this.mock && !this.publisherFunded && (!this.apiKey || this.apiKey === "demo")) {
      throw new Error(`An AI provider key is required for ${hostOf(this.baseUrl) || "the configured provider"}. Open ⚙ AI model settings, paste your key, then select Save and start. Your key stays in this browser and is sent only to the configured provider.`);
    }
    assertModelForRouter(model, this.mock, hostOf(this.baseUrl));
    // Changed by Liquid: a model the provider said was overloaded earlier in this tab
    // goes straight to the stand-in found for it.
    if (BUSY_SWAP.has(`${this.baseUrl}|${model}`)) model = BUSY_SWAP.get(`${this.baseUrl}|${model}`);
    const span = this.trace?.start("model_call", {
      parent: parentSpan,
      origin,
      model,
      mock: this.mock,
      routerHost: hostOf(this.baseUrl),
      endpoint: `${this.baseUrl}/chat/completions`,
      keySource: this.publisherFunded ? "none: paid for by this site" : this.apiKey ? "local BYOK (not shown)" : "none",
      toolNames: (tools || []).map((t) => t.function.name),
    });

    const body = {
      model,
      messages,
      stream: true,
    };
    if (tools && tools.length) {
      body.tools = tools;
      body.tool_choice = "auto";
    }

    try {
      if (this.baseUrl === "browser://mock") {
        signal?.throwIfAborted?.();
        const result = browserMockCompletion(messages, tools);
        if (result.content) {
          onContentDelta?.(result.content);
          this.trace?.update(span, { streamChunk: result.content, chunkKind: "content" });
        }
        this.trace?.end(span, {
          finishReason: result.finishReason,
          contentChars: result.content.length,
          toolCalls: result.toolCalls.map((t) => t.function.name),
          usage: null,
          mock: true,
          verifiedReal: false,
          respModel: result.model,
          routeKind: "browser-mock",
        });
        return result;
      }
      const headers = {
        "Content-Type": "application/json",
        ...(this.apiKey ? { Authorization: `Bearer ${this.apiKey}` } : {}),
      };
      if (hostOf(this.baseUrl) === "api.anthropic.com") {
        headers["anthropic-dangerous-direct-browser-access"] = "true";
      }
      // Changed by Liquid: retry busy providers (429/5xx) with backoff, visible in the trace.
      let resp;
      let swapped = false;
      let errText = null; // body of the last refusal, once read
      const sleep = (ms) => new Promise((ok, no) => {
        const t = setTimeout(ok, ms);
        signal?.addEventListener?.("abort", () => { clearTimeout(t); no(signal.reason || new Error("aborted")); }, { once: true });
      });
      for (let attempt = 0; ; attempt++) {
        errText = null;
        resp = await fetch(`${this.baseUrl}/chat/completions`, {
          method: "POST",
          headers,
          body: JSON.stringify(body),
          signal,
        });
        if (resp.ok || ![429, 500, 502, 503, 504, 529].includes(resp.status)) break;
        errText = await resp.text().catch(() => "");
        if (resp.status === 429) {
          // Rate limit: wait as long as the provider asks (Retry-After or "try again in
          // 7.6s"), up to 45 seconds a time and 5 tries. A longer wait (a daily cap) stops.
          const hinted = retryAfterMs(resp.headers.get("Retry-After"), errText);
          const wait = hinted ?? Math.min(16000, 2000 * 2 ** attempt);
          if (attempt >= 5 || wait > 45000) break;
          this.trace?.update(span, { chunkKind: "retry", retry: { attempt: attempt + 1, of: 5, status: 429, waitMs: Math.round(wait + 300), reason: "rate limit" } });
          await sleep(wait + 300);
          continue;
        }
        if (attempt >= 2) {
          // Still overloaded after retries: switch once to another model from the same provider.
          const alt = swapped ? null : await this._standInModel(body.model, headers, signal);
          if (!alt) break;
          BUSY_SWAP.set(`${this.baseUrl}|${body.model}`, alt);
          this.trace?.update(span, { chunkKind: "swap", swap: { from: body.model, to: alt, status: resp.status } });
          body.model = alt;
          swapped = true;
          errText = null;
          resp = await fetch(`${this.baseUrl}/chat/completions`, { method: "POST", headers, body: JSON.stringify(body), signal });
          break;
        }
        const wait = Math.min(8000, 1500 * 2 ** attempt) + Math.random() * 400;
        this.trace?.update(span, { chunkKind: "retry", retry: { attempt: attempt + 1, of: 2, status: resp.status, waitMs: Math.round(wait), reason: "overloaded" } });
        await sleep(wait);
      }
      if (!resp.ok) {
        const txt = errText ?? await resp.text().catch(() => "");
        // A publisher-funded router's plain-text refusal (its free allowance is used
        // up, say) is written for the visitor, so show it as it is. The trace keeps the
        // status, and an empty body falls back to the usual message.
        if (this.publisherFunded && txt.trim() && (resp.headers.get("Content-Type") || "").startsWith("text/plain")) {
          this.trace?.update(span, { httpStatus: resp.status, chunkKind: "status" });
          throw new Error(txt.slice(0, 300));
        }
        throw new Error(`LLM HTTP ${resp.status}: ${txt.slice(0, 300)}`);
      }

      const routeKind = resp.headers.get("X-Nsdeploy-LLM-Route") || "";
      const result = await this._readSse(resp, onContentDelta, span, signal);
      const respMock = isMockResponse(this.mock, routeKind, result.model);
      this.trace?.end(span, {
        finishReason: result.finishReason,
        contentChars: result.content.length,
        toolCalls: result.toolCalls.map((t) => t.function.name),
        usage: result.usage,
        mock: respMock,
        verifiedReal: !respMock && !!result.model,
        respModel: result.model,
        routeKind,
      });
      return result;
    } catch (err) {
      const friendlyError = ProviderError.friendly(err, this.baseUrl);
      if (err?.name === "AbortError" && signal?.aborted) {
        this.trace?.end(span, { status: "steered", interrupted: true });
      } else {
        this.trace?.fail(span, friendlyError);
      }
      throw friendlyError;
    }
  }

  // Changed by Liquid: pick a lighter or sibling chat model from the provider's own
  // /models list, for when the chosen one is overloaded. Null if none fits.
  async _standInModel(current, headers, signal) {
    try {
      const r = await fetch(`${this.baseUrl}/models`, { headers: { Authorization: headers.Authorization || "" }, signal });
      if (!r.ok) return null;
      const ids = ((await r.json()).data || []).map((m) => String(m.id || ""));
      const bare = (id) => id.replace(/^models\//, "");
      const cur = bare(current);
      const family = (cur.match(/^[a-z]+/) || [""])[0];
      const skip = /embed|tts|audio|image|vision-only|live|realtime|transcri|whisper|guard|moderation|veo|imagen|aqa|learnlm|robotics|computer-use|native/i;
      const cands = ids.filter((id) => bare(id) !== cur && !skip.test(id) && (!family || bare(id).startsWith(family)));
      const score = (id) => {
        const b = bare(id);
        let n = 0;
        if (/flash-lite|mini|lite|small|instant/i.test(b)) n += 4;
        else if (/flash/i.test(b)) n += 3;
        if (/preview|exp/i.test(b)) n -= 2;
        if (/latest/i.test(b)) n += 1;
        const v = parseFloat((b.match(/(\d+(?:\.\d+)?)/) || [])[1] || "0");
        return n * 100 + v;
      };
      cands.sort((a, b) => score(b) - score(a));
      if (!cands[0]) return null;
      return current.startsWith("models/") || !cands[0].startsWith("models/") ? cands[0] : bare(cands[0]);
    } catch {
      return null;
    }
  }

  async _readSse(resp, onContentDelta, span, signal) {
    const reader = resp.body.getReader();
    const cancel = () => reader.cancel(signal?.reason).catch(() => {});
    signal?.addEventListener("abort", cancel, { once: true });
    if (signal?.aborted) {
      await cancel();
      signal.throwIfAborted();
    }
    const dec = new TextDecoder();
    let buf = "";
    let content = "";
    const toolCalls = []; // one slot per call: its index when free, otherwise the next one
    // byIndex: each index (null for none) -> the slot its latest piece went to.
    // byId: each call id -> its slot.
    const slots = { byIndex: new Map(), byId: new Map() };
    let finishReason = null;
    let usage = null;
    let model = null;

    const handleChunk = (json) => {
      if (json.model) model = json.model;
      if (json.usage) usage = json.usage;
      const choice = json.choices?.[0];
      if (!choice) return;
      const delta = choice.delta || {};
      // Liquid: report reasoning text and tool-call argument progress, so the page can
      // show what a model is doing while it streams a long tool call.
      const reasoning = delta.reasoning_content || delta.reasoning;
      if (typeof reasoning === "string" && reasoning && !signal?.aborted) {
        this.trace?.update(span, { reasoningChunk: reasoning, chunkKind: "reasoning" });
      }
      if (delta.content) {
        content += delta.content;
        if (!signal?.aborted) {
          onContentDelta?.(delta.content);
          this.trace?.update(span, { streamChunk: delta.content, chunkKind: "content" });
        }
      }
      if (delta.tool_calls) {
        for (const tc of delta.tool_calls) {
          const idx = LlmClient.toolCallSlot(toolCalls, tc, slots);
          if (!toolCalls[idx]) toolCalls[idx] = { id: tc.id, type: "function", function: { name: "", arguments: "" } };
          if (tc.id) toolCalls[idx].id = tc.id;
          if (tc.function?.name) toolCalls[idx].function.name += tc.function.name;
          if (tc.function?.arguments) toolCalls[idx].function.arguments += tc.function.arguments;
          // Gemini 3 puts a thought signature here. It rejects the next request unless
          // the signature comes back on the same call, so keep the field as received.
          if (tc.extra_content) toolCalls[idx].extra_content = tc.extra_content;
          if (!signal?.aborted && (tc.function?.name || tc.function?.arguments)) {
            this.trace?.update(span, { chunkKind: "toolArgs", toolArgsChunk: { index: idx, name: toolCalls[idx].function.name, chunk: tc.function?.arguments || "", chars: toolCalls[idx].function.arguments.length } });
          }
        }
      }
      if (choice.finish_reason) finishReason = choice.finish_reason;
    };

    try {
      for (;;) {
        const { value, done } = await reader.read();
        signal?.throwIfAborted();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let nl;
        while ((nl = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line || !line.startsWith("data:")) continue;
          const payload = line.slice(5).trim();
          if (payload === "[DONE]") continue;
          try {
            handleChunk(JSON.parse(payload));
          } catch {
            /* ignore malformed keep-alive lines */
          }
        }
      }
    } finally {
      signal?.removeEventListener("abort", cancel);
    }

    return { content, toolCalls: toolCalls.filter(Boolean), finishReason, usage, model };
  }

  /**
   * Return the slot in toolCalls that one streamed tool-call piece belongs to.
   *
   * A piece with the id of a call already started continues that call, even when pieces
   * of two calls interleave. Otherwise the piece goes to the current call at its index.
   * Most routers number each call and send its id on the first piece. Some routers
   * (LiteLLM, MLflow, older Ollama) number every call 0, so a new id starts a new call.
   * Gemini sends no index (or index null), sometimes with an empty id, so with no index a
   * second function name starts a new call too. A new call takes the slot its index names
   * when that slot is free, so calls keep the router's order even if they start out of order.
   *
   * :param toolCalls: The calls put together so far, one per slot.
   * :param piece: One entry of a chunk's delta.tool_calls.
   * :param slots: This stream's lookups, updated here. byIndex maps each index (null for
   *     pieces with no index) to the slot its latest piece went to, and byId maps each call
   *     id to its slot, so no lookup scans toolCalls.
   * :return: The slot number.
   */
  static toolCallSlot(toolCalls, piece, slots) {
    const index = Number.isInteger(piece.index) ? piece.index : null;
    let slot = piece.id ? slots.byId.get(piece.id) : undefined;
    if (slot === undefined) {
      slot = slots.byIndex.get(index);
      const call = slot === undefined ? undefined : toolCalls[slot];
      // A new id starts a new call. With no index, so does a second name: numbered pieces
      // may split a name, but a call with no index sends its name once.
      const secondName = index === null && piece.function?.name && call?.function?.name;
      if (!call || (piece.id && call.id) || secondName) {
        // A reused index, or no index, puts the new call at the end.
        slot = index !== null && !toolCalls[index] ? index : toolCalls.length;
      }
    }
    slots.byIndex.set(index, slot);
    // The caller gives the call this id, so later pieces with it find the call here.
    if (piece.id) slots.byId.set(piece.id, slot);
    return slot;
  }
}
