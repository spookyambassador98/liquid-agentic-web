// Liquid's browser: open another website inside the demo and let the same agents rebuild
// it for the visitor.
//
// GitHub Pages is static and other sites forbid cross-origin reads, so the page is read
// through Jina Reader (r.jina.ai), a public reader that returns any URL as Markdown with
// CORS open. The request goes from the visitor's own browser; nothing passes through
// Liquid. The Markdown becomes the same shape as the civic page (title, sections, links,
// pictures), so the read tool, the fact lock and the architect work on it unchanged:
// every number on the rebuilt page must be one the fetched page states.
//
// Limits, said plainly on the page too: only what the reader sees (no logins, no
// scripts, no forms that post back), the first part of long pages, and sites that block
// readers do not open.

export const READER = "https://r.jina.ai/";
const MAX_SECTIONS = 12;
const MAX_SECTION_CHARS = 1400;
const MAX_TOTAL_CHARS = 7000;
// Site furniture the reader drops before converting: menus, cookie banners, footers.
const REMOVE = "header, nav, footer, aside, [role=navigation], [role=banner], [role=contentinfo], [role=search], #toc, .toc, .navbox, .mw-jump-link, .mw-editsection, [class*=cookie], [id*=cookie], .skip-link";

export function normalizeUrl(input) {
  let s = String(input || "").trim();
  if (!s) return null;
  if (!/^https?:\/\//i.test(s)) s = `https://${s}`;
  try {
    const u = new URL(s);
    if (!/^https?:$/.test(u.protocol)) return null;
    if (!u.hostname.includes(".") || /^(localhost|127\.|10\.|192\.168\.|169\.254\.)/.test(u.hostname)) return null;
    u.hash = "";
    return u.href;
  } catch {
    return null;
  }
}

const IMG_RE = /!\[([^\]]*)\]\((\S+?)(?:\s+"[^"]*")?\)/g;
const LINK_RE = /\[([^\]]*)\]\((\S+?)(?:\s+"[^"]*")?\)/g;

function cleanInline(text) {
  return text
    .replace(/<[^>]+>/g, " ")
    .replace(/\[\d+\]|\[citation needed\]|\[edit\]/gi, "")
    .replace(/\*\*|__|`/g, "")
    .replace(/(^|\s)[*_](\S[^*_]*?)[*_](?=\s|$|[.,;:])/g, "$1$2")
    .replace(/\\([\\[\]()*_#.!-])/g, "$1")
    .replace(/[ \t]+/g, " ")
    .trim();
}

// Jina's JSON answer ({data: {title, url, content, publishedTime}}) to a page.
export function parseReader(json, requested) {
  const d = json?.data || json || {};
  const base = d.url || requested;
  let host = "";
  try { host = new URL(base).hostname.replace(/^www\./, ""); } catch { /* keep empty */ }
  const abs = (u) => { try { const x = new URL(u, base); return /^https?:$/.test(x.protocol) ? x.href : null; } catch { return null; } };

  let md = String(d.content || "");
  const images = [];
  const seenImg = new Set();
  // Linked pictures first: [![alt](img)](href) keeps the picture, drops the link.
  md = md.replace(/\[(!\[[^\]]*\]\([^)]*\))\]\([^)]*\)/g, "$1");
  md = md.replace(IMG_RE, (_, alt, src) => {
    const url = abs(src);
    if (url && /^https:/.test(url) && !/\.svg(\?|$)/i.test(url) && !seenImg.has(url) && images.length < 8 && !/sprite|pixel|logo|icon|badge|1x1/i.test(url)) {
      seenImg.add(url);
      images.push({ url, alt: cleanInline(alt).replace(/^Image \d+:?\s*/i, "").slice(0, 160) });
    }
    return " ";
  });
  const links = [];
  const seenLink = new Set();
  const here = abs(base)?.split("#")[0];
  md = md.replace(LINK_RE, (_, label, href) => {
    const text = cleanInline(label);
    const url = abs(href);
    if (url && text.length >= 2 && text.length <= 80 && url.split("#")[0] !== here && !seenLink.has(url) && links.length < 40
      && !/^(edit|jump to|skip|log ?in|sign ?in|privacy|cookie|terms)/i.test(text) && !/\/(Special|Help|Talk|File|Template|Category|Wikipedia):/.test(url)) {
      seenLink.add(url);
      links.push({ label: text.slice(0, 60), url });
    }
    return text;
  });

  const lines = md.split(/\r?\n/);
  const sections = [];
  let cur = { title: "", lines: [] };
  const push = () => {
    const text = cur.lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
    if (text.length > 40 || (text && cur.title && !/^skip/i.test(text))) sections.push({ title: cur.title, text });
  };
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const next = lines[i + 1] || "";
    const atx = raw.match(/^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/);
    const setext = raw.trim() && /^\s*(=+|-{3,})\s*$/.test(next) && !/^\s*[-*|>]/.test(raw);
    if (atx || setext) {
      push();
      cur = { title: cleanInline(atx ? atx[1] : raw).slice(0, 120), lines: [] };
      if (setext) i++;
      continue;
    }
    let line = raw.trim();
    if (!line || /^\|?\s*:?-{2,}/.test(line) || /^[-=*_]{3,}$/.test(line)) { cur.lines.push(""); continue; }
    if (line.startsWith("|")) line = line.split("|").map((c) => c.trim()).filter(Boolean).join(" · ");
    line = line.replace(/^>\s?/, "").replace(/^(\d+)\.\s+/, "$1. ").replace(/^[*+]\s+/, "- ");
    line = cleanInline(line);
    if (!line || /^[\s·|-]*$/.test(line)) continue;
    cur.lines.push(line);
  }
  push();

  const out = [];
  let total = 0;
  for (const s of sections) {
    if (out.length >= MAX_SECTIONS || MAX_TOTAL_CHARS - total < 240) break;
    let text = s.text.slice(0, Math.min(MAX_SECTION_CHARS, MAX_TOTAL_CHARS - total));
    if (text.length < s.text.length) text = text.replace(/\s+\S*$/, "") + " …";
    total += text.length;
    out.push({ id: `s${out.length + 1}`, title: s.title || (out.length ? "More" : "Introduction"), text });
  }
  if (!out.length) out.push({ id: "s1", title: "This page", text: "The reader found no readable text on this page." });

  return {
    agency: host,
    title: cleanInline(d.title || host || "Untitled page").slice(0, 140),
    updated: "",
    url: base,
    sections: out,
    links,
    images,
  };
}

export async function fetchPage(url, { signal } = {}) {
  const res = await fetch(READER + url, {
    signal,
    headers: { Accept: "application/json", "X-Return-Format": "markdown", "X-Remove-Selector": REMOVE },
  });
  let json = null;
  try { json = await res.json(); } catch { /* not JSON */ }
  if (!res.ok || !json?.data) {
    const why = json?.message || json?.readableMessage || `HTTP ${res.status}`;
    throw new Error(res.status === 429 ? "The reader service is rate-limiting this browser. Wait a minute and try again." : `This site could not be read (${String(why).slice(0, 140)}).`);
  }
  return parseReader(json, url);
}
