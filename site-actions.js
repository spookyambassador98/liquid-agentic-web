// Registers Liquid's page operations with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
//
// Every action wraps a method on App.page, the page object js/app.js exports, so the
// page's own controls and the agents share one set of rules. All four are undoable
// (reset_page restores the original), so none needs a confirmation dialog. Nothing on
// this page can be submitted, paid or sent anywhere.
import { App, LENS_OPTIONS } from "./js/app.js";

const SECTION_IDS = App.sectionIds();

class SiteActions {
  static registerActions(actions) {
    actions.register(SiteActions.readPage());
    actions.register(SiteActions.applyLens());
    actions.register(SiteActions.rewriteSections());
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

const LENS_HELP = {
  type_scale: "Text size. large or xlarge for low vision or older readers.",
  density: "Spacing. airy helps low vision, dyslexia and stress; dense fits experts.",
  contrast: "high for low vision or bright light.",
  motion: "reduced for vestibular or attention needs, or when the browser asks for it.",
  font: "serif is the published look; sans is plainer; readable adds letter and line spacing for dyslexia.",
  palette: "Color mood. paper is calm and high-legibility; ember is warm; tide is cool; moss is soft; ink is the default.",
};

export const registerActions = SiteActions.registerActions;
