// Local test for the Caleb (Blank Canvas) routing — test-caleb.js.
//
// Run:  node test-caleb.js        (or: npm test)
//
// What it proves, with NO real sends and NO real Printful calls:
//   - a tee IPN emails Caleb (never touches Printful) and is recorded
//     as "emailed_caleb" with the right order facts in the email;
//   - the same txn_id twice emails only once ("already processed");
//   - a cap IPN still takes the Printful path (stubbed endpoints);
//   - an amount-mismatch tee IPN still emails, flagged NEEDS REVIEW;
//   - missing-address / unknown-product / unmapped-variant IPNs send
//     nothing and are recorded as before.
// Exit code 0 = all tests passed, non-zero = something failed.
//
// How it works: global fetch is stubbed BEFORE server.js is loaded, so
// PayPal verification always answers VERIFIED and any Printful call
// throws (proving the Caleb path never touches Printful) — except in
// the cap test, where Printful endpoints answer with canned JSON.
// Nodemailer runs on its JSON transport (GMAIL_TRANSPORT=json), so no
// real email is ever sent; sent mail is captured via server.getSentEmails().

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

function cannedPrintful(url, opts) {
  const method = (opts && opts.method) || "GET";
  if (method === "POST" && url.endsWith("/orders")) {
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

const { server, getSentEmails } = require("./server");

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
  check("status: caleb_email_configured is true", status.caleb_email_configured === true);
  check("status: caleb_email is Blank Canvas", status.caleb_email === "digital@blankcanvascustom.com");
  check("status: tee routes to caleb", status.fulfillment && status.fulfillment.tee === "caleb");
  check("status: cap routes to printful", status.fulfillment && status.fulfillment.cap === "printful");

  // 2. Tee IPN -> emailed to Caleb, never touches Printful.
  const callsBeforeTee = printfulCalls;
  const r1 = await postIpn(baseIpn({}));
  check("tee IPN: 200 emailed_caleb", r1.status === 200 && r1.text === "emailed_caleb", `got ${r1.status} ${r1.text}`);
  const orders1 = await getJson("/orders");
  const rec1 = orders1.find((o) => o.txn_id === "TEST-TEE-1");
  check("tee IPN: recorded as emailed_caleb", rec1 && rec1.outcome === "emailed_caleb");
  check("tee IPN: Printful never called", printfulCalls === callsBeforeTee, `calls=${printfulCalls}`);
  const emails1 = getSentEmails();
  check("tee IPN: Caleb email + customer confirmation sent", emails1.length === 2, `got ${emails1.length}`);
  check("tee IPN: confirmation to customer", emails1[1] && emails1[1].mailOptions.to === "buyer@example.com" && emails1[1].mailOptions.subject.includes("confirmed"));
  const mail1 = emails1[0] && emails1[0].mailOptions;
  check("tee email: to Caleb", mail1 && mail1.to === "digital@blankcanvascustom.com");
  check("tee email: from Vevencio's Gmail", mail1 && mail1.from === "vevencio121881@gmail.com");
  check("tee email: subject has product, size, txn", mail1 && mail1.subject.includes("Unisex T-Shirt") && mail1.subject.includes("L") && mail1.subject.includes("TEST-TEE-1"), mail1 && mail1.subject);
  check("tee email: no NEEDS REVIEW flag", mail1 && !mail1.subject.startsWith("NEEDS REVIEW"));
  check("tee email: body has customer + address + amount",
    mail1 && mail1.text.includes("Test Customer") && mail1.text.includes("123 Test St") &&
    mail1.text.includes("Wahiawa") && mail1.text.includes("96786") &&
    mail1.text.includes("28.00") && mail1.text.includes("buyer@example.com") &&
    mail1.text.includes("print and ship"),
    mail1 && mail1.text.slice(0, 200));

  // 3. Same txn_id again -> already processed, still one email.
  const r2 = await postIpn(baseIpn({}));
  check("duplicate tee IPN: 200 already processed", r2.status === 200 && r2.text === "already processed", `got ${r2.status} ${r2.text}`);
  check("duplicate tee IPN: no new emails", getSentEmails().length === 2);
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
  check("cap IPN: customer confirmation only, no Caleb email", getSentEmails().length === 3 && getSentEmails()[2].mailOptions.to === "buyer@example.com");
  printfulMode = "throw";

  // 5. Amount-mismatch tee IPN -> still emails, flagged NEEDS REVIEW.
  const callsBeforeMismatch = printfulCalls;
  const r4 = await postIpn(baseIpn({ txn_id: "TEST-TEE-2", mc_gross: "10.00" }));
  check("mismatch tee IPN: 200 emailed_caleb_amount_mismatch",
    r4.status === 200 && r4.text === "emailed_caleb_amount_mismatch", `got ${r4.status} ${r4.text}`);
  const orders4 = await getJson("/orders");
  const rec4 = orders4.find((o) => o.txn_id === "TEST-TEE-2");
  check("mismatch tee IPN: recorded as emailed_caleb_amount_mismatch",
    rec4 && rec4.outcome === "emailed_caleb_amount_mismatch");
  check("mismatch tee IPN: Printful never called", printfulCalls === callsBeforeMismatch);
  const mail4 = getSentEmails()[3] && getSentEmails()[3].mailOptions;
  check("mismatch email: subject starts NEEDS REVIEW —",
    mail4 && mail4.subject.startsWith("NEEDS REVIEW — "), mail4 && mail4.subject);
  check("mismatch email: body warns paid vs expected",
    mail4 && mail4.text.includes("WARNING") && mail4.text.includes("10.00") && mail4.text.includes("28.00"));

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
