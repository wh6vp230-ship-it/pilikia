// One-time: register the package_shipped webhook with Printful so the
// backend can email customers their tracking when an order ships.
//
// Run where PRINTFUL_API_KEY is available (e.g. DigitalOcean app console,
// or locally with the key in env). The token needs the webhooks scope
// (webhooks/read + webhooks/write) in Printful Dashboard > Settings >
// Developers. Never commit the key.
//
// Usage:
//   PRINTFUL_API_KEY=... node register-webhook.js
// Optional: PRINTFUL_WEBHOOK_SECRET=... adds ?token=... to the URL; the
// same value must be set as PRINTFUL_WEBHOOK_SECRET on the backend.

const API_KEY = process.env.PRINTFUL_API_KEY || "";
const SECRET = process.env.PRINTFUL_WEBHOOK_SECRET || "";
const BASE = process.env.WEBHOOK_BASE_URL || "https://lobster-app-6rws2.ondigitalocean.app";
const url = `${BASE}/printful-webhook${SECRET ? `?token=${encodeURIComponent(SECRET)}` : ""}`;

async function main() {
  if (!API_KEY) {
    console.error("PRINTFUL_API_KEY is not set.");
    process.exit(1);
  }
  const res = await fetch("https://api.printful.com/webhooks", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ url, types: ["package_shipped"] }),
  });
  const data = await res.json().catch(() => ({}));
  console.log("HTTP", res.status);
  console.log(JSON.stringify(data, null, 2));
  if (!res.ok) {
    console.error(
      "Registration failed. If it says a webhooks scope is required, " +
        "edit/create the token in Printful Dashboard > Settings > Developers " +
        "with webhooks access, update PRINTFUL_API_KEY on DigitalOcean, retry."
    );
    process.exit(1);
  }
  console.log("Webhook registered:", url);
}

main();
