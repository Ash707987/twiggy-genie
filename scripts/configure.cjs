const fs = require("node:fs"),
  crypto = require("node:crypto");
if (!fs.existsSync(".env")) {
  fs.writeFileSync(
    ".env",
    `PORT=3000\nJWT_SECRET=${crypto.randomBytes(48).toString("hex")}\nDB_PATH=var/twiggy.sqlite\nDATABASE_URL=\nAGENT_MODE=local\nOPENAI_API_KEY=\nOPENAI_BASE_URL=https://api.openai.com/v1\nAI_MODEL=gpt-4.1-mini\n`,
  );
  console.log("Created local .env with a random signing key.");
} else console.log("Existing .env preserved.");
