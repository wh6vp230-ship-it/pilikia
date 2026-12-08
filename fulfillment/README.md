# Pilikia store — automatic fulfillment

When a customer pays on the store with **Buy Now with PayPal**, this small
backend fulfills the order on its own — no one has to touch it:

- **Tees and hoodies → Blank Canvas (Caleb).** The backend emails Caleb
  (digital@blankcanvascustom.com) the item, size, and customer shipping
  address, and he prints it and ships it to the customer. Decided Dec 7,
  2026.
- **Cap → Printful.** The cap is embroidered, which Blank Canvas does not
  do, so cap orders still go through the existing Printful flow (draft
  first, auto-confirm within the $100 safety cap).

## How it works

```
Customer clicks "Buy Now with PayPal" on aohepilikia.org
        |
        v
Customer pays on PayPal (vevencio121881@gmail.com)
        |
        v
PayPal sends an IPN message to this backend:  POST /ipn
        |
        v
Backend verifies the IPN with PayPal (must answer VERIFIED)
        |
        v
Backend checks: payment Completed, correct receiver, USD,
amount matches the store price for that product
        |
        v
              +---- tee / hoodie ----+      +---- cap ----+
              |                      |      |             |
              v                      v      v             v
   Email Caleb the order      Create the order in
   (item, size, customer      Printful as a DRAFT
   shipping address)          |
                              v
                       If Printful's total is within
                       the safety cap ($100), confirm
                       it -> Printful charges
                       Vevencio's Printful billing
                       method and starts production.
                       Above the cap, or on any amount
                       mismatch, the order stays a
                       DRAFT in Printful for review.
```

One PayPal button = one product = one fulfillment. The store's
multi-item cart does **not** go through PayPal (it only downloads an
order summary), so this backend covers the per-product **Buy Now with
PayPal** buttons only. That is all 7 buyable products on the store.

## Routing table

| Store product | Fulfills via | Why |
| --- | --- | --- |
| `tee` — Unisex T-Shirt | Caleb (email) | Blank Canvas prints + ships |
| `phd-vintage` — (P,H,D) Vintage Tee | Caleb (email) | Blank Canvas prints + ships |
| `phd-reddirt` — (P,H,D) Red Dirt Road Tee | Caleb (email) | Blank Canvas prints + ships |
| `hoodie` — Classic Unisex Pullover Hoodie | Caleb (email) | Blank Canvas prints + ships |
| `phd-vintage-hoodie` — (P,H,D) Vintage Hoodie | Caleb (email) | Blank Canvas prints + ships |
| `phd-reddirt-hoodie` — (P,H,D) Red Dirt Road Hoodie | Caleb (email) | Blank Canvas prints + ships |
| `cap` — ‘A‘ohe Pilikia Ball Cap | Printful | Embroidered — Blank Canvas does not embroider |

The routing lives in `config.js` (`fulfillBy` + `calebEmail`). To move a
product between Caleb and Printful, change one word there and redeploy.

## What this folder contains

| File | What it is |
| --- | --- |
| `server.js` | The backend. Node.js + nodemailer (Gmail SMTP for the Caleb emails). |
| `config.js` | Product → fulfillment route (`fulfillBy`) + Printful variant mapping. **Fill in the sync_variant_id numbers here** (see step 2). |
| `package.json` | `npm start` runs the server. `npm test` runs the local tests. |
| `app.yaml` | DigitalOcean App Platform spec ($5/month container). |
| `get-variant-ids.js` | Read-only helper: lists your Printful products + variant IDs so you can fill in `config.js`. |
| `test-caleb.js` | Local tests (no real email, no real Printful calls). Run with `npm test`. |

## Cost

- **DigitalOcean backend: $5/month** (smallest shared container:
  `apps-s-1vcpu-0.5gb`, 1 shared vCPU, 512 MiB RAM, 50 GiB transfer).
  Billed monthly; there is no yearly plan or discount for App Platform.
- **The store itself stays free** (static site, App Platform free tier).
- **Gmail (Caleb emails): $0.** The backend sends order emails through
  Vevencio's own Gmail account with an app password. No email service
  to pay for. (Resend was considered and rejected: it would need the
  aohepilikia.org domain verified by DNS before it could mail Caleb,
  and it would be a new service to manage. Gmail needs nothing new.)
- **Printful: no monthly fee.** You only pay per order (product +
  shipping) when a cap order is confirmed — charged to the billing method
  on your Printful account.
- **PayPal: no monthly fee.** Normal per-sale fee only.

## Research notes (what I verified)

- **Printful API:** base `https://api.printful.com`, Bearer token auth.
  API key from Printful Dashboard → **Settings → API** (newer UI:
  Settings → Developers) → Create private token. The token is shown
  **once** — copy it immediately. Give it the `orders` and
  `sync_products` scopes, for this store only.
- **Ordering a saved product uses the v1 endpoint** `POST /orders`
  with `sync_variant_id` (no print files needed — they are already
  attached to the sync product in Printful). v2 does not cover
  sync-product ordering yet. Confirmation is
  `POST /orders/{id}/confirm`; cost check is `GET /orders/{id}`.
  Rate limit: 120 requests/minute.
- **Draft products: they do NOT need to be "published" to a sales
  channel for the API to order them.** A sync product that exists in
  your Printful store can be ordered by `sync_variant_id` whether or
  not it is published to Shopify/Etsy/etc. Publishing only matters for
  listing it on a sales channel. What does matter: the Printful store
  must be of the **Manual order platform / API** type, and the API
  token must have the `orders` + `sync_products` scopes for that store.
- **PayPal IPN:** PayPal POSTs the payment to your listener URL. The
  listener must post the message back to
  `https://ipnpb.paypal.com/cgi-bin/webscr` with
  `cmd=_notify-validate`; PayPal answers `VERIFIED` or `INVALID`.
  The IPN carries `txn_id`, `payment_status`, `receiver_email`,
  `mc_gross`, `mc_currency`, `item_name`, `option_selection1` (the
  size, from the button's `on0`/`os0` fields), `payer_email` and the
  full shipping address (`address_name`, `address_street`,
  `address_city`, `address_state`, `address_zip`,
  `address_country_code`). IPN is asynchronous and retries up to 15
  times over 4 days if your server does not answer 200 — so this
  backend dedupes by `txn_id` and never creates a second Printful
  order for a retried IPN.
- **Gmail SMTP for the Caleb emails:** the backend sends with
  **nodemailer** (the only dependency, pinned to the 6.x line for
  Node 18) through `smtp.gmail.com` (port 465, SSL) using a Gmail
  **app password** — a 16-character password made for one app, not
  the Google account password. The sending account is
  `vevencio121881@gmail.com` (`GMAIL_USER`), the password is the
  `GMAIL_APP_PASSWORD` secret in DigitalOcean. The email goes to
  Caleb at `digital@blankcanvascustom.com` with subject
  `New 'A'ohe Pilikia store order — <Product> <Size> (PayPal <txn_id>)`
  and the item, size, colour (if the IPN carries one), amount paid,
  customer name, full shipping address, customer email, phone (if
  present), transaction id and date. If the amount paid does not match
  the store price, the email still goes out but flagged
  `NEEDS REVIEW —` in the subject with a warning line on top.
- **DigitalOcean App Platform:** deploy from GitHub, Node.js buildpack
  auto-detects the app (`npm install` / `npm start`), secrets go in
  Settings → Environment Variables (mark as SECRET, RUN_TIME scope)
  or in the app spec. Health check path is `/health`.

## Setup — step by step

### Step 1 — Get the Printful API key (Vevencio)

1. Sign in to Printful.
2. Go to **Settings → API** (or Settings → Developers).
3. Click **Create API Token** / **Create private token**. Name it
   something like `pilikia-fulfillment`.
4. Give it access to **this store only**, with the `orders` and
   `sync_products` scopes.
5. **Copy the token immediately** — Printful shows it only once.
   Do NOT paste it in chat. You will enter it in DigitalOcean
   (step 4) as a secret.
6. Check the store type: in Printful, the store should be
   **Manual order platform / API**. If it was created by connecting
   Shopify/Etsy, the API token may not see the sync products — in
   that case create a new store of the Manual/API type in Printful
   and design the products there (or ask MJ for help).

### Step 1b — Create the Gmail app password (Vevencio)

The tee/hoodie orders reach Caleb by email from your Gmail account.
That needs an **app password** — a separate 16-character password for
this backend only. It is NOT your Google password, and it does NOT
exist yet: you make it now.

1. Sign in to Google as **vevencio121881@gmail.com**.
2. Go to **Google Account → Security**.
3. Turn on **2-Step Verification** if it is not already on (Google
   requires it before you can make an app password).
4. Under 2-Step Verification, open **App passwords**.
5. Create one and name it something like `pilikia-fulfillment`.
   Google shows a **16-character password** — copy it immediately,
   it is shown only once.
6. Do NOT paste it in chat. You will enter it in DigitalOcean
   (step 4) as the `GMAIL_APP_PASSWORD` secret.
7. If you ever need to stop the backend sending mail, delete that
   app password in Google — your Google password stays unchanged.

### Step 2 — Fill in the variant IDs (Vevencio, with MJ)

The backend needs one number per product + size: the Printful
**sync_variant_id**. Get them with the read-only helper — it never
orders or pays for anything:

```bash
PRINTFUL_API_KEY=your_key_here node get-variant-ids.js
```

Run that on your own computer in this folder. It prints every
product in your Printful store, e.g.:

```
== AP Logo Tee  (sync product id 12345678) ==
  sync_variant_id: 1234567890  |  size: S  |  colour: Black  |  ...
  sync_variant_id: 1234567891  |  size: M  |  colour: Black  |  ...
```

Copy each number into `config.js`, next to the matching store
product and size. The 7 store products and their sizes:

| Store product | Sizes | Printful product to use |
| --- | --- | --- |
| `tee` — Unisex T-Shirt | S, M, L, XL, 2XL | Bella+Canvas 3001, black, AP logo |
| `phd-vintage` — (P,H,D) Vintage Tee | S, M, L, XL, 2XL | Bella+Canvas 3001, black, vintage print |
| `phd-reddirt` — (P,H,D) Red Dirt Road Tee | S, M, L, XL, 2XL | Bella+Canvas 3001, black, red dirt road print |
| `hoodie` — Classic Unisex Pullover Hoodie | S, M, L, XL, 2XL | Gildan hoodie, dark chocolate, AP logo |
| `phd-vintage-hoodie` — (P,H,D) Vintage Hoodie | S, M, L, XL, 2XL | Gildan 18500 dark chocolate, back print |
| `phd-reddirt-hoodie` — (P,H,D) Red Dirt Road Hoodie | S, M, L, XL, 2XL | Gildan 18500 dark chocolate, back print |
| `cap` — ‘A‘ohe Pilikia Ball Cap | One size | Yupoong 6245CM, Cranberry **or** Stone — see note |

**Cap note — both colours already work.** The store sells ONE cap product,
but Printful has TWO cap templates (Cranberry and Stone/cream). Both
sync variant ids are already in `config.js`, and the store's PayPal
button sends the colour the customer picked (`os0` → `option_selection1`),
so a Cranberry order prints Cranberry and a Stone order prints Stone.
No decision needed.

**Prices:** `config.js` already lists each product's sale price and
regular price (tee $25.20 / $28.00, hoodie $45.00 / $50.00, cap
$28.80 / $32.00). If you change a price on the store, add the new
price there and redeploy, or orders will be left as drafts.

### Step 3 — Put the backend in GitHub (Vevencio, with MJ)

App Platform deploys from GitHub, so this folder has to live in the
repo:

1. Copy this whole `auto-fulfillment` folder into the repo
   `wh6vp230-ship-it/pilikia` under the folder name **`fulfillment`**
   (so the repo has `fulfillment/server.js`, `fulfillment/config.js`,
   etc.).
2. Commit + push. App Platform will redeploy on every push.
3. **Never commit the real API key.** It is not in any file here —
   it goes in DigitalOcean as a secret (step 4).

### Step 4 — Create the app on DigitalOcean (Vevencio)

1. Go to **cloud.digitalocean.com/apps → Create App**.
2. Source: **GitHub** → repo `wh6vp230-ship-it/pilikia`, branch
   `main`, source directory **`fulfillment`**.
3. App Platform auto-detects Node.js. Check: build command
   `npm install`, run command `npm start`, HTTP port `8080`.
4. Plan: choose the **$5/month** size
   (`apps-s-1vcpu-0.5gb`). DigitalOcean may default to a bigger
   one — change it to save money.
5. **Environment Variables** (Settings → Environment Variables):
   - `PRINTFUL_API_KEY` = your token from step 1. Mark it as a
     **SECRET** (encrypted). Scope: RUN_TIME.
   - `GMAIL_USER` = `vevencio121881@gmail.com`
   - `GMAIL_APP_PASSWORD` = the 16-character app password from
     step 1b. Mark it as a **SECRET** (encrypted). Scope: RUN_TIME.
   - `PAYPAL_RECEIVER_EMAIL` = `vevencio121881@gmail.com`
   - `AUTO_CONFIRM` = `true`
   - `AUTO_CONFIRM_MAX_TOTAL` = `100`
   - `PRINTFUL_SHIPPING` = `STANDARD`
   - (Optional) `ADMIN_TOKEN` = any secret word you choose — if set,
     `GET /orders` needs `?token=that-word`.
   - (Only while testing) `PAYPAL_SANDBOX` = `true` — see step 6.
6. Click **Create Resources**. The app gets a URL like
   `https://pilikia-fulfillment-xxxxx.ondigitalocean.app`.
   Open that URL — it should show `{"service":"pilikia-fulfillment",
   "status":"ok", ...}`. Open `.../health` — it should show `ok`.

Or, if you use the `doctl` command line:
`doctl apps create --spec app.yaml` (then set the secrets in the
dashboard as above).

### Step 5 — Wire PayPal to the backend (Vevencio, with MJ)

The store's PayPal buttons do **not** currently tell PayPal where to
send payment notifications. Add two hidden fields to the buttons.
In `pilikia-store.html`, find the `paypalHtml` block (it builds the
`<form ... action="https://www.paypal.com/cgi-bin/webscr" ...>`),
and after the `currency_code` line add:

```js
'<input type="hidden" name="notify_url" value="__FULFILLMENT_URL__/ipn">' +
'<input type="hidden" name="custom" value="'+p.id+'">' +
```

Replace `__FULFILLMENT_URL__` with the real app URL from step 4
(e.g. `https://pilikia-fulfillment-xxxxx.ondigitalocean.app`).
The `custom` field carries the store product id (e.g. `tee`),
so the backend knows exactly which product was bought even if a
product name changes later. The size already travels in the
button's `os0` field.

Then commit + push the store file so the change goes live.

**Fallback (no store edit):** in PayPal, go to **Profile → My
selling tools → Instant Payment Notification → Edit** and set the
Notification URL to `__FULFILLMENT_URL__/ipn`. This makes PayPal
send IPNs for **all** payments to that account. The button-level
`notify_url` above is better because it is specific to the store,
but the account setting works if you do not want to edit the store
file. (If both are set, the button's `notify_url` wins.)

### Step 6 — Test before going live (Vevencio, with MJ)

Do this in order. **Nothing is charged until a cap order is confirmed
in Printful, and the backend never confirms a draft above the $100
cap. Tee/hoodie orders only send Caleb an email — nothing is printed
or charged until he acts on it.**

1. **PayPal sandbox first.** In PayPal Developer, use the **IPN
   Simulator**: send a test IPN to `__FULFILLMENT_URL__/ipn` with a
   `web_accept` payment, `payment_status` Completed,
   `receiver_email` vevencio121881@gmail.com, and an `item_name`
   matching a store product. Check the App Platform **Logs** — you
   should see the IPN arrive. (With sandbox mode off, a sandbox IPN
   will fail verification, which is expected — set
   `PAYPAL_SANDBOX=true` while testing, then remove it.)
2. **Live, draft-only.** Set `AUTO_CONFIRM=false` in DigitalOcean,
   then buy one **cap** yourself on the store with a real payment.
   Check the App Platform logs and the Printful dashboard: a
   **Draft** order should appear with the right product, size and
   shipping address. Do NOT confirm it yet — cancel it in Printful
   if you do not want it printed. Then buy one **tee** yourself:
   no Printful order should appear, and Caleb should get the order
   email — ask him to confirm it arrived. This proves the whole chain
   (store → PayPal → backend → Caleb / Printful) with no money spent
   on printing.
3. **Go live.** Set `AUTO_CONFIRM=true` (and remove
   `PAYPAL_SANDBOX` if you set it). From now on, a paid cap order is
   created in Printful and confirmed automatically when its total
   is within the $100 cap, and a paid tee/hoodie order is emailed to
   Caleb.
4. **Check orders:** open `__FULFILLMENT_URL__/orders` (add
   `?token=...` if you set ADMIN_TOKEN) to see every IPN handled —
   `emailed_caleb` for tees/hoodies, `confirmed`/`draft` for caps —
   or look in the Printful dashboard → Orders.

### Step 7 — Going forward

- **If you change a store price**, add the new price to `config.js`
  and redeploy, or orders at the new price will be left as drafts.
- **If you add a product**, add it to `config.js` with its sync
  variant ids and redeploy.
- **If Printful changes a product** (new template, new variant),
  re-run `get-variant-ids.js` and update `config.js`.
- **Watch the first few orders.** Check the App Platform logs and
  the Printful dashboard until you trust it.

## Safety built into the backend

- **Draft-first (cap):** every cap order is created as a draft, then confirmed
  only after Printful's costs are calculated and the total is within
  the cap.
- **Spending cap:** `AUTO_CONFIRM_MAX_TOTAL` (default $100). Above
  it, the cap order stays a draft. Turn auto-confirm off entirely with
  `AUTO_CONFIRM=false`.
- **IPN verification:** every IPN is posted back to PayPal; only a
  `VERIFIED` answer is acted on. A fake/spoofed IPN is ignored.
- **Payment checks:** only `Completed` payments, only to
  `vevencio121881@gmail.com`, only in USD, and only for an amount the
  store charges for that product. Anything else is logged and left
  alone (no Printful order, no Caleb email).
- **Dedupe:** PayPal retries an IPN up to 15 times over 4 days if
  your server does not answer. The backend records each `txn_id`
  and ignores repeats, so a retry can never create a second
  Printful order or a second email to Caleb.
- **Amount mismatch (Caleb):** a tee/hoodie paid at the wrong amount
  still emails Caleb, but flagged `NEEDS REVIEW —` in the subject
  with a warning line showing paid vs expected, so he checks with
  Vevencio before printing.
- **Per-route gating:** a tee/hoodie order answers 500 (so PayPal
  retries) when Gmail is not configured, and a cap order answers 500
  when the Printful key is not set — an order is never silently lost
  because a service is missing.
- **No secrets in code:** the Printful key and the Gmail app password
  live only in DigitalOcean environment variables. Never commit them
  to GitHub or paste them in chat.

## Troubleshooting

| Symptom | Likely cause / fix |
| --- | --- |
| `printful_configured: false` on the status page | `PRINTFUL_API_KEY` is not set (or not saved) in DigitalOcean. Set it as a SECRET and redeploy. |
| `caleb_email_configured: false` on the status page | `GMAIL_APP_PASSWORD` is not set (or not saved) in DigitalOcean. Create the app password (step 1b), set it as a SECRET and redeploy. |
| Tee/hoodie order never reaches Caleb | Check the status page first: if `caleb_email_configured` is false, see above. If true, check the App Platform logs for `failed to email Blank Canvas order` — a wrong app password shows as an auth error; delete it in Google and make a fresh one (step 1b). The order is NOT lost: PayPal retries the IPN, and the backend answers 500 until the email goes through. |
| Order shows `emailed_caleb_amount_mismatch` | The customer paid an amount not listed in `config.js` for that product. Caleb's email is flagged `NEEDS REVIEW —` — check with him before he prints. Add the price to `config.js` and redeploy if the price changed. |
| No IPN arrives at all | `notify_url` is missing/wrong on the store button, or the account-level IPN URL is not set. Check step 5 and the app URL. Test with PayPal's IPN Simulator. |
| IPN logged as `invalid_ipn` | PayPal did not verify it. If you were testing with sandbox, set `PAYPAL_SANDBOX=true` (and remove it for live). |
| `unknown_product` / `unmapped_variant` | The `custom` field or `item_name` did not match `config.js`, or a size has no sync variant id. Check the product id/size and fill in the missing variant id. |
| Order left as draft, "amount does not match" | The customer paid a price not listed in `config.js` for that product. Add the price and redeploy, then confirm the draft in Printful. |
| Order left as draft, "above auto-confirm cap" | Printful's total was over $100. Review it in Printful and confirm it there if it is correct, or raise the cap. |
| `Printful ... failed: 401` | Bad or expired API key, or the token lacks the `orders` scope. Regenerate the token (step 1). |
| `Printful ... failed: 404` on `/store/products` | Wrong store / token for a different store. Check the token is for the Manual/API store. |
| App shows "not found" / crashes on deploy | Check the App Platform build logs. Common cause: the source directory is not `fulfillment`, or `package.json` is missing. |

## What still needs Vevencio

1. **Gmail app password** (step 1b) — create it, keep it out of chat.
2. **Printful API key** (step 1) — generate it, keep it out of chat.
3. **Deploy on DigitalOcean** and set the secrets (steps 3–4).
   This creates the $5/month charge.
4. **Wire the PayPal buttons** with `notify_url` + `custom`
   (step 5) and commit the store file.
5. **Test** (step 6): sandbox IPN, then a live draft-only cap order
   plus a live tee order to confirm Caleb gets the email, then go live.
6. **Settle with Caleb** (outside this backend): how he gets paid for
   each order, and who covers the shipping. The order email carries
   no payment or shipping terms — only the order facts.

## What this does NOT cover

- The **multi-item cart checkout** on the store (it only downloads
  an order summary; card payment is not live there). Only the
  per-product **Buy Now with PayPal** buttons are auto-fulfilled.
- **DistroKid Direct / Gelato** items — those already fulfill
  automatically through DistroKid and are untouched by this backend.
- **Coming Soon items** (shoes, boots, safety glasses, AP230 mount)
  — they are not in Printful and cannot be auto-fulfilled.
- **Refunds / cancellations** — handle those in PayPal and Printful
  directly; this backend only creates orders from completed payments.
