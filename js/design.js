// The architect's own design. There are no themes here: the architect invents the look
// from the visitor's words and writes it as design tokens (colours, fonts, type, shape,
// surfaces, background pattern, motion, layout rhythm). This module only makes those
// tokens safe:
//
// - every value is clamped to a range or checked against a grammar, never pasted as CSS;
// - colours must be hex, and text, muted text and accent are nudged until they are
//   readable on the background (WCAG 4.5:1 for text, 3:1 for the rest), so a wish such
//   as "black on black" still gives a page people can read;
// - fonts are any Google Fonts family name, loaded on demand, with a generic fallback.
//
// No DOM here, so it is testable in Node. compose-view.js turns the result into CSS
// custom properties on the page.

const HEX = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;

export function hex(v) {
  if (typeof v !== "string") return null;
  const m = v.trim().match(HEX);
  if (!m) return null;
  let h = m[1].toLowerCase();
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  return `#${h}`;
}

function rgb(h) {
  return [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
}

function toHex(c) {
  return `#${c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("")}`;
}

export function luminance(h) {
  const c = rgb(h).map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

export function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}

export function mix(a, b, t) {
  const x = rgb(a);
  const y = rgb(b);
  return toHex(x.map((v, i) => v + (y[i] - v) * t));
}

// Move `fg` towards white or black (whichever the background allows) until it reaches
// `min` contrast on `bg`. Keeps the hue as long as possible.
export function readable(fg, bg, min) {
  if (contrast(fg, bg) >= min) return fg;
  const target = luminance(bg) > 0.4 ? "#000000" : "#ffffff";
  for (let t = 0.1; t <= 1.0001; t += 0.1) {
    const c = mix(fg, target, t);
    if (contrast(c, bg) >= min) return c;
  }
  return target;
}

const clamp = (v, lo, hi, d) => (Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Number(v))) : d);
const pick = (v, list, d) => (list.includes(v) ? v : d);
const str = (v, max) => (typeof v === "string" ? v.replace(/[\u0000-\u001f<>{}]/g, " ").trim().slice(0, max) : "");

export const FALLBACKS = {
  serif: 'Georgia, "Times New Roman", serif',
  sans: '"Inter Tight", system-ui, -apple-system, "Segoe UI", sans-serif',
  mono: '"JetBrains Mono", ui-monospace, Menlo, Consolas, monospace',
  display: 'Impact, "Arial Black", system-ui, sans-serif',
  handwriting: '"Comic Sans MS", "Bradley Hand", "Segoe Print", cursive',
};
const FONT_NAME = /^[A-Za-z][A-Za-z0-9 ]{1,39}$/;

function font(raw, d) {
  const o = raw && typeof raw === "object" ? raw : { family: raw };
  const name = typeof o.family === "string" && FONT_NAME.test(o.family.trim()) ? o.family.trim().replace(/\s+/g, " ") : "";
  return { family: name, fallback: pick(o.fallback, Object.keys(FALLBACKS), d) };
}

export function fontStack(f) {
  return f.family ? `"${f.family}", ${FALLBACKS[f.fallback]}` : FALLBACKS[f.fallback];
}

export const BACKGROUNDS = ["solid", "linear", "radial", "mesh", "conic", "stripes", "grid", "dots", "checker", "scanlines", "stars", "noise"];
export const SHADOWS = ["none", "soft", "hard", "glow", "long", "inset", "bevel"];
export const BORDER_STYLES = ["none", "solid", "dashed", "dotted", "double", "groove", "ridge", "outset", "inset"];
export const EFFECTS = ["glow", "glitch", "blink", "rainbow", "float", "grain", "crt", "wobble"];
export const CASES = ["none", "upper", "lower", "capitalize"];
export const WIDTHS = ["narrow", "normal", "wide"];

// Clean a design. Returns {design, notes}: notes say what was adjusted, for the agent.
export function cleanDesign(raw) {
  if (!raw || typeof raw !== "object") return { design: null, notes: [] };
  const notes = [];
  const c = raw.colors && typeof raw.colors === "object" ? raw.colors : {};
  const bg = hex(c.bg) || "#f5f2eb";
  const dark = luminance(bg) < 0.4;
  let text = hex(c.text) || (dark ? "#f2f2f2" : "#17171d");
  let accent = hex(c.accent) || (dark ? "#d4ff3a" : "#4b3cff");
  let accent2 = hex(c.accent2) || accent;
  let muted = hex(c.muted) || mix(text, bg, 0.35);
  const surface = hex(c.surface) || mix(bg, text, 0.05);
  const fix = (name, v, on, min) => {
    const r = readable(v, on, min);
    if (r !== v) notes.push(`${name} ${v} was too faint on ${on}; lightened or darkened to ${r}.`);
    return r;
  };
  // Cards have their own surface, so text inside them is checked on it separately:
  // black text on silver cards over a navy page stays black in the cards.
  const cardText = readable(text, surface, 4.5);
  const cardMuted = readable(muted, surface, 3);
  const cardAccent = readable(accent, surface, 3);
  text = fix("text", text, bg, 4.5);
  muted = fix("muted", muted, bg, 3);
  accent = fix("accent", accent, bg, 3);
  accent2 = readable(accent2, bg, 2);
  // Text drawn on the accent (buttons, badges): whichever of bg / black / white reads best.
  const onAccent = [bg, "#000000", "#ffffff"].sort((a, b) => contrast(b, accent) - contrast(a, accent))[0];

  const h = raw.heading && typeof raw.heading === "object" ? raw.heading : {};
  const b = raw.background && typeof raw.background === "object" ? raw.background : { kind: raw.background };
  const border = raw.border && typeof raw.border === "object" ? raw.border : {};
  const effects = (Array.isArray(raw.effects) ? raw.effects : []).filter((e) => EFFECTS.includes(e));

  const design = {
    vibe: str(raw.vibe, 80),
    colors: { bg, surface, text, muted, accent, accent2, on_accent: onAccent, line: mix(bg, text, dark ? 0.22 : 0.14),
      card_text: cardText, card_muted: cardMuted, card_accent: cardAccent, card_on_accent: [surface, "#000000", "#ffffff"].sort((a, b) => contrast(b, cardAccent) - contrast(a, cardAccent))[0],
      card_line: mix(surface, cardText, luminance(surface) < 0.4 ? 0.22 : 0.16) },
    background: { kind: pick(b.kind, BACKGROUNDS, "solid"), angle: Math.round(clamp(b.angle, 0, 360, 160)), color: hex(b.color) || accent2 },
    fonts: { heading: font(raw.heading_font, "serif"), body: font(raw.body_font, "sans") },
    heading: {
      weight: Math.round(clamp(h.weight, 100, 900, 600) / 100) * 100,
      case: pick(h.case, CASES, "none"),
      scale: clamp(h.scale, 0.7, 2.2, 1),
      tracking: clamp(h.tracking, -0.08, 0.4, -0.02),
      italic: h.italic === true,
      gradient: h.gradient === true,
    },
    base_size: clamp(raw.base_size, 13, 32, 17),
    line_height: clamp(raw.line_height, 1.1, 2.2, 1.6),
    radius: Math.round(clamp(raw.radius, 0, 48, 18)),
    border: { width: Math.round(clamp(border.width, 0, 8, 1)), style: pick(border.style, BORDER_STYLES, "solid") },
    shadow: pick(raw.shadow, SHADOWS, "none"),
    glass: raw.glass === true,
    tilt: clamp(raw.tilt, -3, 3, 0),
    effects: [...new Set(effects)].slice(0, 4),
    ornament: str(raw.ornament, 8).replace(/[0-9٠-٩]/g, ""),
    marquee: str(raw.marquee, 140),
    columns: Math.round(clamp(raw.columns, 1, 4, 2)),
    gap: Math.round(clamp(raw.gap, 0, 64, 18)),
    width: pick(raw.width, WIDTHS, "normal"),
    align: pick(raw.align, ["left", "center"], "left"),
  };
  return { design, notes };
}

const SVG_NOISE = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='.16'/%3E%3C/svg%3E\")";

// The page background, built from the design's own colours.
export function backgroundCss(d) {
  const { bg, accent, accent2 } = d.colors;
  const k = d.background;
  const tint = (col, a) => `color-mix(in srgb, ${col} ${a}%, transparent)`;
  switch (k.kind) {
    case "linear": return `linear-gradient(${k.angle}deg, ${bg}, ${mix(bg, k.color, 0.35)})`;
    case "radial": return `radial-gradient(120% 80% at 50% 0%, ${mix(bg, k.color, 0.3)}, ${bg} 70%)`;
    case "mesh": return `radial-gradient(60% 50% at 0% 0%, ${tint(accent, 28)}, transparent 70%), radial-gradient(55% 45% at 100% 20%, ${tint(accent2, 26)}, transparent 70%), radial-gradient(60% 50% at 50% 100%, ${tint(k.color, 22)}, transparent 70%), ${bg}`;
    case "conic": return `conic-gradient(from ${k.angle}deg at 50% 0%, ${bg}, ${mix(bg, accent, 0.18)}, ${bg}, ${mix(bg, accent2, 0.18)}, ${bg})`;
    case "stripes": return `repeating-linear-gradient(${k.angle}deg, ${bg} 0 22px, ${mix(bg, k.color, 0.12)} 22px 44px)`;
    case "grid": return `linear-gradient(${tint(k.color, 18)} 1px, transparent 1px) 0 0 / 32px 32px, linear-gradient(90deg, ${tint(k.color, 18)} 1px, transparent 1px) 0 0 / 32px 32px, ${bg}`;
    case "dots": return `radial-gradient(${tint(k.color, 30)} 1.5px, transparent 1.6px) 0 0 / 22px 22px, ${bg}`;
    case "checker": return `repeating-conic-gradient(${mix(bg, k.color, 0.14)} 0 25%, ${bg} 0 50%) 0 0 / 40px 40px`;
    case "scanlines": return `repeating-linear-gradient(0deg, ${tint(k.color, 9)} 0 1px, transparent 1px 4px), radial-gradient(90% 70% at 50% 30%, ${mix(bg, k.color, 0.12)}, ${bg})`;
    case "stars": return `radial-gradient(1.4px 1.4px at 20px 30px, ${tint(k.color, 80)}, transparent), radial-gradient(1px 1px at 90px 80px, ${tint(accent, 70)}, transparent), radial-gradient(1.2px 1.2px at 150px 20px, ${tint(k.color, 60)}, transparent), radial-gradient(1px 1px at 60px 140px, ${tint(accent2, 70)}, transparent) 0 0 / 180px 180px, ${bg}`;
    case "noise": return `${SVG_NOISE}, ${bg}`;
    default: return bg;
  }
}

const SHADOW_CSS = {
  none: "none",
  soft: "0 18px 40px -18px color-mix(in srgb, var(--d-fg) 35%, transparent)",
  hard: "6px 6px 0 0 var(--d-fg)",
  glow: "0 0 0 1px color-mix(in srgb, var(--d-accent) 40%, transparent), 0 0 28px -6px color-mix(in srgb, var(--d-accent) 65%, transparent)",
  long: "14px 14px 0 -2px color-mix(in srgb, var(--d-accent2) 60%, transparent)",
  inset: "inset 0 2px 10px color-mix(in srgb, var(--d-fg) 22%, transparent)",
  bevel: "inset 2px 2px 0 rgba(255,255,255,.7), inset -2px -2px 0 rgba(0,0,0,.45)",
};
const WIDTH_PX = { narrow: "720px", normal: "980px", wide: "100%" };
const CASE_CSS = { none: "none", upper: "uppercase", lower: "lowercase", capitalize: "capitalize" };

// CSS custom properties for the page. Every value comes from a cleaned design.
export function designVars(d) {
  return {
    "--d-bg": d.colors.bg,
    "--d-fg": d.colors.text,
    "--d-muted": d.colors.muted,
    "--d-accent": d.colors.accent,
    "--d-accent2": d.colors.accent2,
    "--d-on-accent": d.colors.on_accent,
    "--d-line": d.colors.line,
    "--d-card-fg": d.colors.card_text,
    "--d-card-muted": d.colors.card_muted,
    "--d-card-accent": d.colors.card_accent,
    "--d-card-on-accent": d.colors.card_on_accent,
    "--d-card-line": d.colors.card_line,
    "--d-card": d.glass ? `color-mix(in srgb, ${d.colors.surface} 55%, transparent)` : d.colors.surface,
    "--d-bg-image": backgroundCss(d),
    "--d-font": fontStack(d.fonts.heading),
    "--d-body-font": fontStack(d.fonts.body),
    "--d-title-weight": String(d.heading.weight),
    "--d-head-case": CASE_CSS[d.heading.case],
    "--d-head-scale": String(d.heading.scale),
    "--d-head-track": `${d.heading.tracking}em`,
    "--d-head-style": d.heading.italic ? "italic" : "normal",
    "--d-size": `${d.base_size}px`,
    "--d-lh": String(d.line_height),
    "--r": `${d.radius}px`,
    "--d-bw": `${d.border.style === "none" ? 0 : d.border.width}px`,
    "--d-bs": d.border.style === "none" ? "solid" : d.border.style,
    "--d-shadow": SHADOW_CSS[d.shadow],
    "--d-tilt": `${d.tilt}deg`,
    "--d-cols": String(d.columns),
    "--d-grid-gap": `${d.gap}px`,
    "--d-maxw": WIDTH_PX[d.width],
    "--d-align": d.align,
  };
}

// Google Fonts stylesheet URLs for the design's fonts (empty when it uses fallbacks only).
export function fontUrls(d) {
  const names = [...new Set([d.fonts.heading.family, d.fonts.body.family].filter(Boolean))];
  const local = new Set(["Inter Tight", "JetBrains Mono", "Fraunces", "Georgia", "Impact", "Arial", "Helvetica", "Times New Roman", "Courier New", "Comic Sans MS", "Verdana", "Tahoma", "Trebuchet MS"]);
  // Two sheets per family: plain 400 always exists; a missing 700 only fails its own sheet.
  return names.filter((n) => !local.has(n)).flatMap((n) => {
    const fam = encodeURIComponent(n).replace(/%20/g, "+");
    return [`https://fonts.googleapis.com/css2?family=${fam}&display=swap`, `https://fonts.googleapis.com/css2?family=${fam}:wght@700&display=swap`];
  });
}

// Short words for what was applied, for the agent's report and the page's summary.
export function describeDesign(d) {
  const f = (x) => x.family || x.fallback;
  return `${d.vibe ? `“${d.vibe}”: ` : ""}${d.colors.text} on ${d.colors.bg}, accent ${d.colors.accent}, ${d.background.kind} background, ${f(d.fonts.heading)} / ${f(d.fonts.body)}, radius ${d.radius}px, ${d.shadow} shadow${d.effects.length ? `, ${d.effects.join(" + ")}` : ""}`;
}
