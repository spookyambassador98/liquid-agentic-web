// Illustrations for the scroll story: one section of the page, rebuilt as five different
// sites for five readers (kind = the layout the architect picked).
// Each keeps all six locked numbers of the original (420, 640, 65, 6, 14, 1,200);
// tests/fact-lock.test.mjs checks that.
import { PAGE } from "./content.js";

const original = PAGE.sections.find((s) => s.id === "amounts");

export const MORPHS = [
  {
    tag: "As published",
    kind: "doc",
    site: "One long page",
    title: original.title,
    text: original.text,
    style: { bg: "#f4f1ea", fg: "#16161c", font: "var(--serif)", size: 19, lh: 1.6, titleSize: 34, dir: "ltr", lang: "en", accent: "#4b3cff" },
  },
  {
    tag: "For: 78, eyesight fading",
    kind: "story",
    site: "Story · huge type",
    call: "Call 555-0142",
    title: "How much money you can get",
    text: "Most homes get $420.\nYou get $640 if someone in your home is 65 or older, has a disability, or is a child under 6.\nDid you get a letter in the last 14 days saying your heat will be cut off? Then you can also ask for up to $1,200 more.",
    style: { bg: "#000000", fg: "#ffffff", font: "var(--sans)", size: 30, lh: 1.5, titleSize: 44, dir: "ltr", lang: "en", accent: "#ffe14d" },
  },
  {
    tag: "Для: щойно з Києва",
    kind: "wizard",
    site: "Wizard",
    step: "Крок 1 з 3",
    yes: "Так", no: "Ні",
    title: "Скільки грошей ви можете отримати",
    text: "Звичайна виплата: $420.\nПідвищена виплата: $640, якщо у вашій родині є людина віком 65 років і старше, людина з інвалідністю або дитина до 6 років.\nЯкщо за останні 14 днів ви отримали лист про відключення опалення, можна також попросити екстрену допомогу до $1,200. Її дають разом з будь-якою виплатою.",
    style: { bg: "#eaf3f7", fg: "#0b2230", font: "var(--sans)", size: 21, lh: 1.65, titleSize: 36, dir: "ltr", lang: "uk", accent: "#0f6fa8" },
  },
  {
    tag: "For: 2 minutes, phone",
    kind: "bento",
    site: "Bento · tap to act",
    call: "Call now",
    title: "What you get",
    text: "1. $420 for most homes.\n2. $640 if: age 65+, a disability, or a child under 6.\n3. Shut-off letter in the last 14 days? Ask for up to $1,200 extra.",
    style: { bg: "#d4ff3a", fg: "#0a0a0a", font: "var(--sans)", size: 26, lh: 1.45, titleSize: 48, dir: "ltr", lang: "en", accent: "#0a0a0a" },
  },
  {
    tag: "لقارئ العربية",
    kind: "alert",
    site: "Alert",
    alert: "عاجل · إشعار قطع التدفئة؟",
    call: "اتصل الآن",
    title: "كم يمكنك أن تحصل",
    text: "الدفعة العادية 420 دولارًا.\nالدفعة ذات الأولوية 640 دولارًا إذا كان في الأسرة شخص عمره 65 عامًا أو أكثر، أو شخص من ذوي الإعاقة، أو طفل دون 6 سنوات.\nإذا وصلك إشعار مكتوب بقطع التدفئة خلال آخر 14 يومًا، يمكنك أيضًا طلب منحة طوارئ تصل إلى 1,200 دولار.",
    style: { bg: "#fff4ea", fg: "#2a1309", font: "\"Segoe UI\", \"Noto Sans Arabic\", \"Geeza Pro\", Tahoma, sans-serif", size: 24, lh: 1.8, titleSize: 40, dir: "rtl", lang: "ar", accent: "#e24a12" },
  },
];
