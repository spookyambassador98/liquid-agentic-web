// The civic page Liquid reshapes. This is the single source of truth: the page renders
// from it, and the agents read it through website_read_page. Marrow Point is the made-up
// town of the agentic-web examples; this program and its numbers are fictional.

export const PAGE = {
  agency: "City of Marrow Point · Department of Community Services",
  title: "Winter Heat Relief Program 2026–27",
  updated: "2026-11-30",
  sections: [
    {
      id: "overview",
      title: "Program overview",
      text: "The Winter Heat Relief Program (WHRP) provides a one-time payment toward residential heating costs for eligible households in Marrow Point during the 2026–27 heating season, which runs from 1 December 2026 to 31 March 2027. Payments are issued directly to the household's heating provider and are not considered taxable income. Households that received a payment in the 2025–26 season must submit a new application.",
    },
    {
      id: "eligibility",
      title: "Who is eligible",
      text: "A household is eligible if (a) at least one member has lived at an address within Marrow Point city limits for 6 months or more before the date of application; (b) the household is responsible for heating costs, either as the account holder or as a tenant whose lease includes heat; and (c) total gross monthly household income does not exceed the limit for its size: 1 person $2,430; 2 people $3,178; 3 people $3,926; 4 people $4,674; for each additional person add $748. Immigration status is not a factor in eligibility and is not recorded.",
    },
    {
      id: "amounts",
      title: "How much you can receive",
      text: "The standard payment is $420. A priority payment of $640 applies when the household includes a person aged 65 or older, a person with a disability, or a child under 6. Households that have received a written shut-off notice dated within the last 14 days may also apply for an emergency crisis grant of up to $1,200, which is decided separately and may be combined with either payment.",
    },
    {
      id: "documents",
      title: "Documents you will need",
      text: "Please prepare: (1) a photo ID for the applicant, of any country, including an expired one; (2) proof of a Marrow Point address, such as a lease, a utility bill or a letter from a shelter; (3) proof of all household income received in the last 30 days, or a signed self-declaration if you have no income; (4) your most recent heating bill or, for tenants whose heat is included, the page of the lease that says so. Copies and phone photos are accepted.",
    },
    {
      id: "apply",
      title: "How to apply",
      text: "Apply online through the City portal at any time. You can also apply by phone at 555-0142, Monday to Friday from 8:30 to 17:00, or in person at City Hall, Room 114, 22 Harbor Street, during the same hours. A household may submit only one application per season. Free help with the application is available in 14 languages by phone or in person; deaf and hard-of-hearing callers can use relay service 711.",
    },
    {
      id: "deadline",
      title: "Deadlines and decisions",
      text: "Applications close on 31 March 2027 at 17:00. Most applications are decided within 15 working days of receiving all documents. Emergency crisis grant requests are decided within 48 hours. You will receive the decision by letter and, if you provided one, by text message.",
    },
    {
      id: "after",
      title: "After a decision",
      text: "If approved, the payment is sent to your heating provider within 10 working days, and the credit appears on your next bill. If your application is refused, the letter explains why. You can appeal within 30 days of the date on the letter by phone, in writing or in person; you may bring a friend, relative or advocate to help.",
    },
  ],
};

// Numbers are what a rewrite must never lose or change: amounts, dates, hours, phone
// numbers, limits. Every number in the original section is locked. A rewrite may say
// them in any language or order, but must still contain each one (digits only, so
// "$2,430", "2 430" and "2430" match, and Arabic-Indic digits count as their Latin ones).
const DIGIT_MAP = { "٠": "0", "١": "1", "٢": "2", "٣": "3", "٤": "4", "٥": "5", "٦": "6", "٧": "7", "٨": "8", "٩": "9",
  "۰": "0", "۱": "1", "۲": "2", "۳": "3", "۴": "4", "۵": "5", "۶": "6", "۷": "7", "۸": "8", "۹": "9" };

export function normalizeDigits(text) {
  return String(text).replace(/[٠-٩۰-۹]/g, (d) => DIGIT_MAP[d]);
}

// "2,430" and "2 430" are one number; "8:30" and "17:00" are kept as times.
export function numberTokens(text) {
  const source = normalizeDigits(text)
    .replace(/(\d)[,   ](?=\d{3}\b)/g, "$1")
    .replace(/(\d)\.(?=\d{3}\b)/g, "$1");
  const tokens = source.match(/\d+(?::\d{2})?/g) || [];
  return tokens.map((t) => t.replace(/^0+(?=\d)/, ""));
}

export function lockedFacts(text) {
  // List markers such as "(1)" are layout, not facts.
  return [...new Set(numberTokens(String(text).replace(/\(\d\)/g, " ")))];
}

// The facts of `original` that `rewrite` dropped. A time like 17:00 also matches "17".
export function missingFacts(original, rewrite) {
  const have = new Set(numberTokens(rewrite));
  const haveHours = new Set([...have].map((t) => t.split(":")[0]));
  return lockedFacts(original).filter((fact) => {
    if (have.has(fact)) return false;
    if (fact.includes(":")) {
      const [h, m] = fact.split(":");
      if (have.has(h) && have.has(m)) return false;
      const h12 = String(Number(h) % 12 || 12);
      if (have.has(fact) || have.has(`${h12}:${m}`)) return false;
      return !(m === "00" && (haveHours.has(h) || haveHours.has(h12)));
    }
    return true;
  });
}
