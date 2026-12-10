// OneCamp's five table templates as the API lists them (business/Marketplace
// tableTemplates.go builtinTableTemplate): kind "table", by OneCamp, and a
// string payload that says how each looks and the tables it makes. One copy
// for the browser tests and the unit tests (app/app/templates, app/app/tables).

type Line = { name: string; description: string }

function builtin(n: number, name: string, description: string, hue: string, glyph: string, category: string, tables: Line[]) {
  return {
    id: `b5d0c000-0000-4000-8000-0000000001${String(n).padStart(2, "0")}`,
    kind: "table" as const,
    name,
    description,
    payload: JSON.stringify({ builtin: true, hue, glyph, category, tables }),
    created_by: "00000000-0000-0000-0000-000000000000",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    author_name: "OneCamp",
  }
}

export const BUILTIN_TABLE_TEMPLATES = [
  builtin(1, "CRM", "Deals on a pipeline, the companies they're with and the people you talk to.", "sky", "handshake", "Sales", [
    { name: "Deals", description: "Every deal, its stage, value and when it should close." },
    { name: "Companies", description: "Who you sell to, and what's open with each." },
    { name: "Contacts", description: "The people at each company." },
  ]),
  builtin(2, "Hiring", "Candidates on a pipeline, the roles they're for and their interviews.", "berry", "user-plus", "People", [
    { name: "Candidates", description: "Everyone who applied, and how far they've come." },
    { name: "Roles", description: "The roles you're hiring for, and how many are still open." },
    { name: "Interviews", description: "Who meets whom, when, and how it went." },
  ]),
  builtin(3, "Content calendar", "Posts on a calendar and a pipeline, grouped into campaigns.", "sun", "calendar", "Marketing", [
    { name: "Posts", description: "Each piece, where it goes out and when." },
    { name: "Campaigns", description: "What the posts add up to, and how many are out." },
  ]),
  builtin(4, "Stock", "Products and what's on hand, every delivery and sale, and who supplies them.", "moss", "package", "Operations", [
    { name: "Products", description: "What you keep, how many are on hand, and when to order more." },
    { name: "Movements", description: "Every delivery in and sale out, as a change in stock." },
    { name: "Suppliers", description: "Who you order from, and how long they take." },
  ]),
  builtin(5, "Budget", "Categories with a budget, every expense in them, and what's left.", "lake", "wallet", "Finance", [
    { name: "Categories", description: "What you plan to spend on each, what's spent and what's left." },
    { name: "Expenses", description: "Every expense, what it was for and how it was paid." },
  ]),
]

/** What each one says it makes, as the gallery's cards and its preview say it. */
export const MAKES = ["Makes Deals, Companies, Contacts", "Makes Candidates, Roles, Interviews", "Makes Posts, Campaigns", "Makes Products, Movements, Suppliers", "Makes Categories, Expenses"]
