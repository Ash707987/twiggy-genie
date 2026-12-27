import { test, expect } from "@playwright/test";
test("demo onboarding, MCP chat, quantity edit, approval and live tracking", async ({
  page,
}) => {
  await page.goto(process.env.TWIGGY_BROWSER_URL);
  await page
    .getByRole("button", { name: "Try with a fresh demo profile" })
    .click();
  await expect(page.locator("#app")).toBeVisible();
  await page.locator("#message").fill("Find a vegetarian dinner under 500");
  await page
    .locator("#chat")
    .getByRole("button", { name: "Ask Genie" })
    .click();
  await expect(page.locator("#messages")).toContainText(
    "Shall I place the order?",
  );
  await expect(page.locator("#cart")).toContainText("Total ₹");
  await page.locator("#message").fill("yes");
  await page
    .locator("#chat")
    .getByRole("button", { name: "Ask Genie" })
    .click();
  await expect(page.locator("#tracking")).toContainText("PLACED");
  await page.getByRole("button", { name: "Past orders" }).click();
  await expect(page.locator("#modal-content")).toContainText("Track order");
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.screenshot({ path: "outputs/twiggy-desktop.png", fullPage: true });
});
test("mobile browsing and group creation", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(process.env.TWIGGY_BROWSER_URL);
  await page
    .getByRole("button", { name: "Try with a fresh demo profile" })
    .click();
  await page.getByRole("button", { name: "Browse restaurants" }).click();
  await expect(page.locator("#restaurants .card").first()).toBeVisible();
  await page.getByRole("button", { name: "Group order", exact: true }).click();
  await page.getByRole("button", { name: "Create group", exact: true }).click();
  await expect(page.locator("#modal-content")).toContainText(
    "Share this invite link",
  );
  await page.screenshot({ path: "outputs/twiggy-mobile.png", fullPage: true });
});
test("voice controls accept a transcript and speak the confirmed preview", async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.SpeechRecognition = class {
      start() {
        this.onstart?.();
        setTimeout(() => {
          this.onresult?.({
            results: [
              [
                {
                  transcript:
                    "bhai 300 ke andar spicy veg mangwa do, peanuts nahi",
                },
              ],
            ],
          });
          this.onend?.();
        }, 10);
      }
    };
    Object.defineProperty(window, "speechSynthesis", {
      value: {
        speak(u) {
          window.spokenReply = u.text;
        },
      },
    });
  });
  await page.goto(process.env.TWIGGY_BROWSER_URL);
  await page
    .getByRole("button", { name: "Try with a fresh demo profile" })
    .click();
  await page.locator("#speak").check();
  await page.getByRole("button", { name: "Use microphone" }).click();
  await expect(page.locator("#message")).toHaveValue(/bhai/);
  await page
    .locator("#chat")
    .getByRole("button", { name: "Ask Genie" })
    .click();
  await expect
    .poll(() => page.evaluate(() => window.spokenReply || ""))
    .toContain("Aapka cart");
});
test("friends join a group link and host checks out their shared cart", async ({
  browser,
}) => {
  const host = await browser.newPage(),
    guest = await browser.newPage();
  try {
    await host.goto(process.env.TWIGGY_BROWSER_URL);
    await host
      .getByRole("button", { name: "Try with a fresh demo profile" })
      .click();
    await host
      .getByRole("button", { name: "Group order", exact: true })
      .click();
    await host
      .getByRole("button", { name: "Create group", exact: true })
      .click();
    const invite = await host
      .locator("#modal-content input[readonly]")
      .inputValue();
    await guest.goto(invite);
    await guest
      .getByRole("button", { name: "Try with a fresh demo profile" })
      .click();
    await expect(guest.locator("#modal-content")).toContainText(
      "Add my current cart",
    );
    const id = await guest.evaluate(async () => {
      const token = sessionStorage.getItem("token");
      const call = async (n, a = {}) =>
        (
          await fetch("/api/tools/" + n, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: "Bearer " + token,
            },
            body: JSON.stringify(a),
          })
        ).json();
      for (const r of (await call("search_restaurants")).restaurants) {
        const d = (await call("get_menu", { restaurant_id: r.id })).dishes.find(
          (d) => d.price < 250,
        );
        if (d) {
          await call("add_to_cart", { dish_id: d.id, quantity: 1 });
          return d.id;
        }
      }
    });
    expect(id).toBeTruthy();
    await guest
      .getByRole("button", { name: "Add my current cart", exact: true })
      .click();
    await expect(guest.locator("#modal-content .cart-item")).toHaveCount(1);
    await expect(host.locator("#modal-content .cart-item")).toHaveCount(1);
    await host
      .getByRole("button", { name: "Review group order", exact: true })
      .click();
    await host
      .getByRole("button", { name: "Yes, place group order", exact: true })
      .click();
    await expect(host.locator("#tracking")).toContainText("PLACED");
  } finally {
    await host.close();
    await guest.close();
  }
});
