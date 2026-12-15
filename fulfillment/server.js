// Pilikia store — automatic fulfillment backend.
//
// What it does:
//   1. Listens for PayPal Instant Payment Notifications (IPN) on POST /ipn.
//   2. Verifies each IPN with PayPal (posts it back; PayPal must answer VERIFIED).
//   3. Checks the payment is Completed, paid to Vevencio's PayPal account,
//      in USD, for an amount the store charges for that product.
//   4. Routes every order to Printful (draft first, auto-confirm
//      within the safety cap; above it or on amount mismatch the
//      order stays a draft for Vevencio to review). Blank Canvas
//      does not offer fulfillment (Dec 14, 2026).
//   5. Dedupes by PayPal transaction id, so a retried IPN never creates
//      a second Printful order or a second order.
//
// Dependencies: nodemailer (Gmail SMTP for customer emails) only.
// Node 18+ required (global fetch).
//
// Environment variables (set these in DigitalOcean App Platform as secrets):
//   PRINTFUL_API_KEY        Required for all orders. Printful Dashboard > Settings > API.
//   GMAIL_USER              Gmail account customer emails send from.
//                           Default: vevencio121881@gmail.com
//   GMAIL_APP_PASSWORD      Gmail app password for GMAIL_USER (SECRET).
//                           Google Account > Security > 2-Step Verification
//                           on > App passwords > 16-character password.
//                           Required for customer emails. Never in code.
//   GMAIL_TRANSPORT         Test only: "json" makes nodemailer use its JSON
//                           transport (no real email is sent). Never set
//                           this in production.
//   PAYPAL_RECEIVER_EMAIL   Default: vevencio121881@gmail.com
//   PAYPAL_SANDBOX          "true" to verify IPNs against PayPal sandbox.
//   AUTO_CONFIRM            "true" (default) or "false". When false, orders are left as drafts in Printful, never
//                           confirmed.
//   AUTO_CONFIRM_MAX_TOTAL  USD cap for auto-confirm. Default: 100.
//   PRINTFUL_COSTS_TIMEOUT_MS
//                           How long to wait inline for Printful to
//                           calculate an order's costs before answering
//                           the IPN. Default: 60000 (60s). If costs are
//                           still not ready, the order is left as a draft
//                           and a background retry (below) keeps trying
//                           to confirm it — see
//                           PRINTFUL_CONFIRM_RETRY_DELAYS_MS.
//   PRINTFUL_CONFIRM_RETRY_DELAYS_MS
//                           Comma-separated delays (ms) between
//                           background confirm attempts for a draft whose
//                           costs were not ready, or whose confirm failed
//                           (e.g. the Printful Wallet had no funds yet).
//                           Default: "120000,300000,600000,600000,600000"
//                           (retries at ~2, 7, 17, 27, 37 min). A total
//                           above the auto-confirm cap is never retried:
//                           that draft stays for Vevencio to review.
//                           Timers live only in this process — if the app
//                           restarts, a leftover draft still needs a
//                           manual confirm in Printful.
//   PRINTFUL_SHIPPING       STANDARD (default), EXPRESS or OVERNIGHT.
//   ADMIN_TOKEN             Optional. If set, GET /orders needs ?token=...
//   DATA_FILE               Where processed orders are recorded.
//                           Default: ./orders.json (best effort — App
//                           Platform containers are ephemeral, so the real
//                           record is the App Platform log + Printful / Gmail).

const http = require("http");
const fs = require("fs");
const path = require("path");
const nodemailer = require("nodemailer");
const config = require("./config");

const PORT = parseInt(process.env.PORT || "8080", 10);
const PRINTFUL_API_KEY = process.env.PRINTFUL_API_KEY || "";
const PRINTFUL_API_BASE =
  process.env.PRINTFUL_API_BASE || "https://api.printful.com";
const PAYPAL_RECEIVER_EMAIL =
  process.env.PAYPAL_RECEIVER_EMAIL || config.paypalReceiverEmail;
const PAYPAL_SANDBOX = process.env.PAYPAL_SANDBOX === "true";
const PAYPAL_VERIFY_URL = PAYPAL_SANDBOX
  ? "https://ipnpb.sandbox.paypal.com/cgi-bin/webscr"
  : "https://ipnpb.paypal.com/cgi-bin/webscr";
const GMAIL_USER = process.env.GMAIL_USER || "vevencio121881@gmail.com";
const GMAIL_APP_PASSWORD = process.env.GMAIL_APP_PASSWORD || "";
const GMAIL_TRANSPORT = process.env.GMAIL_TRANSPORT || "";
const AUTO_CONFIRM = process.env.AUTO_CONFIRM !== "false";
const AUTO_CONFIRM_MAX_TOTAL = parseFloat(
  process.env.AUTO_CONFIRM_MAX_TOTAL || String(config.autoConfirmMaxTotal)
);
const PRINTFUL_COSTS_TIMEOUT_MS = parseInt(
  process.env.PRINTFUL_COSTS_TIMEOUT_MS || "60000",
  10
);
const CONFIRM_RETRY_DELAYS_MS = (
  process.env.PRINTFUL_CONFIRM_RETRY_DELAYS_MS ||
  "120000,300000,600000,600000,600000"
)
  .split(",")
  .map((s) => parseInt(s.trim(), 10))
  .filter((n) => Number.isFinite(n) && n > 0);
const PRINTFUL_SHIPPING =
  process.env.PRINTFUL_SHIPPING || config.printfulShipping;
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || "";
const PRINTFUL_WEBHOOK_SECRET = process.env.PRINTFUL_WEBHOOK_SECRET || "";
const DATA_FILE =
  process.env.DATA_FILE || path.join(__dirname, "orders.json");

// ---------------------------------------------------------------------------
// Logging + processed-order record
// ---------------------------------------------------------------------------

function log(level, msg, extra) {
  const line = JSON.stringify({
    ts: new Date().toISOString(),
    level,
    msg,
    ...(extra || {}),
  });
  console.log(line);
}

// txn_id -> record. Loaded from DATA_FILE at startup; appended as orders
// are handled. This is the dedupe store: an IPN with a txn_id already here
// is acknowledged and ignored, so PayPal retries can never double-order
// in Printful or double-order.
const processed = new Map();

function loadProcessed() {
  try {
    if (!fs.existsSync(DATA_FILE)) return;
    const rows = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
    for (const r of rows) {
      if (r && r.txn_id) processed.set(r.txn_id, r);
    }
    log("info", "loaded processed orders", { count: processed.size });
  } catch (e) {
    log("warn", "could not load orders file, starting empty", {
      error: String(e),
    });
  }
}

function recordOrder(rec) {
  processed.set(rec.txn_id, rec);
  try {
    fs.writeFileSync(
      DATA_FILE,
      JSON.stringify([...processed.values()], null, 2)
    );
  } catch (e) {
    // Best effort only — the App Platform log is the durable record.
    log("warn", "could not write orders file", { error: String(e) });
  }
}

// Merge new fields into an already-recorded order (used when a
// background confirm retry later confirms a draft).
function updateRecord(txnId, patch) {
  const rec = processed.get(txnId);
  if (!rec) return;
  recordOrder({ ...rec, ...patch });
}

// ---------------------------------------------------------------------------
// Customer email via Gmail SMTP
// ---------------------------------------------------------------------------

// True when this server can send customer emails: either the
// Gmail app password is set, or the test-only JSON transport is on.
function gmailConfigured() {
  if (GMAIL_TRANSPORT === "json") return true;
  return Boolean(GMAIL_USER && GMAIL_APP_PASSWORD);
}

let transporter = null;
function getTransporter() {
  if (transporter) return transporter;
  if (GMAIL_TRANSPORT === "json") {
    // Test only: captures the message as JSON, sends nothing.
    transporter = nodemailer.createTransport({ jsonTransport: true });
  } else {
    transporter = nodemailer.createTransport({
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      auth: { user: GMAIL_USER, pass: GMAIL_APP_PASSWORD },
    });
  }
  return transporter;
}

// Every email this server sends, in memory (mail options + nodemailer
// info). Lets tests — and GET /orders records — see what went out.
// In production the App Platform log is the durable record.
const sentEmails = [];
function getSentEmails() {
  return sentEmails;
}

// ---------------------------------------------------------------------------
// Customer emails (order confirmation + shipping update)
// ---------------------------------------------------------------------------

function buildCustomerConfirmation({ product, color, size, paid, recipient, txnId }) {
  const lines = [
    `Aloha ${recipient.name || "friend"},`,
    "",
    "Mahalo for your order from 'A'ohe Pilikia! We received it and it is being made for you.",
    "",
    `Item: ${product.name}${[color, size].filter(Boolean).length ? ` (${[color, size].filter(Boolean).join(", ")})` : ""}`,
    `Amount paid: $${paid.toFixed(2)} USD`,
    `PayPal transaction: ${txnId}`,
    "",
    "You will get another email as soon as your order ships.",
    "",
    "No trouble. \u{1F919}",
    "- Pilikia",
    "https://aohepilikia.org/pilikia-store.html",
  ];
  return {
    from: GMAIL_USER,
    to: recipient.email,
    subject: "Mahalo! Your 'A'ohe Pilikia order is confirmed",
    text: lines.join("\n"),
  };
}

function buildCustomerShipped({ recipient, shipment, items }) {
  const lines = [
    `Aloha ${(recipient && recipient.name) || "friend"},`,
    "",
    "Good news - your 'A'ohe Pilikia order has shipped!",
    "",
  ];
  if (items && items.length) {
    lines.push("In this package:");
    for (const it of items) lines.push(`- ${it}`);
    lines.push("");
  }
  if (shipment.carrier) lines.push(`Carrier: ${shipment.carrier}`);
  if (shipment.tracking_number) lines.push(`Tracking number: ${shipment.tracking_number}`);
  if (shipment.tracking_url) lines.push(`Track it here: ${shipment.tracking_url}`);
  lines.push(
    "",
    "Tracking can take up to 48 hours to start updating.",
    "",
    "Mahalo for supporting 'A'ohe Pilikia. No trouble. \u{1F919}",
    "- Pilikia",
    "https://aohepilikia.org/pilikia-store.html"
  );
  return {
    from: GMAIL_USER,
    to: recipient.email,
    subject: "Your 'A'ohe Pilikia order has shipped",
    text: lines.join("\n"),
  };
}

// Best-effort: a customer-email failure must never fail the IPN (PayPal
// would retry and risk a duplicate fulfillment). Log and move on.
async function emailCustomer(mailOptions, kind) {
  if (!mailOptions.to) return null;
  if (!gmailConfigured()) {
    log("warn", "customer email skipped, Gmail not configured", { kind });
    return null;
  }
  try {
    const info = await getTransporter().sendMail(mailOptions);
    sentEmails.push({ mailOptions, info });
    log("info", "customer email sent", { kind, to: mailOptions.to, subject: mailOptions.subject });
    return info;
  } catch (e) {
    log("error", "customer email failed", { kind, error: String(e) });
    return null;
  }
}

// Printful webhook: package_shipped -> email the customer tracking.
// Payload: { type, created, retries, store, data: { shipment: {...},
// order: { recipient: { email, name }, items: [...] } } }
async function handlePrintfulWebhook(rawBody) {
  let payload;
  try {
    payload = JSON.parse(rawBody);
  } catch (e) {
    return { status: 400, body: "bad json" };
  }
  if (!payload || payload.type !== "package_shipped") {
    log("info", "printful webhook ignored", { type: payload && payload.type });
    return { status: 200, body: "ignored" };
  }
  const data = payload.data || {};
  const shipment = data.shipment || {};
  const order = data.order || {};
  const recipient = order.recipient || {};
  if (!recipient.email) {
    log("warn", "package_shipped without recipient email", { order_id: order.id });
    return { status: 200, body: "no recipient email" };
  }
  const items = (order.items || [])
    .map((it) => it && (it.name || (it.product && it.product.name)))
    .filter(Boolean);
  await emailCustomer(buildCustomerShipped({ recipient, shipment, items }), "shipped");
  return { status: 200, body: "shipped email sent" };
}

// ---------------------------------------------------------------------------
// Printful API client (v1 — the stable path for ordering a saved product)
// ---------------------------------------------------------------------------

async function printful(pathname, method, body) {
  const res = await fetch(`${PRINTFUL_API_BASE}${pathname}`, {
    method,
    headers: {
      Authorization: `Bearer ${PRINTFUL_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const reason =
      (data && data.error && (data.error.message || data.error.reason)) ||
      `HTTP ${res.status}`;
    const err = new Error(`Printful ${method} ${pathname} failed: ${reason}`);
    err.status = res.status;
    err.body = data;
    throw err;
  }
  return data.result;
}

async function printfulGetOrder(id) {
  return printful(`/orders/${id}`, "GET");
}

// Poll until Printful has finished calculating the order's costs, so we
// know the real total before deciding to confirm. Returns the order or
// null on timeout (caller then leaves it as a draft, with a background
// retry scheduled — see scheduleConfirmRetry).
async function waitForCosts(orderId, timeoutMs = PRINTFUL_COSTS_TIMEOUT_MS) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const order = await printfulGetOrder(orderId);
    const calc = order && order.costs && order.costs.calculation_status;
    if (calc === "done" || calc === "failed") return order;
    if (order && order.costs && typeof order.costs.total === "number") {
      return order;
    }
    await new Promise((r) => setTimeout(r, 5000));
  }
  return null;
}

// ---------------------------------------------------------------------------
// Product mapping
// ---------------------------------------------------------------------------

// Normalize names so a curly/straight apostrophe (or case) difference
// between the store and PayPal never breaks the match.
function norm(s) {
  return String(s || "")
    .replace(/[‘’`´]/g, "'")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

// Identify the store product + colour + size from an IPN.
// Preferred: the "custom" field the store puts on the PayPal button
// (the store product id, e.g. "tee"). Fallback: item_name matching.
// Options: new store sends on0=Colour/os0=<colour> and, for sized
// products, on1=Size/os1=<size> (IPN: option_selection1/2). Old store
// sent only os0: the size for tees/hoodies, the colour for cap/bottle.
// Both shapes are accepted; missing colour falls back to the product's
// defaultColor, missing size to "One size".
const SIZE_VALUES = ["S", "M", "L", "XL", "2XL", "3XL", "4XL", "5XL", "XS"];
function identifyProduct(fields) {
  let productId = null;
  const custom = (fields.custom || "").trim();
  if (custom && config.products[custom]) {
    productId = custom;
  } else {
    const itemName = norm(fields.item_name);
    for (const [id, p] of Object.entries(config.products)) {
      if (norm(p.name) === itemName) { productId = id; break; }
    }
  }
  if (!productId) return null;
  const product = config.products[productId];
  const sel1 = (fields.option_selection1 || "").trim();
  const sel2 = (fields.option_selection2 || "").trim();
  let color = null;
  let size = null;
  if (sel1 && sel2) {
    color = sel1;
    size = sel2;
  } else if (sel1 && SIZE_VALUES.includes(sel1.toUpperCase())) {
    size = sel1.toUpperCase();
  } else if (sel1) {
    color = sel1;
  }
  // Canonicalise colour casing against the configured list.
  if (color && product.colors) {
    const match = product.colors.find((c) => norm(c) === norm(color));
    if (match) color = match;
  }
  if (!color) color = product.defaultColor || null;
  if (!size) size = "One size";
  return { productId, color, size };
}

// Resolve colour+size to a Printful order item, or null when unmapped.
// Sync variant first (existing Printful sync products); otherwise a
// catalog variant_id + the product's printFiles/printOptions.
function resolvePrintfulItem(product, color, size) {
  const syncId =
    product.variants &&
    product.variants[color] &&
    product.variants[color][size];
  if (syncId) return { sync_variant_id: syncId, quantity: 1 };
  const catalogId =
    product.catalogVariants &&
    product.catalogVariants[color] &&
    product.catalogVariants[color][size];
  if (catalogId && product.printFiles && product.printFiles.length) {
    const item = {
      variant_id: catalogId,
      quantity: 1,
      files: product.printFiles,
    };
    if (product.printOptions && product.printOptions.length) {
      item.options = product.printOptions;
    }
    return item;
  }
  return null;
}

// ---------------------------------------------------------------------------
// PayPal IPN verification
// ---------------------------------------------------------------------------

// Post the exact message back to PayPal with cmd=_notify-validate.
// PayPal answers with the single word VERIFIED or INVALID.
async function verifyIpn(rawBody) {
  const res = await fetch(PAYPAL_VERIFY_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `cmd=_notify-validate&${rawBody}`,
  });
  const text = (await res.text()).trim();
  return text === "VERIFIED";
}

function parseForm(rawBody) {
  const out = {};
  for (const pair of rawBody.split("&")) {
    if (!pair) continue;
    const eq = pair.indexOf("=");
    const k = decodeURIComponent((eq >= 0 ? pair.slice(0, eq) : pair).replace(/\+/g, " "));
    const v = decodeURIComponent((eq >= 0 ? pair.slice(eq + 1) : "").replace(/\+/g, " "));
    out[k] = v;
  }
  return out;
}

// One confirm attempt: fetch the order, and confirm it only when
// Printful's costs are ready and the total is within the auto-confirm
// cap. Returns { confirmed, total, reason } where reason is one of
// "confirmed", "costs_not_ready", "above_cap". Throws when the confirm
// call itself fails (e.g. the Printful Wallet has no funds yet).
async function confirmIfCostsReady(orderId) {
  const order = await printfulGetOrder(orderId);
  const total =
    order && order.costs && typeof order.costs.total === "number"
      ? order.costs.total
      : null;
  if (total === null) return { confirmed: false, total: null, reason: "costs_not_ready" };
  if (total > AUTO_CONFIRM_MAX_TOTAL) {
    return { confirmed: false, total, reason: "above_cap" };
  }
  await printful(`/orders/${orderId}/confirm`, "POST");
  return { confirmed: true, total, reason: "confirmed" };
}

// Background retry for a draft that could not be confirmed inline:
// Printful's costs were not ready yet, or the confirm failed (most
// commonly the Printful Wallet was empty — topping it up in the
// meantime lets a later attempt succeed). Retries stop as soon as the
// order is confirmed, its total is above the cap (leave it for review),
// or the delays run out. Only runs while the recorded outcome is
// still "draft", so a manual confirm in Printful ends the retries.
function scheduleConfirmRetry({ txnId, printfulOrderId }) {
  const delays =
    CONFIRM_RETRY_DELAYS_MS.length > 0 ? CONFIRM_RETRY_DELAYS_MS : [120000];
  let i = 0;
  const runAttempt = () => {
    if (i >= delays.length) {
      log("warn", "confirm retries exhausted, left as draft for manual confirm", {
        txn_id: txnId,
        printful_order_id: printfulOrderId,
      });
      return;
    }
    const delay = delays[i++];
    setTimeout(async () => {
      const rec = processed.get(txnId);
      if (!rec || rec.outcome !== "draft") return;
      try {
        const res = await confirmIfCostsReady(printfulOrderId);
        if (res.confirmed) {
          updateRecord(txnId, { outcome: "confirmed", printful_total: res.total });
          log("info", "Printful order confirmed on background retry", {
            txn_id: txnId,
            printful_order_id: printfulOrderId,
            total: res.total,
            attempt: i,
          });
        } else if (res.reason === "above_cap") {
          updateRecord(txnId, { printful_total: res.total });
          log("warn", "Printful total above auto-confirm cap, left as draft", {
            txn_id: txnId,
            printful_order_id: printfulOrderId,
            total: res.total,
            cap: AUTO_CONFIRM_MAX_TOTAL,
          });
        } else {
          log("info", "Printful costs still not ready, will retry confirm", {
            txn_id: txnId,
            printful_order_id: printfulOrderId,
            attempt: i,
            attempts_left: delays.length - i,
          });
          runAttempt();
        }
      } catch (e) {
        // Confirm failed — e.g. Printful Wallet has no funds. Keep
        // retrying: a top-up before the next attempt can still save it.
        log("warn", "Printful confirm retry failed, will retry", {
          txn_id: txnId,
          printful_order_id: printfulOrderId,
          attempt: i,
          attempts_left: delays.length - i,
          error: String(e),
        });
        runAttempt();
      }
    }, delay);
  };
  runAttempt();
}

// ---------------------------------------------------------------------------
// Printful fulfillment (all products)
// ---------------------------------------------------------------------------

async function fulfillViaPrintful({ txnId, found, product, printfulItem, paid, amountOk, recipient }) {
  // Create the Printful order as a DRAFT (confirm: false).
  let order;
  try {
    order = await printful("/orders", "POST", {
      recipient,
      items: [printfulItem],
      external_id: txnId,
      shipping: PRINTFUL_SHIPPING,
      confirm: false,
    });
  } catch (e) {
    // A retry after a partial failure can hit a duplicate external_id.
    // Fetch the existing order instead of creating a second one.
    if (e.status === 400 || e.status === 409) {
      try {
        order = await printful(`/orders/@${txnId}`, "GET");
        log("info", "reusing existing Printful order for txn", {
          txn_id: txnId,
          printful_order_id: order.id,
        });
      } catch (e2) {
        log("error", "Printful order create failed", {
          txn_id: txnId,
          error: String(e),
        });
        return { status: 500, body: "printful error, retry" };
      }
    } else {
      log("error", "Printful order create failed", {
        txn_id: txnId,
        error: String(e),
      });
      return { status: 500, body: "printful error, retry" };
    }
  }

  const printfulOrderId = order.id;
  log("info", "Printful draft order created", {
    txn_id: txnId,
    printful_order_id: printfulOrderId,
    product: found.productId,
    color: found.color,
    size: found.size,
    paid,
  });

  // Confirm, but only when it is safe: amount matched, auto-confirm is
  // on, and Printful's total is within the cap. When costs are not
  // ready yet, or the confirm fails (e.g. the Printful Wallet is
  // empty), the order stays a draft for now and a background retry
  // keeps trying — see scheduleConfirmRetry. A total above the cap
  // never retries: that draft stays for Vevencio to review.
  let confirmed = false;
  let total = null;
  let needsRetry = false;
  if (AUTO_CONFIRM && amountOk) {
    const fresh = await waitForCosts(printfulOrderId).catch((e) => {
      log("warn", "cost check failed, will retry confirm in background", {
        txn_id: txnId,
        error: String(e),
      });
      needsRetry = true;
      return null;
    });
    if (fresh && fresh.costs && typeof fresh.costs.total === "number") {
      total = fresh.costs.total;
      if (total <= AUTO_CONFIRM_MAX_TOTAL) {
        try {
          await printful(`/orders/${printfulOrderId}/confirm`, "POST");
          confirmed = true;
          log("info", "Printful order confirmed (auto)", {
            txn_id: txnId,
            printful_order_id: printfulOrderId,
            total,
          });
        } catch (e) {
          log("warn", "Printful confirm failed, will retry confirm in background", {
            txn_id: txnId,
            printful_order_id: printfulOrderId,
            error: String(e),
          });
          needsRetry = true;
        }
      } else {
        log("warn", "Printful total above auto-confirm cap, left as draft", {
          txn_id: txnId,
          printful_order_id: printfulOrderId,
          total,
          cap: AUTO_CONFIRM_MAX_TOTAL,
        });
      }
    } else if (!needsRetry) {
      log("warn", "costs not ready, left as draft, will retry confirm in background", {
        txn_id: txnId,
        printful_order_id: printfulOrderId,
      });
      needsRetry = true;
    }
  } else if (!amountOk) {
    log("warn", "paid amount does not match store price, left as draft", {
      txn_id: txnId,
      printful_order_id: printfulOrderId,
      paid,
      expected: product.prices,
    });
  }

  recordOrder({
    txn_id: txnId,
    outcome: confirmed ? "confirmed" : "draft",
    product: found.productId,
    size: found.size,
    paid,
    printful_order_id: printfulOrderId,
    printful_total: total,
    ts: new Date().toISOString(),
  });
  if (needsRetry) {
    scheduleConfirmRetry({ txnId, printfulOrderId });
  }
  return { status: 200, body: confirmed ? "confirmed" : "draft" };
}

// ---------------------------------------------------------------------------
// IPN handler
// ---------------------------------------------------------------------------

async function handleIpn(rawBody) {
  const f = parseForm(rawBody);
  const txnId = f.txn_id || "";

  if (!txnId) {
    return { status: 400, body: "missing txn_id" };
  }

  // Dedupe first: a retried IPN must never create a second Printful order
  // or a second order.
  if (processed.has(txnId)) {
    log("info", "duplicate IPN ignored", { txn_id: txnId });
    return { status: 200, body: "already processed" };
  }

  // 1. Verify with PayPal.
  let verified;
  try {
    verified = await verifyIpn(rawBody);
  } catch (e) {
    log("error", "PayPal verification request failed", {
      txn_id: txnId,
      error: String(e),
    });
    return { status: 500, body: "verification error, retry" };
  }
  if (!verified) {
    log("warn", "IPN failed PayPal verification (INVALID), ignored", {
      txn_id: txnId,
    });
    recordOrder({
      txn_id: txnId,
      outcome: "invalid_ipn",
      ts: new Date().toISOString(),
    });
    return { status: 200, body: "invalid" };
  }

  // 2. Only Completed payments are fulfilled.
  if (f.payment_status !== "Completed") {
    log("info", "IPN not Completed, no fulfillment", {
      txn_id: txnId,
      payment_status: f.payment_status,
    });
    recordOrder({
      txn_id: txnId,
      outcome: "not_completed",
      payment_status: f.payment_status,
      ts: new Date().toISOString(),
    });
    return { status: 200, body: "not completed" };
  }

  // 3. Payment must be to Vevencio's PayPal account, in USD.
  if (
    norm(f.receiver_email) !== norm(PAYPAL_RECEIVER_EMAIL) ||
    (f.mc_currency || "USD").toUpperCase() !== "USD"
  ) {
    log("warn", "IPN receiver/currency mismatch, no fulfillment", {
      txn_id: txnId,
      receiver_email: f.receiver_email,
      mc_currency: f.mc_currency,
    });
    recordOrder({
      txn_id: txnId,
      outcome: "receiver_mismatch",
      ts: new Date().toISOString(),
    });
    return { status: 200, body: "receiver mismatch" };
  }

  // 4. Identify the product + size.
  const found = identifyProduct(f);
  if (!found) {
    log("warn", "IPN product not recognized, needs manual review", {
      txn_id: txnId,
      item_name: f.item_name,
      custom: f.custom,
      option_selection1: f.option_selection1,
    });
    recordOrder({
      txn_id: txnId,
      outcome: "unknown_product",
      item_name: f.item_name,
      custom: f.custom,
      ts: new Date().toISOString(),
    });
    return { status: 200, body: "unknown product" };
  }
  const product = config.products[found.productId];
  const printfulItem = resolvePrintfulItem(product, found.color, found.size);

  if (!printfulItem) {
    log("warn", "no Printful variant mapped for this product/colour/size", {
      txn_id: txnId,
      product: found.productId,
      color: found.color,
      size: found.size,
    });
    recordOrder({
      txn_id: txnId,
      outcome: "unmapped_variant",
      product: found.productId,
      color: found.color,
      size: found.size,
      ts: new Date().toISOString(),
    });
    return { status: 200, body: "unmapped variant" };
  }

  // 5. Amount check. The store charges one of the listed prices for this
  // product. A mismatch never auto-confirms a Printful order; it stays
  // a draft for review.
  const paid = parseFloat(f.mc_gross || "0");
  const amountOk = product.prices.some(
    (p) => Math.abs(p - paid) < 0.005
  );

  // 6. Build the recipient from the PayPal shipping address.
  const recipient = {
    name:
      f.address_name ||
      [f.first_name, f.last_name].filter(Boolean).join(" ") ||
      "Customer",
    address1: f.address_street || "",
    address2: "",
    city: f.address_city || "",
    state_code: f.address_state || "",
    country_code: f.address_country_code || "",
    zip: f.address_zip || "",
    email: f.payer_email || "",
  };
  if (f.contact_phone) recipient.phone = f.contact_phone;

  if (!recipient.address1 || !recipient.city || !recipient.zip) {
    log("warn", "IPN missing shipping address, needs manual review", {
      txn_id: txnId,
      recipient,
    });
    recordOrder({
      txn_id: txnId,
      outcome: "missing_address",
      product: found.productId,
      size: found.size,
      ts: new Date().toISOString(),
    });
    return { status: 200, body: "missing address" };
  }

  // 7. Printful route for every product.
  if (!PRINTFUL_API_KEY) {
    log("error", "Printful order received but PRINTFUL_API_KEY is not set", {
      txn_id: txnId,
    });
    return { status: 500, body: "printful not configured, retry" };
  }
  const out = await fulfillViaPrintful({
    txnId,
    found,
    product,
    printfulItem,
    paid,
    amountOk,
    recipient,
  });
  if (amountOk && out.status === 200) {
    await emailCustomer(
      buildCustomerConfirmation({ product, color: found.color, size: found.size, paid, recipient, txnId }),
      "confirmation"
    );
  }
  return out;
}

// ---------------------------------------------------------------------------
// HTTP server
// ---------------------------------------------------------------------------

function send(res, status, body, contentType) {
  const data = typeof body === "string" ? body : JSON.stringify(body, null, 2);
  res.writeHead(status, {
    "Content-Type": contentType || "application/json",
    "Cache-Control": "no-store",
  });
  res.end(data);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);

  if (req.method === "GET" && url.pathname === "/health") {
    return send(res, 200, "ok", "text/plain");
  }

  if (req.method === "GET" && url.pathname === "/") {
    return send(res, 200, {
      service: "pilikia-fulfillment",
      status: "ok",
      printful_configured: Boolean(PRINTFUL_API_KEY),
      gmail_configured: gmailConfigured(),
      fulfillment: config.fulfillBy,
      paypal_receiver: PAYPAL_RECEIVER_EMAIL,
      paypal_sandbox: PAYPAL_SANDBOX,
      auto_confirm: AUTO_CONFIRM,
      auto_confirm_max_total: AUTO_CONFIRM_MAX_TOTAL,
      processed_ipns: processed.size,
    });
  }

  if (req.method === "GET" && url.pathname === "/orders") {
    if (ADMIN_TOKEN && url.searchParams.get("token") !== ADMIN_TOKEN) {
      return send(res, 401, { error: "unauthorized" });
    }
    return send(res, 200, [...processed.values()].reverse());
  }

  if (req.method === "POST" && url.pathname === "/ipn") {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", async () => {
      const rawBody = Buffer.concat(chunks).toString("utf8");
      try {
        const out = await handleIpn(rawBody);
        send(res, out.status, out.body, "text/plain");
      } catch (e) {
        log("error", "IPN handler crashed", { error: String(e) });
        send(res, 500, "error, retry", "text/plain");
      }
    });
    req.on("error", () => send(res, 500, "error", "text/plain"));
    return;
  }

  if (req.method === "POST" && url.pathname === "/printful-webhook") {
    if (PRINTFUL_WEBHOOK_SECRET && url.searchParams.get("token") !== PRINTFUL_WEBHOOK_SECRET) {
      return send(res, 401, { error: "unauthorized" });
    }
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", async () => {
      const rawBody = Buffer.concat(chunks).toString("utf8");
      try {
        const out = await handlePrintfulWebhook(rawBody);
        send(res, out.status, out.body, "text/plain");
      } catch (e) {
        log("error", "printful webhook handler crashed", { error: String(e) });
        send(res, 500, "error", "text/plain");
      }
    });
    req.on("error", () => send(res, 500, "error", "text/plain"));
    return;
  }

  return send(res, 404, { error: "not found" });
});

loadProcessed();

// Only listen when run directly (node server.js). Required as a module
// (e.g. by test-caleb.js), it exports the server + handler instead.
if (require.main === module) {
  server.listen(PORT, "0.0.0.0", () => {
    log("info", "pilikia-fulfillment listening", {
      port: PORT,
      printful_configured: Boolean(PRINTFUL_API_KEY),
      gmail_configured: gmailConfigured(),
      paypal_sandbox: PAYPAL_SANDBOX,
    });
  });
}

module.exports = { server, handleIpn, handlePrintfulWebhook, buildCustomerConfirmation, buildCustomerShipped, getSentEmails, identifyProduct, resolvePrintfulItem };
