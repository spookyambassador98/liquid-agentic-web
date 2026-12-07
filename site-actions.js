// Registers Liquid's page operations with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
//
// Every action wraps a method on App.page, the page object js/app.js exports, so the
// page's own controls and the agents share one set of rules. All four are undoable
// (reset_page restores the original), so none needs a confirmation dialog. Nothing on
// this page can be submitted, paid or sent anywhere.
import { App, LENS_OPTIONS } from "./js/app.js";
import { BLOCK_TYPES, LAYOUTS, TONES, LOOKS, SIZES, MAX_BLOCKS } from "./js/composition.js";
import { BACKGROUNDS, SHADOWS, BORDER_STYLES, EFFECTS, CASES, WIDTHS, FALLBACKS } from "./js/design.js";

// The open page can change (Liquid's browser), so section ids are checked when a tool
// runs, not fixed in the schema.
const SECTION_ID = { type: "string", maxLength: 24, description: "Section id from website_read_page." };
const MAX_SECTIONS = 12;

class SiteActions {
  static registerActions(actions) {
    actions.register(SiteActions.readPage());
    actions.register(SiteActions.applyLens());
    actions.register(SiteActions.rewriteSections());
    actions.register(SiteActions.composePage());
    actions.register(SiteActions.resetPage());
  }

  static readPage() {
    return {
      name: "read_page",
      description: "Read the civic page: every section's id, original title and text, its locked_facts (numbers a rewrite must keep), what it shows now, the current lens, the lens options, and the visitor's browser signals (languages, reduced motion, contrast, screen width, touch, local time). Call it first in every turn that changes the page.",
      effect: "read",
      inputSchema: { type: "object", additionalProperties: false, properties: { outline: { type: "boolean", description: "true: section titles and fact counts only, no text. For planning." } } },
      execute: (args) => App.page.getState({ outline: Boolean(args?.outline) }),
    };
  }

  static applyLens() {
    const props = {
      reader: { type: "string", maxLength: 60, description: "Short label of who the page is shaped for, in the visitor's language, e.g. \"78, low vision\". Shown on the page." },
      lang: { type: "string", maxLength: 12, description: "Language code of the text the visitor will read, e.g. en, uk, ar. Sets reading direction." },
      order: { type: "array", items: SECTION_ID, maxItems: MAX_SECTIONS, description: "Section ids, most useful first for this visitor. Unlisted sections follow." },
      collapse: { type: "array", items: SECTION_ID, maxItems: MAX_SECTIONS, description: "Sections to fold away (still one tap to open). Never fold what this visitor needs." },
      highlight: { type: "array", items: SECTION_ID, maxItems: 3, description: "Up to 3 sections to emphasize." },
      steps: { type: "boolean", description: "Show sections as a numbered path of steps." },
    };
    for (const [key, values] of Object.entries(LENS_OPTIONS)) {
      props[key] = { type: "string", enum: values, description: LENS_HELP[key] };
    }
    props.accent = { type: "string", maxLength: 7, description: "Optional accent color as #rrggbb; empty string removes it. It must stand out on the palette's background." };
    return {
      name: "apply_lens",
      description: "Reshape the page's layout and typography for this visitor: size, spacing, contrast, motion, font, palette, language direction, section order, folds and highlights. Only the fields given change. Undoable. Returns the new lens or ok false with a reason.",
      effect: "write",
      inputSchema: { type: "object", additionalProperties: false, properties: props },
      execute: (args) => (App.page.live ? App.page.live.playLens(args) : App.page.applyLens(args)),
    };
  }

  static rewriteSections() {
    return {
      name: "rewrite_sections",
      description: "Replace the words of one or more sections, e.g. in plain language or in another language. The fact lock refuses any section whose rewrite drops or changes a number from the original (amounts, dates, hours, phone numbers, limits): keep each one, in digits. Returns accepted ids and refused ones with the missing numbers; resend only the refused ones, fixed. Undoable.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["sections"],
        properties: {
          headline: { type: "string", maxLength: 120, description: "Optional page title in the same words and language." },
          sections: {
            type: "array",
            minItems: 1,
            maxItems: MAX_SECTIONS,
            items: {
              type: "object",
              additionalProperties: false,
              required: ["id", "title", "text"],
              properties: {
                id: SECTION_ID,
                title: { type: "string", minLength: 1, maxLength: 120, description: "New section title." },
                text: { type: "string", minLength: 1, maxLength: 2400, description: "New text. Plain text; start lines with \"- \" for bullets or \"1. \" for steps." },
              },
            },
          },
        },
      },
      execute: (args) => (App.page.live ? App.page.live.playRewrite(args) : App.page.rewriteSections(args)),
    };
  }

  // The architect's tool: a whole new page from the block kit. One flat block schema keeps
  // it short for small models; composition.js checks each type's fields and its facts.
  static composePage() {
    // Accessibility settings stay as named choices; the look itself is in design.
    const style = {
      type: "object",
      additionalProperties: false,
      properties: { lang: { type: "string", maxLength: 12, description: "Language code of the reader, e.g. en, uk, ar." } },
    };
    for (const [key, values] of Object.entries(LENS_OPTIONS)) {
      if (key !== "palette" && key !== "font") style.properties[key] = { type: "string", enum: values, description: LENS_HELP[key] };
    }
    const s = (d, max = 400) => ({ type: "string", maxLength: max, description: d });
    const block = {
      type: "object",
      required: ["type"],
      properties: {
        type: { type: "string", enum: BLOCK_TYPES, description: BLOCK_HELP },
        size: { type: "string", enum: SIZES, description: "Width in the bento layout: s third, m half, l full." },
        title: s("Heading of the block, in the reader's language.", 120),
        text: s("answer, countdown, contact, callout, partner_note: a short text."),
        big: s("answer: the one figure to show huge, e.g. \"$640\".", 24),
        questions: { type: "array", maxItems: 4, items: { type: "string", maxLength: 160 }, description: "checker: yes/no questions; yes to all means eligible." },
        yes_title: s("checker: headline when every answer is yes.", 120),
        yes_text: s("checker: what to do when eligible."),
        no_text: s("checker: what to do otherwise, e.g. call to check."),
        bonus_question: s("checker: an extra yes/no question for a higher amount.", 160),
        bonus_text: s("checker: the result when the bonus answer is yes.", 300),
        label: s("lookup: what the reader picks, e.g. \"People in your home\".", 120),
        options: { type: "array", maxItems: 8, items: { type: "object", additionalProperties: false, required: ["label", "value"], properties: { label: s("Choice.", 40), value: s("The answer shown big for it.", 40) } }, description: "lookup: 2 to 8 choices." },
        items: { type: "array", maxItems: 9, items: { type: "object", additionalProperties: false, required: ["title"], properties: { title: s("Title.", 100), text: s("Detail.", 300) } }, description: "steps: 2 to 7 steps in order, not numbered. cards: 2 to 9 items." },
        date: s("countdown: a deadline the page states, YYYY-MM-DD.", 10),
        time: s("countdown: HH:MM, if the page gives one.", 5),
        phone: s("contact: the page's phone number.", 30),
        hours: s("contact: opening hours.", 120),
        place: s("contact: the office address.", 160),
        tone: { type: "string", enum: TONES, description: "callout: urgent for emergencies." },
        partner: s("partner_note: the partner site's name, as you called it.", 60),
        ids: { type: "array", maxItems: MAX_SECTIONS, items: SECTION_ID, description: "sections: page sections to show here, in the writer's words." },
        by: s("quote: who said it, as the page names them.", 80),
        image: { type: "integer", minimum: 0, maximum: 7, description: "image: index of a picture from read_page images." },
        link_ids: { type: "array", maxItems: 12, items: { type: "integer", minimum: 0, maximum: 39 }, description: "links: indexes from read_page links, for buttons that open those pages here." },
        look: { type: "string", enum: LOOKS, description: "sections: cards, accordion (folded) or plain." },
      },
    };
    return {
      name: "compose_page",
      description: "Rebuild the whole page for this reader from a kit of working blocks, with a layout and a design you invent. The fact lock refuses any block with a number the published page does not state; sections no block shows are kept at the end. Undo with reset_page.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["layout", "blocks"],
        properties: {
          reader: s("Short label of who the page is built for, in their language, e.g. \"78, low vision\".", 60),
          headline: s("New page title in the reader's language.", 120),
          layout: { type: "string", enum: LAYOUTS, description: "story: one column. bento: a grid to scan. wizard: one block at a time. split: first block pinned beside the rest. masonry: staggered columns." },
          style,
          design: SiteActions.designSchema(),
          blocks: { type: "array", minItems: 2, maxItems: MAX_BLOCKS, items: block, description: "Most useful first. Each block uses only the fields of its type." },
        },
      },
      execute: (args) => (App.page.live ? App.page.live.playCompose(args) : App.page.compose(args)),
    };
  }

  // Design tokens the architect invents from the visitor's words. No themes: every field
  // is a raw value (hex colours, any Google Fonts family, numbers), clamped by design.js.
  static designSchema() {
    const c = (d) => ({ type: "string", maxLength: 7, description: d });
    const f = (d) => ({
      type: "object", additionalProperties: false,
      properties: { family: { type: "string", maxLength: 40, description: d }, fallback: { type: "string", enum: Object.keys(FALLBACKS) } },
    });
    const n = (min, max, d) => ({ type: "number", minimum: min, maximum: max, description: d });
    return {
      type: "object",
      additionalProperties: false,
      description: "Your own design for this visitor. Invent it from their words; there are no themes to pick.",
      properties: {
        vibe: { type: "string", maxLength: 80, description: "Your name for the look, in the reader's language." },
        colors: {
          type: "object", additionalProperties: false,
          description: "Hex colours. Text, muted and accent are nudged until readable on bg.",
          properties: { bg: c("Page background."), surface: c("Card background."), text: c("Body text."), muted: c("Secondary text."), accent: c("Buttons, big numbers, links."), accent2: c("Second accent for gradients and patterns.") },
        },
        background: {
          type: "object", additionalProperties: false,
          properties: { kind: { type: "string", enum: BACKGROUNDS }, angle: n(0, 360, "Degrees, for linear, conic and stripes."), color: c("Pattern colour.") },
        },
        heading_font: f("Any Google Fonts family, e.g. Press Start 2P, Playfair Display, Comic Neue, Bebas Neue, VT323, Caveat."),
        body_font: f("Any Google Fonts family for body text; keep it readable."),
        heading: {
          type: "object", additionalProperties: false,
          properties: { weight: n(100, 900, ""), case: { type: "string", enum: CASES }, scale: n(0.7, 2.2, "Heading size multiplier."), tracking: n(-0.08, 0.4, "Letter spacing, em."), italic: { type: "boolean" }, gradient: { type: "boolean" } },
        },
        base_size: n(13, 32, "Body text px."),
        line_height: n(1.1, 2.2, ""),
        radius: n(0, 48, "Corner radius px: 0 sharp, 40 pill."),
        border: { type: "object", additionalProperties: false, properties: { width: n(0, 8, "px"), style: { type: "string", enum: BORDER_STYLES } } },
        shadow: { type: "string", enum: SHADOWS },
        glass: { type: "boolean", description: "Frosted see-through cards." },
        tilt: n(-3, 3, "Cards lean alternately, degrees."),
        effects: { type: "array", maxItems: 4, items: { type: "string", enum: EFFECTS }, description: "Motion and texture; skipped when the reader needs reduced motion." },
        ornament: { type: "string", maxLength: 8, description: "Symbols or emoji to decorate labels, e.g. ★ or ▶▶." },
        marquee: { type: "string", maxLength: 140, description: "Optional scrolling line at the top, in the reader's language; fact-locked." },
        columns: n(1, 4, "Columns for bento and masonry."),
        gap: n(0, 64, "Space between cards, px."),
        width: { type: "string", enum: WIDTHS },
        align: { type: "string", enum: ["left", "center"] },
      },
    };
  }

  static resetPage() {
    return {
      name: "reset_page",
      description: "Put the page back exactly as published: original words, order and typography. Call it only when the visitor asks to see the original.",
      effect: "write",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.reset(),
    };
  }
}

const BLOCK_HELP = "cards: a grid of short items (features, options, facts). quote: words the page says, with who said them. image: a picture from the page. links: buttons to the page's own links, which open here. answer: one huge figure and what it means. checker: yes/no questions that end in eligible or not. lookup: pick an option, see its value (e.g. income limit per household size). steps: a path to tick off. countdown: days left to a deadline, with add-to-calendar. contact: a big call button with hours and place. callout: a warning or reassurance. partner_note: what a partner site's agent answered you in this run. sections: the page's own sections, in the writer's words.";

const LENS_HELP = {
  type_scale: "Text size. large or xlarge for low vision or older readers.",
  density: "Spacing. airy helps low vision, dyslexia and stress; dense fits experts.",
  contrast: "high for low vision or bright light.",
  motion: "reduced for vestibular or attention needs, or when the browser asks for it.",
  font: "serif, sans, readable (extra spacing for dyslexia) or mono.",
  palette: "Color mood of the published page's lens.",
};

export const registerActions = SiteActions.registerActions;
