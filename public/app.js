let token = sessionStorage.getItem("token"),
  confirmation = null,
  order = null;
const $ = (s) => document.querySelector(s);
const text = (tag, value) => {
  const e = document.createElement(tag);
  e.textContent = value;
  return e;
};
async function api(path, body, method) {
  const r = await fetch(path, {
    method: method || (body ? "POST" : "GET"),
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await r.json();
  if (!r.ok) throw Error(data.error);
  return data;
}
const tool = (n, a = {}) => api("/api/tools/" + n, a);
function error(e) {
  $("#error").textContent = e.message;
}
async function start() {
  try {
    const p = await api("/api/profile");
    $("#onboarding").hidden = true;
    $("#app").hidden = false;
    $("#location").textContent = p.city + " · " + p.diet + " · ₹" + p.budget;
    await refresh();
    if (window.loadExtras) await window.loadExtras();
  } catch (e) {
    error(e);
  }
}
function credentials() {
  const f = Object.fromEntries(new FormData($("#profile")));
  return {
    email: f.email,
    password: f.password,
    profile: {
      city: f.city,
      diet: f.diet,
      allergens: f.allergens
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean),
      budget: Number(f.budget),
    },
  };
}
async function login(path, body) {
  try {
    const r = await api(path, body);
    token = r.token;
    sessionStorage.setItem("token", token);
    await start();
  } catch (e) {
    error(e);
  }
}
$("#profile").onsubmit = (e) => {
  e.preventDefault();
  login("/api/auth/signup", credentials());
};
$("#login").onclick = () => login("/api/auth/login", credentials());
$("#demo").onclick = () => login("/api/eval/token", credentials().profile);
$("#logout").onclick = () => {
  sessionStorage.clear();
  location.reload();
};
async function refresh() {
  confirmation = null;
  $("#confirmation").replaceChildren();
  const c = await tool("view_cart");
  $("#cart").replaceChildren();
  for (const i of c.items) {
    const d = text("div", `${i.name} · ₹${i.price} × ${i.quantity}`);
    d.className = "cart-item";
    for (const [label, name, args] of [
      [
        "−",
        i.quantity === 1 ? "remove_from_cart" : "update_cart_item",
        { dish_id: i.dish_id, quantity: i.quantity - 1 },
      ],
      [
        "+",
        "update_cart_item",
        { dish_id: i.dish_id, quantity: i.quantity + 1 },
      ],
    ]) {
      const b = text("button", label);
      b.onclick = async () => {
        try {
          await tool(
            name,
            name === "remove_from_cart" ? { dish_id: i.dish_id } : args,
          );
          await refresh();
        } catch (e) {
          error(e);
        }
      };
      d.append(b);
    }
    $("#cart").append(d);
  }
  $("#cart").append(
    text("h3", `Total ₹${c.total}`),
    text(
      "p",
      c.items.length
        ? `${c.eta_minutes} min estimated delivery`
        : "Find something delicious to get started.",
    ),
  );
}
$("#browse").onclick = async () => {
  try {
    const r = await tool("search_restaurants");
    $("#restaurants").replaceChildren();
    for (const x of r.restaurants) {
      const card = document.createElement("article");
      card.className = "card";
      card.append(
        text("h3", x.name),
        text("p", `${x.cuisine} · ★ ${x.rating}`),
      );
      const b = text("button", "See menu →");
      b.onclick = () => menu(x.id);
      card.append(b);
      $("#restaurants").append(card);
    }
  } catch (e) {
    error(e);
  }
};
async function menu(id) {
  try {
    const r = await tool("get_menu", { restaurant_id: id });
    $("#menu").replaceChildren();
    for (const d of r.dishes) {
      const card = document.createElement("article");
      card.className = "card";
      card.append(
        text("h3", d.name),
        text(
          "p",
          `₹${d.price} · ${d.eta_minutes} min · Spice ${d.spice_level}/5`,
        ),
      );
      const b = text("button", "Add +");
      b.onclick = async () => {
        try {
          await tool("add_to_cart", { dish_id: d.id, quantity: 1 });
          await refresh();
        } catch (e) {
          error(e);
        }
      };
      card.append(b);
      $("#menu").append(card);
    }
  } catch (e) {
    error(e);
  }
}
$("#preview").onclick = async () => {
  try {
    confirmation = await tool("preview_order");
    const p = $("#confirmation");
    p.replaceChildren(
      text(
        "p",
        `Confirm ${confirmation.items.length} item(s) for ₹${confirmation.total}?`,
      ),
    );
    const b = text("button", "Yes, place my order");
    b.onclick = async () => {
      try {
        if (
          confirmation.requires_additional_approval &&
          !window.confirm(
            `This order is above ₹2,000. Approve ₹${confirmation.total}?`,
          )
        )
          return;
        const r = await tool("place_order", {
          confirmation_id: confirmation.confirmation_id,
          high_value_approved: confirmation.requires_additional_approval,
        });
        order = r.order_id;
        await refresh();
        track();
      } catch (e) {
        error(e);
      }
    };
    p.append(b);
  } catch (e) {
    error(e);
  }
};
async function track() {
  return window.trackLive(order);
}
function bubble(content, role) {
  const b = text("div", content);
  b.className = "bubble " + role;
  $("#messages").append(b);
  b.scrollIntoView({ block: "nearest" });
  return b;
}
$("#chat").onsubmit = async (e) => {
  e.preventDefault();
  const message = $("#message").value;
  $("#message").value = "";
  bubble(message, "user");
  const pending = bubble("Genie is checking the menu…", "assistant");
  const button = $("#chat button:last-child");
  button.disabled = true;
  try {
    await window.streamChat(message, pending);
  } catch (e) {
    pending.textContent = e.message;
  } finally {
    button.disabled = false;
  }
};
document.querySelectorAll("[data-prompt]").forEach(
  (b) =>
    (b.onclick = () => {
      $("#message").value = b.dataset.prompt;
      $("#chat").requestSubmit();
    }),
);
if (token) start();
