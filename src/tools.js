import { z } from "zod";
const id = z.string().min(1).max(100),
  quantity = z.number().int().min(1).max(99);
export const constraintsSchema = {
  max_total: z.number().positive().max(100000).optional(),
  strict_budget: z.boolean().optional(),
  max_eta: z.number().positive().max(1000).optional(),
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).optional(),
  allergens: z.array(z.string().max(50)).max(30).optional(),
  min_spice: z.number().int().min(0).max(5).optional(),
  max_spice: z.number().int().min(0).max(5).optional(),
};
export const tools = {
  search_restaurants: {
    name: z.string().max(100).optional(),
    cuisine: z.string().max(100).optional(),
    veg: z.boolean().optional(),
    max_price: z.number().positive().optional(),
    max_price_band: z.number().int().min(1).max(4).optional(),
    min_rating: z.number().min(0).max(5).optional(),
    max_eta: z.number().positive().optional(),
  },
  get_menu: {
    restaurant_id: id,
    max_price: z.number().positive().optional(),
    max_eta: z.number().positive().optional(),
  },
  add_to_cart: { dish_id: id, quantity },
  update_cart_item: { dish_id: id, quantity },
  replace_cart_item: {
    old_dish_id: id,
    dish_id: id,
    quantity: quantity.optional(),
  },
  remove_from_cart: { dish_id: id },
  clear_cart: {},
  view_cart: {},
  preview_order: {},
  place_order: {
    confirmation_id: id,
    high_value_approved: z.boolean().optional(),
  },
  track_order: { order_id: id },
  cancel_order: { order_id: id },
  set_order_constraints: constraintsSchema,
  get_profile: {},
  order_history: {},
};
const item = z
  .object({ dish_id: id, quantity, price: z.number(), name: z.string() })
  .passthrough();
const cart = z.object({
  version: z.number().int(),
  items: z.array(item),
  total: z.number(),
  currency: z.literal("INR"),
  eta_minutes: z.number(),
});
const dish = z.object({
  id,
  restaurant_id: id,
  name: z.string(),
  veg_type: z.enum(["veg", "egg", "nonveg"]),
  jain_friendly: z.boolean(),
  allergens: z.array(z.string()),
  price: z.number(),
  prep_minutes: z.number(),
  spice_level: z.number(),
  rating: z.number(),
  eta_minutes: z.number(),
});
const restaurant = z
  .object({
    id,
    name: z.string(),
    city: z.string(),
    cuisine: z.string(),
    rating: z.number(),
    is_open: z.boolean(),
    eta_minutes: z.number(),
  })
  .passthrough();
export const outputs = {
  search_restaurants: z.object({ restaurants: z.array(restaurant) }),
  get_menu: z.object({ dishes: z.array(dish) }),
  add_to_cart: cart,
  update_cart_item: cart,
  replace_cart_item: cart,
  remove_from_cart: cart,
  view_cart: cart,
  clear_cart: z.object({ cleared: z.boolean() }),
  preview_order: cart.extend({
    confirmation_id: id,
    expires_in_seconds: z.number(),
    requires_additional_approval: z.boolean(),
  }),
  place_order: z.object({ order_id: id, status: z.literal("PLACED") }),
  track_order: cart.extend({
    order_id: id,
    events: z.array(z.object({ status: z.string(), occurred: z.number() })),
    status: z.enum([
      "PLACED",
      "ACCEPTED",
      "PREPARING",
      "OUT_FOR_DELIVERY",
      "DELIVERED",
      "CANCELLED",
    ]),
  }),
  cancel_order: z.object({ order_id: id, status: z.literal("CANCELLED") }),
  set_order_constraints: z.object({ constraints: z.object(constraintsSchema) }),
  get_profile: z.object({
    profile: z
      .object({
        diet: z.string(),
        allergens: z.array(z.string()),
        city: z.string(),
        budget: z.number(),
      })
      .passthrough(),
  }),
  order_history: z.object({
    orders: z.array(
      cart.extend({
        order_id: id,
        created: z.number(),
        cancelled: z.boolean(),
      }),
    ),
  }),
};
