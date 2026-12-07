// Helper: list your Printful store's sync products and their variant IDs.
//
// READ-ONLY. This never creates, confirms, or pays for anything.
// Run it on your own computer (not on the server) after you have your
// Printful API key:
//
//   PRINTFUL_API_KEY=your_key_here node get-variant-ids.js
//
// It prints every product in your Printful store with, for each variant,
// its sync_variant_id, size and colour. Copy those numbers into config.js.
//
// Requires Node 18+ (global fetch). No dependencies.

const API_KEY = process.env.PRINTFUL_API_KEY || "";
const BASE = process.env.PRINTFUL_API_BASE || "https://api.printful.com";

if (!API_KEY) {
  console.error("Set PRINTFUL_API_KEY first. It is never saved by this script.");
  console.error("  PRINTFUL_API_KEY=your_key_here node get-variant-ids.js");
  process.exit(1);
}

async function call(pathname) {
  const res = await fetch(`${BASE}${pathname}`, {
    headers: { Authorization: `Bearer ${API_KEY}` },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      `Printful ${pathname} failed (HTTP ${res.status}): ` +
        ((data.error && (data.error.message || data.error.reason)) || "unknown error")
    );
  }
  return data.result;
}

(async () => {
  const products = await call("/store/products");
  if (!products || products.length === 0) {
    console.log("No products found in this Printful store.");
    console.log("Check the API key is for the right store (Settings > API).");
    return;
  }
  for (const p of products) {
    const detail = await call(`/store/products/${p.id}`);
    console.log(`\n== ${detail.sync_product.name}  (sync product id ${detail.sync_product.id}) ==`);
    for (const v of detail.sync_variants || []) {
      console.log(
        `  sync_variant_id: ${v.sync_variant_id}  |  size: ${v.size || "-"}  |  ` +
          `colour: ${v.color || "-"}  |  retail: ${v.retail_price || "-"}  |  ` +
          `available: ${v.availability_status || "?"}`
      );
    }
  }
  console.log(
    "\nCopy the sync_variant_id numbers into config.js, next to the matching\n" +
      "store product and size. The cap is one size, so it has a single entry."
  );
})().catch((e) => {
  console.error("Error:", e.message);
  process.exit(1);
});
