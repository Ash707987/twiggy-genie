import { randomUUID } from "node:crypto";
import { simulateOrder } from "./simulator.js";
import { db, all, cart, saveCart, opaque } from "./store.js";
import {
  effectiveProfile,
  normalize,
  constraintDish,
  setConstraints,
} from "./constraints.js";
const centres = {
  Bengaluru: [12.9716, 77.5946],
  Mumbai: [19.076, 72.8777],
  Delhi: [28.6139, 77.209],
  Hyderabad: [17.385, 78.4867],
  Chennai: [13.0827, 80.2707],
  Pune: [18.5204, 73.8567],
};
const norm = normalize;
export function eligible(d, p) {
  const diets = [p.diet, p.additionalDiet].filter(Boolean);
  return (
    Array.isArray(d.allergens) &&
    !d.allergens.some((a) => (p.allergens || []).map(norm).includes(norm(a))) &&
    diets.every(
      (diet) =>
        (diet === "nonveg" ||
          (diet === "eggetarian"
            ? ["veg", "egg"].includes(d.veg_type)
            : d.veg_type === "veg")) &&
        (diet !== "jain" || d.jain_friendly),
    )
  );
}
export function eta(d, r, p) {
  const [lat, lng] = p.coordinates || centres[p.city] || [];
  if (lat === undefined) throw Error("ADDRESS_REQUIRED");
  const rad = (x) => (x * Math.PI) / 180;
  const a =
    Math.sin(rad(lat - r.lat) / 2) ** 2 +
    Math.cos(rad(lat)) *
      Math.cos(rad(r.lat)) *
      Math.sin(rad(lng - r.lng) / 2) ** 2;
  return (
    d.prep_minutes +
    Math.ceil(
      ((6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))) / 20) * 60,
    )
  );
}
const readOnly = new Set([
  "search_restaurants",
  "get_menu",
  "view_cart",
  "get_profile",
  "order_history",
]);
export async function execute(userId, name, args = {}) {
  return readOnly.has(name)
    ? executeInternal(userId, name, args)
    : db.transaction(() => executeInternal(userId, name, args));
}
async function executeInternal(userId, name, args = {}) {
  const p = await effectiveProfile(userId);
  const dishes = await all("dishes"),
    restaurants = await all("restaurants");
  const c = await cart(userId);
  const restaurant = (id) => restaurants.find((r) => r.id === id);
  const dish = (id) => {
    const d = dishes.find((x) => x.id === id);
    if (!d) throw Error("DISH_NOT_FOUND");
    return d;
  };
  function validate(items) {
    if (!items.length) throw Error("EMPTY_CART");
    const ids = new Set();
    let total = 0;
    for (const i of items) {
      const d = dish(i.dish_id),
        r = restaurant(d.restaurant_id);
      if (!Number.isInteger(i.quantity) || i.quantity < 1 || i.quantity > 99)
        throw Error("INVALID_QUANTITY");
      if (!eligible(d, p)) throw Error("DIET_OR_ALLERGEN_VIOLATION");
      if (!constraintDish(d, r, p, eta))
        throw Error("REQUEST_CONSTRAINT_VIOLATION");
      if (!r.is_open) throw Error("RESTAURANT_CLOSED");
      if (r.city !== p.city) throw Error("CITY_MISMATCH");
      ids.add(r.id);
      total += d.price * i.quantity;
    }
    if (ids.size > 1) throw Error("ONE_RESTAURANT_PER_CART");
    if (
      total > p.budget ||
      (p.request.strict_budget && total >= p.request.max_total)
    )
      throw Error("BUDGET_EXCEEDED");
    return total;
  }
  const view = () => ({
    version: c.version,
    items: c.items.map((i) => ({ ...i, ...dish(i.dish_id) })),
    total: c.items.reduce((s, i) => s + dish(i.dish_id).price * i.quantity, 0),
    currency: "INR",
    eta_minutes: c.items.length
      ? Math.max(
          ...c.items.map((i) => {
            const d = dish(i.dish_id);
            return eta(d, restaurant(d.restaurant_id), p);
          }),
        )
      : 0,
  });
  switch (name) {
    case "set_order_constraints":
      return { constraints: await setConstraints(userId, args) };
    case "get_profile":
      return { profile: p };
    case "order_history":
      return {
        orders: (
          await db
            .prepare(
              "SELECT id,data,created,cancelled FROM orders WHERE user_id=? ORDER BY created DESC LIMIT 20",
            )
            .all(userId)
        ).map((o) => ({
          order_id: o.id,
          created: o.created,
          cancelled: !!o.cancelled,
          ...JSON.parse(o.data),
        })),
      };
    case "search_restaurants":
      return {
        restaurants: restaurants
          .filter(
            (r) =>
              r.city === p.city &&
              r.is_open &&
              (!args.name ||
                r.name.toLowerCase().includes(args.name.toLowerCase())) &&
              (!args.cuisine ||
                r.cuisine.toLowerCase().includes(args.cuisine.toLowerCase())) &&
              r.rating >= (args.min_rating || 0) &&
              r.price_band <= (args.max_price_band || 4),
          )
          .filter((r) =>
            dishes.some(
              (d) =>
                d.restaurant_id === r.id &&
                eligible(d, p) &&
                constraintDish(d, r, p, eta) &&
                (!args.veg || d.veg_type === "veg") &&
                d.price <= Math.min(p.budget, args.max_price ?? Infinity) &&
                eta(d, r, p) <= (args.max_eta ?? Infinity),
            ),
          )
          .map(({ description, ...r }) => ({
            ...r,
            eta_minutes: Math.min(
              ...dishes
                .filter(
                  (d) =>
                    d.restaurant_id === r.id &&
                    eligible(d, p) &&
                    constraintDish(d, r, p, eta),
                )
                .map((d) => eta(d, r, p)),
            ),
          })),
      };
    case "get_menu": {
      const r = restaurant(args.restaurant_id);
      if (!r) throw Error("RESTAURANT_NOT_FOUND");
      if (!r.is_open) throw Error("RESTAURANT_CLOSED");
      if (r.city !== p.city) throw Error("CITY_MISMATCH");
      return {
        dishes: dishes
          .filter(
            (d) =>
              d.restaurant_id === r.id &&
              eligible(d, p) &&
              constraintDish(d, r, p, eta) &&
              d.price <= Math.min(p.budget, args.max_price ?? Infinity) &&
              eta(d, r, p) <= (args.max_eta ?? Infinity),
          )
          .map((d) => ({ ...d, eta_minutes: eta(d, r, p) })),
      };
    }
    case "replace_cart_item": {
      const items = c.items.map((i) =>
        i.dish_id === args.old_dish_id
          ? { dish_id: args.dish_id, quantity: args.quantity ?? i.quantity }
          : i,
      );
      if (!c.items.some((i) => i.dish_id === args.old_dish_id))
        throw Error("ITEM_NOT_IN_CART");
      validate(items);
      await saveCart(userId, items);
      return await execute(userId, "view_cart");
    }
    case "view_cart":
      return view();
    case "clear_cart":
      await saveCart(userId, []);
      return { cleared: true };
    case "add_to_cart":
    case "update_cart_item":
    case "remove_from_cart": {
      let items = c.items.map((i) => ({ ...i }));
      const i = items.find((x) => x.dish_id === args.dish_id);
      if (name === "remove_from_cart")
        items = items.filter((x) => x.dish_id !== args.dish_id);
      else if (i)
        i.quantity =
          name === "add_to_cart" ? i.quantity + args.quantity : args.quantity;
      else items.push({ dish_id: args.dish_id, quantity: args.quantity });
      if (items.length) validate(items);
      await saveCart(userId, items);
      return await execute(userId, "view_cart");
    }
    case "preview_order": {
      const total = validate(c.items);
      const id = opaque();
      await db
        .prepare("INSERT INTO confirmations VALUES(?,?,?,?,0)")
        .run(id, userId, c.version, Date.now() + 300000);
      return {
        ...view(),
        confirmation_id: id,
        expires_in_seconds: 300,
        requires_additional_approval: total > 2000,
      };
    }
    case "place_order": {
      try {
        const f = await db
          .prepare("SELECT * FROM confirmations WHERE id=? AND user_id=?")
          .get(args.confirmation_id, userId);
        if (
          !f ||
          f.consumed ||
          f.expires < Date.now() ||
          f.version !== c.version
        )
          throw Error("INVALID_CONFIRMATION");
        const total = validate(c.items);
        if (total > 2000 && !args.high_value_approved)
          throw Error("ADDITIONAL_APPROVAL_REQUIRED");
        const id = randomUUID();
        await db
          .prepare("INSERT INTO orders VALUES(?,?,?,?,0)")
          .run(id, userId, JSON.stringify(view()), Date.now());
        await db
          .prepare("UPDATE confirmations SET consumed=1 WHERE id=?")
          .run(f.id);
        await saveCart(userId, []);
        await db
          .prepare("DELETE FROM constraints_state WHERE user_id=?")
          .run(userId);
        return { order_id: id, status: "PLACED" };
      } catch (e) {
        throw e;
      }
    }
    case "track_order":
    case "cancel_order": {
      const o = await db
        .prepare("SELECT * FROM orders WHERE id=? AND user_id=?")
        .get(args.order_id, userId);
      if (!o) throw Error("ORDER_NOT_FOUND");
      const status = await simulateOrder(o);
      if (name === "cancel_order") {
        if (!["PLACED", "ACCEPTED"].includes(status))
          throw Error("CANNOT_CANCEL");
        await db.prepare("UPDATE orders SET cancelled=1 WHERE id=?").run(o.id);
        await simulateOrder({ ...o, cancelled: 1 });
        return { order_id: o.id, status: "CANCELLED" };
      }
      return {
        order_id: o.id,
        status,
        ...JSON.parse(o.data),
        events: await db
          .prepare(
            "SELECT status,occurred FROM order_events WHERE order_id=? ORDER BY occurred",
          )
          .all(o.id),
      };
    }
    default:
      throw Error("UNKNOWN_TOOL");
  }
}
