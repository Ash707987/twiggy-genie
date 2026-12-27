export default async function setup() {
  process.env.NODE_ENV = "test";
  process.env.DB_PATH = ":memory:";
  process.env.OPENAI_API_KEY = "";
  const { app } = await import("../../src/server.js");
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
  process.env.TWIGGY_BROWSER_URL = `http://127.0.0.1:${server.address().port}`;
  return async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  };
}
