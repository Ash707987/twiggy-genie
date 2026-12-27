import { z } from "zod";
import { execute } from "./commerce.js";
import { tools } from "./tools.js";
export function registerRest(app, auth) {
  const register = (method, path, tool, args) =>
    app[method](path, auth, async (req, res, next) => {
      try {
        res.json(
          await execute(
            req.userId,
            tool,
            z.object(tools[tool]).strict().parse(args(req)),
          ),
        );
      } catch (e) {
        next(e);
      }
    });
  const query = (req) =>
    Object.fromEntries(
      Object.entries(req.query).map(([k, v]) => [
        k,
        ["max_price", "max_eta", "max_price_band", "min_rating"].includes(k)
          ? Number(v)
          : k === "veg"
            ? v === "true"
            : v,
      ]),
    );
  register("get", "/api/restaurants", "search_restaurants", query);
  register("get", "/api/restaurants/:id/menu", "get_menu", (r) => ({
    ...query(r),
    restaurant_id: r.params.id,
  }));
  register("get", "/api/cart", "view_cart", () => ({}));
  register("post", "/api/cart/items", "add_to_cart", (r) => r.body);
  register("patch", "/api/cart/items/:id", "update_cart_item", (r) => ({
    ...r.body,
    dish_id: r.params.id,
  }));
  register("delete", "/api/cart/items/:id", "remove_from_cart", (r) => ({
    dish_id: r.params.id,
  }));
  register("delete", "/api/cart", "clear_cart", () => ({}));
  register("post", "/api/orders/preview", "preview_order", () => ({}));
  register("post", "/api/orders", "place_order", (r) => r.body);
  register("get", "/api/orders/:id", "track_order", (r) => ({
    order_id: r.params.id,
  }));
  register("post", "/api/orders/:id/cancel", "cancel_order", (r) => ({
    order_id: r.params.id,
  }));
}
