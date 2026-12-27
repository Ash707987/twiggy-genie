async function consumeEvents(response, handler) {
  if (!response.ok) {
    const e = await response.json();
    throw Error(e.error);
  }
  const reader = response.body.getReader(),
    decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder
        .decode(value, { stream: true })
        .replaceAll("\r\n", "\n");
      let pos;
      while ((pos = buffer.indexOf("\n\n")) !== -1) {
        const block = buffer.slice(0, pos);
        buffer = buffer.slice(pos + 2);
        const event = block
          .split("\n")
          .find((l) => l.startsWith("event:"))
          ?.slice(6)
          .trim();
        const data = block
          .split("\n")
          .filter((l) => l.startsWith("data:"))
          .map((l) => l.slice(5).trimStart())
          .join("\n");
        if (event && data) await handler(event, JSON.parse(data));
      }
    }
  } finally {
    reader.releaseLock();
  }
}
window.streamChat = async (message, pending) => {
  let content = "",
    calls = 0;
  const details = document.createElement("details"),
    summary = text("summary", "Checking your preferences…");
  details.append(summary);
  pending.replaceChildren(text("span", ""), details);
  const response = await fetch("/api/chat/stream", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ message }),
  });
  await consumeEvents(response, async (event, data) => {
    if (event === "delta") {
      content += data.text;
      pending.firstChild.textContent = content;
    }
    if (event === "tool_start")
      summary.textContent = `${++calls} tool calls · ${data.tool.replaceAll("_", " ")}`;
    if (event === "tool_result") {
      details.append(
        text(
          "p",
          `${data.result?.error ? "⚠" : "✓"} ${data.tool.replaceAll("_", " ")}`,
        ),
      );
      if (
        [
          "add_to_cart",
          "update_cart_item",
          "replace_cart_item",
          "remove_from_cart",
          "clear_cart",
          "place_order",
        ].includes(data.tool) &&
        !data.result?.error
      )
        await refresh();
    }
    if (event === "error") throw Error(data.error);
    if (event === "done") {
      pending.firstChild.textContent = data.reply;
      summary.textContent = `${calls} tool calls`;
      await refresh();
      if (data.order?.order_id) {
        order = data.order.order_id;
        track();
      }
      if ($("#speak").checked && "speechSynthesis" in window) {
        const utterance = new SpeechSynthesisUtterance(data.reply);
        utterance.lang = /[\u0900-\u097f]/.test(data.reply) ? "hi-IN" : "en-IN";
        speechSynthesis.speak(utterance);
      }
    }
  });
};
let trackingController;
window.trackLive = async (id) => {
  trackingController?.abort();
  trackingController = new AbortController();
  try {
    const r = await fetch(`/api/orders/${encodeURIComponent(id)}/events`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: trackingController.signal,
    });
    await consumeEvents(r, (event, o) => {
      if (event !== "order") return;
      $("#tracking").replaceChildren(
        text("h3", "Your order"),
        text("p", o.status.replaceAll("_", " ")),
      );
      bubble(
        `Order update · ${o.status.replaceAll("_", " ").toLowerCase()}`,
        "assistant",
      );
      if (["PLACED", "ACCEPTED"].includes(o.status)) {
        const b = text("button", "Cancel order");
        b.onclick = async () => {
          try {
            await tool("cancel_order", { order_id: id });
          } catch (e) {
            error(e);
          }
        };
        $("#tracking").append(b);
      }
    });
  } catch (e) {
    if (e.name !== "AbortError") error(e);
  }
};
const modal = $("#modal"),
  panel = $("#modal-content");
function show(title) {
  panel.replaceChildren(text("h2", title));
  if (!modal.open) modal.showModal();
}
$("#close-modal").onclick = () => modal.close();
$("#newchat").onclick = async () => {
  try {
    await api("/api/conversation", undefined, "DELETE");
    $("#messages").replaceChildren();
    confirmation = null;
    $("#confirmation").replaceChildren();
  } catch (e) {
    error(e);
  }
};
$("#history").onclick = async () => {
  try {
    show("Your past orders");
    const h = await api("/api/orders");
    if (!h.orders.length)
      panel.append(text("p", "Your next favourite meal is still ahead."));
    for (const o of h.orders) {
      const card = document.createElement("article");
      card.className = "card";
      card.append(
        text("h3", `₹${o.total} · ${new Date(o.created).toLocaleDateString()}`),
        text("p", o.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")),
      );
      const b = text("button", "Track order");
      b.onclick = () => {
        modal.close();
        order = o.order_id;
        track();
      };
      card.append(b);
      panel.append(card);
    }
  } catch (e) {
    error(e);
  }
};
$("#preferences").onclick = async () => {
  try {
    const p = await api("/api/profile");
    show("Your preferences");
    const form = document.createElement("form");
    form.className = "settings-form";
    for (const [name, values] of Object.entries({
      diet: ["veg", "jain", "eggetarian", "nonveg"],
      city: ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"],
    })) {
      const label = text("label", name === "diet" ? "Diet" : "Delivery city"),
        select = document.createElement("select");
      select.name = name;
      for (const value of values) {
        const option = text("option", value);
        option.value = value;
        option.selected = p[name] === value;
        select.append(option);
      }
      label.append(select);
      form.append(label);
    }
    for (const [name, value] of Object.entries({
      address: p.address || "",
      budget: p.budget,
      allergens: p.allergens.join(", "),
      latitude: p.coordinates?.[0] ?? "",
      longitude: p.coordinates?.[1] ?? "",
    })) {
      const label = text(
        "label",
        name === "budget"
          ? "Budget in ₹"
          : name[0].toUpperCase() + name.slice(1),
      );
      const input = document.createElement("input");
      input.name = name;
      input.value = value;
      input.type = ["budget", "latitude", "longitude"].includes(name)
        ? "number"
        : "text";
      if (["latitude", "longitude"].includes(name)) input.step = "any";
      label.append(input);
      form.append(label);
    }
    form.append(text("button", "Save preferences"));
    form.onsubmit = async (e) => {
      e.preventDefault();
      try {
        const f = Object.fromEntries(new FormData(form));
        await api(
          "/api/profile",
          {
            address: f.address,
            diet: f.diet,
            city: f.city,
            ...(f.latitude !== "" && f.longitude !== ""
              ? { coordinates: [Number(f.latitude), Number(f.longitude)] }
              : {}),
            budget: Number(f.budget),
            allergens: f.allergens
              .split(",")
              .map((x) => x.trim())
              .filter(Boolean),
          },
          "PATCH",
        );
        modal.close();
        await start();
      } catch (e) {
        error(e);
      }
    };
    panel.append(form);
  } catch (e) {
    error(e);
  }
};
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
if (Recognition) {
  $("#voice").onclick = () => {
    const r = new Recognition();
    r.lang = navigator.language?.startsWith("hi") ? "hi-IN" : "en-IN";
    r.interimResults = false;
    r.onstart = () => {
      $("#voice").textContent = "Listening…";
    };
    r.onend = () => {
      $("#voice").textContent = "🎙";
    };
    r.onerror = (e) => error(Error("Voice input " + e.error));
    r.onresult = (e) => {
      $("#message").value = e.results[0][0].transcript;
      $("#message").focus();
    };
    r.start();
  };
} else {
  $("#voice").disabled = true;
  $("#voice").title = "Speech recognition is unavailable in this browser";
}
let groupId = sessionStorage.getItem("groupId"),
  groupTimer;
const groupApi = (action, args) => api("/api/groups/" + action, args);
$("#group-open").onclick = () => openGroup();
async function openGroup() {
  show("Good food, together");
  clearInterval(groupTimer);
  const join = new URLSearchParams(location.search).get("join");
  if (join && !groupId) {
    try {
      groupId = (await groupApi("join", { invite: join })).id;
      sessionStorage.setItem("groupId", groupId);
      window.history.replaceState({}, "", location.pathname);
    } catch (e) {
      error(e);
    }
  }
  if (groupId) {
    await renderGroup();
    groupTimer = setInterval(() => {
      if (modal.open) renderGroup().catch(error);
      else clearInterval(groupTimer);
    }, 4000);
    return;
  }
  const name = document.createElement("input");
  name.placeholder = "Name your group";
  name.value = "Lunch with friends";
  const create = text("button", "Create group");
  create.onclick = async () => {
    try {
      const g = await groupApi("create", { name: name.value });
      groupId = g.id;
      sessionStorage.setItem("groupId", groupId);
      await openGroup();
    } catch (e) {
      error(e);
    }
  };
  const invite = document.createElement("input");
  invite.placeholder = "Paste invite link or code";
  const joinButton = text("button", "Join group");
  joinButton.onclick = async () => {
    try {
      let value = invite.value;
      try {
        value = new URL(value).searchParams.get("join") || value;
      } catch {}
      groupId = (await groupApi("join", { invite: value })).id;
      sessionStorage.setItem("groupId", groupId);
      await openGroup();
    } catch (e) {
      error(e);
    }
  };
  panel.append(name, create, invite, joinButton);
}
async function renderGroup() {
  const g = await groupApi("view", { id: groupId });
  panel.replaceChildren(text("h2", g.name));
  if (g.invite) {
    const input = document.createElement("input");
    input.readOnly = true;
    input.value = location.origin + "/?join=" + g.invite;
    panel.append(text("p", "Share this invite link with your friends"), input);
  }
  for (const i of g.items) {
    const row = text("div", `${i.name} · ${i.quantity} × ₹${i.price}`);
    row.className = "cart-item";
    const b = text("button", "Remove");
    b.onclick = async () => {
      try {
        await groupApi("remove", { id: groupId, item_id: i.id });
        await renderGroup();
      } catch (e) {
        error(e);
      }
    };
    row.append(b);
    panel.append(row);
  }
  if (g.closed) {
    panel.append(text("p", "This group order has been placed."));
    return;
  }
  const add = text("button", "Add my current cart");
  add.onclick = async () => {
    try {
      const c = await tool("view_cart");
      for (const i of c.items)
        await groupApi("add", {
          id: groupId,
          dish_id: i.dish_id,
          quantity: i.quantity,
        });
      await renderGroup();
    } catch (e) {
      error(e);
    }
  };
  panel.append(add);
  if (g.owner) {
    const preview = text("button", "Review group order");
    preview.onclick = async () => {
      try {
        clearInterval(groupTimer);
        const p = await groupApi("preview", { id: groupId });
        panel.append(text("h3", `Total ₹${p.total}`));
        for (const s of p.subtotals)
          panel.append(
            text("p", `Participant ${s.user_id.slice(0, 6)} · ₹${s.total}`),
          );
        const confirm = text("button", "Yes, place group order");
        confirm.onclick = async () => {
          try {
            if (
              p.requires_additional_approval &&
              !window.confirm(
                `Approve this additional confirmation for ₹${p.total}?`,
              )
            )
              return;
            const r = await groupApi("checkout", {
              id: groupId,
              confirmation_id: p.confirmation_id,
              high_value_approved: p.requires_additional_approval,
            });
            modal.close();
            order = r.order_id;
            track();
          } catch (e) {
            error(e);
          }
        };
        panel.append(confirm);
      } catch (e) {
        error(e);
      }
    };
    panel.append(preview);
  }
  const leave = text("button", "Open another group");
  leave.onclick = () => {
    groupId = null;
    sessionStorage.removeItem("groupId");
    openGroup();
  };
  panel.append(leave);
}
window.loadExtras = async () => {
  try {
    const [c, s] = await Promise.all([
      api("/api/conversation"),
      api("/api/suggestions"),
    ]);
    $("#messages").replaceChildren();
    for (const m of c.messages) bubble(m.text, m.role);
    $(".suggestions").replaceChildren();
    for (const prompt of s.prompts) {
      const b = text("button", prompt);
      b.onclick = () => {
        $("#message").value = prompt;
        $("#chat").requestSubmit();
      };
      $(".suggestions").append(b);
    }
    if (new URLSearchParams(location.search).has("join")) openGroup();
  } catch (e) {
    error(e);
  }
};
if (token) window.loadExtras();
