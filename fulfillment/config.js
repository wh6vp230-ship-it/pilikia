// Pilikia store — automatic fulfillment config.
//
// HOW TO FILL THIS IN
// --------------------
// 1. Get your Printful API key (Printful Dashboard > Settings > API).
// 2. Run the helper (it only READS, it never orders anything):
//        PRINTFUL_API_KEY=your_key_here node get-variant-ids.js
//    It prints every product in your Printful store with its sync variant IDs.
// 3. For each store product below, copy the sync_variant_id for each size
//    into the matching slot. A sync_variant_id is a NUMBER (e.g. 1234567890).
//    Leave a slot as null if that size does not exist in Printful.
// 4. Save, commit, push — App Platform redeploys automatically.
//
// PRICES
// ------
// "prices" lists every amount (USD) the store has charged for that product:
// the current sale price first, then the regular price, then the XL/2XL price. PayPal sends the
// amount the customer actually paid; the backend only auto-confirms a
// Printful order when the paid amount matches one of these. If you change
// a price on the store, add the new price here (and redeploy) or orders
// will be left as drafts in Printful for you to review instead of
// auto-confirming.

module.exports = {
  // PayPal account that must receive the payment. If an IPN arrives for a
  // different receiver, the backend ignores it (no Printful order).
  paypalReceiverEmail: "vevencio121881@gmail.com",

  // Safety cap (USD). The backend will only auto-confirm a Printful order
  // when Printful's total (product + shipping + tax) is at or below this.
  // Above it, the order stays a DRAFT in Printful for you to review.
  autoConfirmMaxTotal: 100,

  // Printful shipping method for every order: STANDARD, EXPRESS or OVERNIGHT.
  printfulShipping: "STANDARD",

  // Who fulfills each store product.
  //   "caleb"    — Blank Canvas (Caleb, digital@blankcanvascustom.com)
  //                prints the item and ships it to the customer. The
  //                backend emails him the order instead of touching
  //                Printful. Decided Dec 7, 2026.
  //   "printful" — the existing Printful flow (draft first, auto-confirm
  //                within the safety cap). The cap and beanie stay here
  //                because they are embroidered, which Blank Canvas does
  //                not do; the mug and bottle are printed by Printful too.
  calebEmail: "digital@blankcanvascustom.com",

  fulfillBy: {
    tee: "caleb",
    "phd-vintage": "caleb",
    "phd-reddirt": "caleb",
    hoodie: "caleb",
    "phd-vintage-hoodie": "caleb",
    "phd-reddirt-hoodie": "caleb",
    cap: "printful",
    beanie: "printful",
    mug: "printful",
    bottle: "printful",
  },

  // Store product id -> Printful sync variant ids.
  // The store product ids are the ones in pilikia-store.html (PRODUCTS list).
  // The cap has one size only, so its variant key is the colour (Cranberry / Stone).
  // Same for the bottle (Black / White). The mug has no size or colour, so
  // its variant key is "One size" (the backend's default when no option is sent).
  products: {
    tee: {
      name: "Unisex T-Shirt",
      prices: [25.2, 28.0, 38.0],
      variants: { S: 5683314889, M: 5683314890, L: 5683314891, XL: 5683314892, "2XL": 5683314893 },
    },
    "phd-vintage": {
      name: "(P,H,D) Vintage Tee",
      prices: [25.2, 28.0, 38.0],
      variants: { S: 5683315328, M: 5683315329, L: 5683315330, XL: 5683315331, "2XL": 5683315332 },
    },
    "phd-reddirt": {
      name: "(P,H,D) Red Dirt Road Tee",
      prices: [25.2, 28.0, 38.0],
      variants: { S: 5683315975, M: 5683315976, L: 5683315977, XL: 5683315978, "2XL": 5683315979 },
    },
    hoodie: {
      name: "Classic Unisex Pullover Hoodie",
      prices: [45.0, 50.0, 60.0],
      variants: { S: 5683316596, M: 5683316597, L: 5683316598, XL: 5683316599, "2XL": 5683316600 },
    },
    "phd-vintage-hoodie": {
      name: "(P,H,D) Vintage Hoodie",
      prices: [45.0, 50.0, 60.0],
      variants: { S: 5683316990, M: 5683316991, L: 5683316992, XL: 5683316993, "2XL": 5683316994 },
    },
    "phd-reddirt-hoodie": {
      name: "(P,H,D) Red Dirt Road Hoodie",
      prices: [45.0, 50.0, 60.0],
      variants: { S: 5683323461, M: 5683323462, L: 5683323463, XL: 5683323464, "2XL": 5683323465 },
    },
    cap: {
      name: "‘A‘ohe Pilikia Ball Cap",
      prices: [28.8, 32.0],
      variants: { Cranberry: 5683320182, Stone: 5683322949 },
    },
    beanie: {
      name: "‘A‘ohe Pilikia Cuffed Beanie",
      prices: [25.0],
      variants: { "One size": 5701975780 },
    },
    mug: {
      name: "‘A‘ohe Pilikia Mug",
      prices: [18.0],
      variants: { "One size": 5705761885 },
    },
    bottle: {
      name: "‘A‘ohe Pilikia Water Bottle",
      prices: [45.0],
      variants: { Black: 5705769954, White: 5705769955 },
    },
  },
};
