// Registers Liquid's page operations with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
//
// Every action wraps a method on App.page, the page object js/app.js exports, so the
// page's own controls and the agents share one set of rules. All four are undoable
// (reset_page restores the original), so none needs a confirmation dialog. Nothing on
// this page can be submitted, paid or sent anywhere.
import { App, LENS_OPTIONS } from "./js/app.js";
import { BLOCK_TYPES, LAYOUTS, SHAPES, TONES, LOOKS, SIZES, MAX_BLOCKS } from "./js/composition.js";

const SECTION_IDS = App.sectionIds();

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
      order: { type: "array", items: { type: "string", enum: SECTION_IDS }, maxItems: SECTION_IDS.length, description: "Section ids, most useful first for this visitor. Unlisted sections follow." },
      collapse: { type: "array", items: { type: "string", enum: SECTION_IDS }, maxItems: SECTION_IDS.length - 1, description: "Sections to fold away (still one tap to open). Never fold what this visitor needs." },
      highlight: { type: "array", items: { type: "string", enum: SECTION_IDS }, maxItems: 3, description: "Up to 3 sections to emphasize." },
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
            maxItems: SECTION_IDS.length,
            items: {
              type: "object",
              additionalProperties: false,
              required: ["id", "title", "text"],
              properties: {
                id: { type: "string", enum: SECTION_IDS, description: "Section id from website_read_page." },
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
    const style = {
      type: "object",
      additionalProperties: false,
      properties: {
        lang: { type: "string", maxLength: 12, description: "Language code of the reader, e.g. en, uk, ar." },
        shape: { type: "string", enum: SHAPES, description: "round is soft and friendly; square is crisp and formal." },
        accent: { type: "string", maxLength: 7, description: "Optional accent color as #rrggbb for buttons, big numbers and highlights, e.g. #00f0ff for a cyberpunk page. It must stand out on the palette's background." },
      },
    };
    for (const [key, values] of Object.entries(LENS_OPTIONS)) style.properties[key] = { type: "string", enum: values, description: LENS_HELP[key] };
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
        items: { type: "array", maxItems: 7, items: { type: "object", additionalProperties: false, required: ["title"], properties: { title: s("Step.", 100), text: s("Detail.", 300) } }, description: "steps: 2 to 7 steps, in order. Do not number them." },
        date: s("countdown: a deadline the page states, YYYY-MM-DD.", 10),
        time: s("countdown: HH:MM, if the page gives one.", 5),
        phone: s("contact: the page's phone number.", 30),
        hours: s("contact: opening hours.", 120),
        place: s("contact: the office address.", 160),
        tone: { type: "string", enum: TONES, description: "callout: urgent for emergencies." },
        partner: s("partner_note: the partner site's name, as you called it.", 60),
        ids: { type: "array", maxItems: SECTION_IDS.length, items: { type: "string", enum: SECTION_IDS }, description: "sections: page sections to show here, in the writer's words." },
        look: { type: "string", enum: LOOKS, description: "sections: cards, accordion (folded) or plain." },
      },
    };
    return {
      name: "compose_page",
      description: "Rebuild the whole page for this reader from a kit of working blocks, with its own layout and style. The fact lock refuses any block with a number the published page does not state; sections no block shows are kept at the end. Undo with reset_page.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["layout", "blocks"],
        properties: {
          reader: s("Short label of who the page is built for, in their language, e.g. \"78, low vision\".", 60),
          headline: s("New page title in the reader's language.", 120),
          layout: { type: "string", enum: LAYOUTS, description: "story: one calm column. bento: a grid of cards to scan. wizard: one block at a time, for stress, phones or low confidence." },
          style,
          blocks: { type: "array", minItems: 2, maxItems: MAX_BLOCKS, items: block, description: "Most useful first. Each block uses only the fields of its type." },
        },
      },
      execute: (args) => (App.page.live ? App.page.live.playCompose(args) : App.page.compose(args)),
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

const BLOCK_HELP = "answer: one huge figure and what it means. checker: yes/no questions that end in eligible or not. lookup: pick an option, see its value (e.g. income limit per household size). steps: a path to tick off. countdown: days left to a deadline, with add-to-calendar. contact: a big call button with hours and place. callout: a warning or reassurance. partner_note: what a partner site's agent answered you in this run. sections: the page's own sections, in the writer's words.";

const LENS_HELP = {
  type_scale: "Text size. large or xlarge for low vision or older readers.",
  density: "Spacing. airy helps low vision, dyslexia and stress; dense fits experts.",
  contrast: "high for low vision or bright light.",
  motion: "reduced for vestibular or attention needs, or when the browser asks for it.",
  font: "serif is the published look; sans is plainer; readable adds letter and line spacing for dyslexia; mono is techy.",
  palette: "Color mood. Light: ink (the published look), paper (calm), ember (warm), tide (cool), moss (soft), candy (playful pink). Dark: neon (cyberpunk, magenta on near-black), noir (black and lime), royal (night blue and gold).",
};

export const registerActions = SiteActions.registerActions;
