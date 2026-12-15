// Local test for Printful routing (all products) — test-caleb.js
// (filename kept from the old Caleb-routing era).
//
// Run:  node test-caleb.js        (or: npm test)
//
// Proves, with NO real sends and NO real Printful calls (stubbed):
//   - tee and cap IPNs take the Printful path and confirm;
//   - duplicate txn_id orders only once;
//   - amount-mismatch IPN stays a draft, never confirms;
//   - missing-address / unknown / unmapped IPNs send nothing.

"use strict";

const fs = require("fs");
const path = require("path");

// ---- test env (must be set BEFORE requiring server.js) ----
const PORT = 18099;
const DATA_FILE = path.join("/tmp", "caleb-test-orders.json");
try { fs.unlinkSync(DATA_FILE); } catch (e) { /* fresh start */ }
process.env.PORT = String(PORT);
process.env.DATA_FILE = DATA_FILE;
process.env.GMAIL_TRANSPORT = "json"; // no real email
process.env.GMAIL_USER = "vevencio121881@gmail.com";
process.env.GMAIL_APP_PASSWORD = "dummy-for-test";
process.env.PRINTFUL_API_KEY = "dummy-for-test";

// ---- stub global fetch ----
const realFetch = global.fetch;
let printfulMode = "throw"; // "throw" | "stub"
let printfulCalls = 0;
let lastPrintfulPayload = null;

function cannedPrintful(url, opts) {
  const method = (opts && opts.method) || "GET";
  if (method === "POST" && url.endsWith("/orders")) {
    try { lastPrintfulPayload = JSON.parse(opts.body); } catch (e) { lastPrintfulPayload = null; }
    return { ok: true, status: 200, json: async () => ({ result: { id: 12345, costs: { calculation_status: "done", total: 40 } } }) };
  }
  if (method === "GET" && url.includes("/orders/12345")) {
    return { ok: true, status: 200, json: async () => ({ result: { id: 12345, costs: { calculation_status: "done", total: 40 } } }) };
  }
  if (method === "POST" && url.includes("/orders/12345/confirm")) {
    return { ok: true, status: 200, json: async () => ({ result: {} }) };
  }
  throw new Error(`unexpected stubbed Printful call: ${method} ${url}`);
}

global.fetch = async (url, opts) => {
  const u = String(url);
  if (u.includes("ipnpb.paypal.com") || u.includes("ipnpb.sandbox.paypal.com")) {
    return { ok: true, status: 200, text: async () => "VERIFIED" };
  }
  if (u.includes("api.printful.com")) {
    printfulCalls++;
    if (printfulMode === "throw") {
      throw new Error(`Printful must not be called here: ${u}`);
    }
    return cannedPrintful(u, opts);
  }
  return realFetch(url, opts); // localhost calls go through for real
};

const { server, getSentEmails, identifyProduct, resolvePrintfulItem } = require("./server");
const config = require("./config");

const BASE = `http://127.0.0.1:${PORT}`;
let failures = 0;

function check(name, cond, extra) {
  if (cond) {
    console.log(`PASS  ${name}`);
  } else {
    failures++;
    console.log(`FAIL  ${name}${extra ? " — " + extra : ""}`);
  }
}

async function postIpn(fields) {
  const body = new URLSearchParams(fields).toString();
  const res = await realFetch(`${BASE}/ipn`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  return { status: res.status, text: await res.text() };
}

async function getJson(pathname) {
  const res = await realFetch(`${BASE}${pathname}`);
  return res.json();
}

function baseIpn(overrides) {
  return {
    txn_id: "TEST-TEE-1",
    payment_status: "Completed",
    receiver_email: "vevencio121881@gmail.com",
    mc_currency: "USD",
    mc_gross: "28.00",
    custom: "tee",
    option_selection1: "L",
    address_name: "Test Customer",
    address_street: "123 Test St",
    address_city: "Wahiawa",
    address_state: "HI",
    address_zip: "96786",
    address_country_code: "US",
    payer_email: "buyer@example.com",
    payment_date: "12:00:00 Dec 7, 2026 PST",
    first_name: "Test",
    last_name: "Customer",
    ...overrides,
  };
}

async function run() {
  await new Promise((resolve) => server.listen(PORT, "127.0.0.1", resolve));

  // 1. Status page reports both routes.
  const status = await getJson("/");
  check("status: gmail_configured is true", status.gmail_configured === true);
  check("status: tee routes to printful", status.fulfillment && status.fulfillment.tee === "printful");
  check("status: hoodie routes to printful", status.fulfillment && status.fulfillment.hoodie === "printful");
  check("status: cap routes to printful", status.fulfillment && status.fulfillment.cap === "printful");

  // 2. Tee IPN -> Printful path (stubbed), customer confirmation only.
  printfulMode = "stub";
  const callsBeforeTee = printfulCalls;
  const r1 = await postIpn(baseIpn({}));
  check("tee IPN: 200 confirmed", r1.status === 200 && r1.text === "confirmed", `got ${r1.status} ${r1.text}`);
  const orders1 = await getJson("/orders");
  const rec1 = orders1.find((o) => o.txn_id === "TEST-TEE-1");
  check("tee IPN: recorded as confirmed", rec1 && rec1.outcome === "confirmed" && rec1.printful_order_id === 12345);
  check("tee IPN: Printful was called", printfulCalls > callsBeforeTee);
  const emails1 = getSentEmails();
  check("tee IPN: customer confirmation only", emails1.length === 1 && emails1[0].mailOptions.to === "buyer@example.com", `got ${emails1.length}`);
  printfulMode = "throw";

  // 3. Same txn_id again -> already processed, still one email.
  const r2 = await postIpn(baseIpn({}));
  check("duplicate tee IPN: 200 already processed", r2.status === 200 && r2.text === "already processed", `got ${r2.status} ${r2.text}`);
  check("duplicate tee IPN: no new emails", getSentEmails().length === 1);
  const orders2 = await getJson("/orders");
  check("duplicate tee IPN: still one record for txn", orders2.filter((o) => o.txn_id === "TEST-TEE-1").length === 1);

  // 4. Cap IPN -> Printful path (stubbed), still works.
  printfulMode = "stub";
  const callsBeforeCap = printfulCalls;
  const r3 = await postIpn(baseIpn({
    txn_id: "TEST-CAP-1",
    custom: "cap",
    option_selection1: "Cranberry",
    mc_gross: "32.00",
  }));
  check("cap IPN: 200 confirmed", r3.status === 200 && r3.text === "confirmed", `got ${r3.status} ${r3.text}`);
  const orders3 = await getJson("/orders");
  const rec3 = orders3.find((o) => o.txn_id === "TEST-CAP-1");
  check("cap IPN: recorded as confirmed with Printful order id",
    rec3 && rec3.outcome === "confirmed" && rec3.printful_order_id === 12345);
  check("cap IPN: Printful was called", printfulCalls > callsBeforeCap);
  check("cap IPN: customer confirmation only", getSentEmails().length === 2 && getSentEmails()[1].mailOptions.to === "buyer@example.com");
  printfulMode = "throw";

  // 5. Amount-mismatch tee IPN -> Printful draft, never confirmed.
  printfulMode = "stub";
  const emailsBeforeMismatch = getSentEmails().length;
  const r4 = await postIpn(baseIpn({ txn_id: "TEST-TEE-2", mc_gross: "10.00" }));
  check("mismatch tee IPN: 200 draft", r4.status === 200 && r4.text === "draft", `got ${r4.status} ${r4.text}`);
  const orders4 = await getJson("/orders");
  const rec4 = orders4.find((o) => o.txn_id === "TEST-TEE-2");
  check("mismatch tee IPN: recorded as draft", rec4 && rec4.outcome === "draft");
  check("mismatch tee IPN: no customer confirmation", getSentEmails().length === emailsBeforeMismatch);
  printfulMode = "throw";

  // 6. Missing-address tee IPN -> no email, recorded missing_address.
  const emailsBefore6 = getSentEmails().length;
  const ipn6 = baseIpn({ txn_id: "TEST-TEE-3" });
  delete ipn6.address_street; delete ipn6.address_city; delete ipn6.address_zip;
  const r5 = await postIpn(ipn6);
  check("missing-address tee IPN: 200 missing address", r5.status === 200 && r5.text === "missing address", `got ${r5.status} ${r5.text}`);
  const orders5 = await getJson("/orders");
  const rec5 = orders5.find((o) => o.txn_id === "TEST-TEE-3");
  check("missing-address tee IPN: recorded as missing_address", rec5 && rec5.outcome === "missing_address");
  check("missing-address tee IPN: no email sent", getSentEmails().length === emailsBefore6);

  // 7. Unknown product -> no email, recorded unknown_product.
  const emailsBefore7 = getSentEmails().length;
  const r6 = await postIpn(baseIpn({ txn_id: "TEST-UNK-1", custom: "nope", item_name: "Something Else" }));
  check("unknown product IPN: 200 unknown product", r6.status === 200 && r6.text === "unknown product", `got ${r6.status} ${r6.text}`);
  const orders6 = await getJson("/orders");
  const rec6 = orders6.find((o) => o.txn_id === "TEST-UNK-1");
  check("unknown product IPN: recorded as unknown_product", rec6 && rec6.outcome === "unknown_product");
  check("unknown product IPN: no email sent", getSentEmails().length === emailsBefore7);

  // 8. Unmapped variant (bad size) -> no email, recorded unmapped_variant.
  const emailsBefore8 = getSentEmails().length;
  const r7 = await postIpn(baseIpn({ txn_id: "TEST-TEE-4", option_selection1: "XXL" }));
  check("unmapped variant IPN: 200 unmapped variant", r7.status === 200 && r7.text === "unmapped variant", `got ${r7.status} ${r7.text}`);
  const orders7 = await getJson("/orders");
  const rec7 = orders7.find((o) => o.txn_id === "TEST-TEE-4");
  check("unmapped variant IPN: recorded as unmapped_variant", rec7 && rec7.outcome === "unmapped_variant");
  check("unmapped variant IPN: no email sent", getSentEmails().length === emailsBefore8);

  // 9. Colour + size (new store shape): Navy XL tee orders by catalog
  // variant_id + print files, tiered XL price $38.
  printfulMode = "stub";
  const r8 = await postIpn(baseIpn({
    txn_id: "TEST-TEE-NAVY-XL",
    option_selection1: "Navy",
    option_selection2: "XL",
    mc_gross: "38.00",
  }));
  check("navy XL tee IPN: 200 confirmed", r8.status === 200 && r8.text === "confirmed", `got ${r8.status} ${r8.text}`);
  const item8 = lastPrintfulPayload && lastPrintfulPayload.items[0];
  check("navy XL tee: catalog variant_id used",
    item8 && item8.variant_id === config.products.tee.catalogVariants.Navy.XL && !item8.sync_variant_id,
    JSON.stringify(item8));
  check("navy XL tee: print file + position sent",
    item8 && item8.files && item8.files[0].type === "front" && item8.files[0].position.width === 900);
  printfulMode = "throw";

  // 10. Black hoodie (catalog) and Black cap / Navy beanie (embroidery).
  printfulMode = "stub";
  const r9 = await postIpn(baseIpn({
    txn_id: "TEST-HOODIE-BLACK-M", custom: "hoodie",
    option_selection1: "Black", option_selection2: "M", mc_gross: "50.00",
  }));
  check("black hoodie IPN: confirmed", r9.text === "confirmed", r9.text);
  check("black hoodie: catalog variant + front file",
    lastPrintfulPayload.items[0].variant_id === config.products.hoodie.catalogVariants.Black.M &&
    lastPrintfulPayload.items[0].files[0].type === "front");
  const r10 = await postIpn(baseIpn({
    txn_id: "TEST-CAP-BLACK", custom: "cap",
    option_selection1: "Black", option_selection2: "", mc_gross: "32.00",
  }));
  check("black cap IPN: confirmed", r10.text === "confirmed", r10.text);
  check("black cap: catalog variant + thread colours",
    lastPrintfulPayload.items[0].variant_id === config.products.cap.catalogVariants.Black["One size"] &&
    Array.isArray(lastPrintfulPayload.items[0].options));
  const r11 = await postIpn(baseIpn({
    txn_id: "TEST-BEANIE-NAVY", custom: "beanie",
    option_selection1: "Navy", option_selection2: "", mc_gross: "25.00",
  }));
  check("navy beanie IPN: confirmed", r11.text === "confirmed", r11.text);
  check("navy beanie: catalog variant used",
    lastPrintfulPayload.items[0].variant_id === config.products.beanie.catalogVariants.Navy["One size"]);
  printfulMode = "throw";

  // 11. Unmapped colour -> rejected, nothing ordered.
  const callsBeforeBad = printfulCalls;
  const r12 = await postIpn(baseIpn({
    txn_id: "TEST-TEE-BADCOLOR",
    option_selection1: "Polka Dot", option_selection2: "M",
  }));
  check("bad colour IPN: unmapped variant", r12.text === "unmapped variant", r12.text);
  check("bad colour IPN: Printful not called", printfulCalls === callsBeforeBad);

  // 12. Unit: identify/resolve shapes.
  const oldShape = identifyProduct({ custom: "tee", option_selection1: "L" });
  check("identify old shape defaults Black/L", oldShape.color === "Black" && oldShape.size === "L");
  const syncItem = resolvePrintfulItem(config.products.tee, "Black", "L");
  check("resolve Black L tee is sync variant", syncItem.sync_variant_id === 5683314891);
  check("resolve bad colour is null", resolvePrintfulItem(config.products.tee, "Polka Dot", "M") === null);

  console.log(failures === 0 ? "\nALL TESTS PASSED" : `\n${failures} TEST(S) FAILED`);
  server.close();
  global.fetch = realFetch;
  try { fs.unlinkSync(DATA_FILE); } catch (e) { /* ignore */ }
  process.exit(failures === 0 ? 0 : 1);
}

run().catch((e) => {
  console.error("TEST RUNNER CRASHED:", e);
  try { server.close(); } catch (err) { /* ignore */ }
  global.fetch = realFetch;
  process.exit(1);
});
