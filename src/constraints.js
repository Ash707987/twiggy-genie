import { db, getUser, readState, writeState } from "./store.js";
export const allergenAliases = {
  peanuts: "peanut",
  groundnut: "peanut",
  milk: "dairy",
  soya: "soy",
  eggs: "egg",
  prawn: "shellfish",
  prawns: "shellfish",
  "tree nuts": "tree_nut",
  "tree nut": "tree_nut",
  nuts: "tree_nut",
  almond: "tree_nut",
  almonds: "tree_nut",
  cashew: "tree_nut",
  cashews: "tree_nut",
  walnut: "tree_nut",
  walnuts: "tree_nut",
  shrimp: "shellfish",
  shrimps: "shellfish",
  wheat: "gluten",
  lactose: "dairy",
  groundnuts: "peanut",
};
export const normalize = (x) =>
  allergenAliases[x.trim().toLowerCase()] || x.trim().toLowerCase();
export async function effectiveProfile(id) {
  const p = (await getUser(id)).profile,
    c = await readState("constraints_state", id);
  return {
    ...p,
    budget: Math.min(p.budget, c.max_total ?? Infinity),
    allergens: [
      ...new Set(
        [...(p.allergens || []), ...(c.allergens || [])].map(normalize),
      ),
    ],
    request: c,
    additionalDiet: c.diet,
  };
}
export async function setConstraints(id, patch) {
  const current = await readState("constraints_state", id),
    next = { ...current, ...patch };
  if (patch.max_spice !== undefined && patch.min_spice === undefined)
    delete next.min_spice;
  if (patch.min_spice !== undefined && patch.max_spice === undefined)
    delete next.max_spice;
  next.allergens = [
    ...new Set(
      [...(current.allergens || []), ...(patch.allergens || [])].map(normalize),
    ),
  ];
  await writeState("constraints_state", id, next);
  await db
    .prepare("UPDATE carts SET version=version+1 WHERE user_id=?")
    .run(id);
  return next;
}
export function parseConstraints(text) {
  const s = text.toLowerCase(),
    c = {};
  const b =
    [
      ...s.matchAll(
        /(?:under|below|within|budget(?: of)?|up to|andar|less than)\s*(?:₹|rs\.?\s*)?(\d+)/g,
      ),
    ].find(
      (m) => !/^\s*(?:min|minute|mins)/.test(s.slice(m.index + m[0].length)),
    ) ||
    s.match(/(?:₹|rs\.?)\s*(\d+)/) ||
    s.match(/(\d+)\s*(?:rupees|ke andar)/);
  if (b) {
    c.max_total = Number(b[1]);
    c.strict_budget = /under|below|less than/.test(b[0]);
  }
  const t = s.match(/(?:in|within|under|arriv\w* in)\s*(\d+)\s*(?:min|minute)/);
  if (t) c.max_eta = Number(t[1]);
  const a = [];
  for (const [pattern, name] of [
    [
      /no peanuts?|without peanuts?|peanuts? nahi|allerg\w* to peanuts?/,
      "peanut",
    ],
    [/without dairy|no dairy|dairy free|without milk/, "dairy"],
    [/gluten[ -]free|no gluten/, "gluten"],
    [/allerg\w* to soy|no soy/, "soy"],
    [/no eggs?|allerg\w* to eggs?/, "egg"],
    [/no (?:tree )?nuts?|nut[ -]free|allerg\w* to (?:tree )?nuts?/, "tree_nut"],
    [
      /no shellfish|without shellfish|shellfish[ -]free|allerg\w* to (?:shellfish|prawns?|shrimp)/,
      "shellfish",
    ],
    [/allerg\w* to (?:dairy|milk|lactose)|dairy nahi|milk[ -]free/, "dairy"],
    [/allerg\w* to (?:gluten|wheat)|without (?:gluten|wheat)/, "gluten"],
    [/no soya|soy[ -]free|without soy/, "soy"],
  ])
    if (pattern.test(s)) a.push(name);
  if (/(?:no nuts|nut[ -]free|allerg\w* to nuts)/.test(s)) a.push("peanut");
  if (a.length) c.allergens = [...new Set(a)];
  if (/jain/.test(s)) c.diet = "jain";
  else if (/vegetarian|\bveg\b/.test(s) && !/non[ -]?veg/.test(s))
    c.diet = "veg";
  if (/less spicy|mild|kam (?:spicy|teekha)/.test(s)) c.max_spice = 2;
  else if (/spicy|teekha/.test(s)) c.min_spice = 4;
  return c;
}
export function constraintDish(d, r, p, eta) {
  const c = p.request || {};
  if (c.max_spice !== undefined && d.spice_level > c.max_spice) return false;
  if (c.min_spice !== undefined && d.spice_level < c.min_spice) return false;
  if (c.max_eta !== undefined && eta(d, r, p) > c.max_eta) return false;
  return true;
}
