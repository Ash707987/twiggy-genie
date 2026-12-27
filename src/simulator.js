import { db } from "./store.js";
await db.exec(
  `CREATE TABLE IF NOT EXISTS order_events(order_id TEXT NOT NULL REFERENCES orders(id),status TEXT NOT NULL,occurred INTEGER NOT NULL,PRIMARY KEY(order_id,status));`,
);
export const stages = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
];
export async function simulateOrder(order, now = Date.now()) {
  if (order.cancelled) {
    await db
      .prepare("INSERT OR IGNORE INTO order_events VALUES(?,?,?)")
      .run(order.id, "CANCELLED", now);
    return "CANCELLED";
  }
  const step = Math.max(
    0,
    Math.min(4, Math.floor((now - order.created) / 30000)),
  );
  for (let i = 0; i <= step; i++)
    await db
      .prepare("INSERT OR IGNORE INTO order_events VALUES(?,?,?)")
      .run(order.id, stages[i], order.created + i * 30000);
  return stages[step];
}
export function startSimulator() {
  let running = false;
  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      for (const order of await db
        .prepare("SELECT * FROM orders WHERE cancelled=0 AND created>?")
        .all(Date.now() - 180000))
        await simulateOrder(order);
    } catch {
      console.error("ORDER_SIMULATOR_RETRY_PENDING");
    } finally {
      running = false;
    }
  }, 1000);
  timer.unref();
  return () => clearInterval(timer);
}
