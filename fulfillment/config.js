// Pilikia store — automatic fulfillment config.
//
// Colour + size options (added Dec 14, 2026):
// - "variants" maps Colour -> Size -> Printful SYNC variant id for the
//   colours that exist as sync products in the Printful store
//   (Black tees, Dark Chocolate hoodies, Cranberry/Stone cap,
//   Black beanie, mug, bottle). Orders for those use sync_variant_id,
//   exactly as before.
// - "catalogVariants" maps Colour -> Size -> Printful CATALOG variant
//   id for every colour the store offers. When a colour has no sync
//   variant, the backend orders by catalog variant_id + "printFiles"
//   (the same artwork file ids the sync products use, with explicit
//   print position). This payload shape was validated against
//   Printful's /orders/estimate-costs on Dec 14, 2026 for tee front,
//   tee front_large, hoodie front, hoodie back, cap embroidery and
//   beanie embroidery. No test order has been placed.
// - AP logo print position: 900x900px = 6x6 inches at 150dpi,
//   top-left of the print area. PHD artwork: 1800x1800px = 12x12in.
// - A colour/size with neither mapping is rejected as
//   "unmapped variant" and needs manual review; nothing is ordered.
//
// PRICES: "prices" lists every amount (USD) the store charges for that
// product (sale, regular, XL/2XL). Colour does not change the price.
// PayPal amount must match one of these or the order stays a draft.

module.exports = {
  paypalReceiverEmail: "vevencio121881@gmail.com",
  autoConfirmMaxTotal: 100,
  printfulShipping: "STANDARD",
  fulfillBy: {
    "tee": "printful",
    "phd-vintage": "printful",
    "phd-reddirt": "printful",
    "hoodie": "printful",
    "phd-vintage-hoodie": "printful",
    "phd-reddirt-hoodie": "printful",
    "cap": "printful",
    "beanie": "printful",
    "mug": "printful",
    "bottle": "printful",
    "phd-sticker-5x3": "printful",
  },
  products: {
    "tee": {
      name: "Unisex T-Shirt",
      prices: [25.2, 28.0, 38.0],
      defaultColor: "Black",
      colors: ["Black", "White", "Navy", "Forest", "Maroon", "Military Green", "True Royal", "Red", "Brown", "Dark Grey Heather"],
      variants: {"Black": {"S": 5683314889, "M": 5683314890, "L": 5683314891, "XL": 5683314892, "2XL": 5683314893}},
      catalogVariants: {"Black": {"S": 4016, "M": 4017, "L": 4018, "XL": 4019, "2XL": 4020}, "White": {"S": 4011, "M": 4012, "L": 4013, "XL": 4014, "2XL": 4015}, "Navy": {"S": 4111, "M": 4112, "L": 4113, "XL": 4114, "2XL": 4115}, "Forest": {"S": 8451, "M": 8452, "L": 8453, "XL": 8454, "2XL": 8455}, "Maroon": {"S": 4106, "M": 4107, "L": 4108, "XL": 4109, "2XL": 4110}, "Military Green": {"S": 17203, "M": 17204, "L": 17205, "XL": 17206, "2XL": 17209}, "True Royal": {"S": 4171, "M": 4172, "L": 4173, "XL": 4174, "2XL": 4175}, "Red": {"S": 4141, "M": 4142, "L": 4143, "XL": 4144, "2XL": 4145}, "Brown": {"S": 4046, "M": 4047, "L": 4048, "XL": 4049, "2XL": 4050}, "Dark Grey Heather": {"S": 8460, "M": 8461, "L": 8462, "XL": 8463, "2XL": 8464}},
      printFiles: [{"type": "front", "id": 1146853888, "position": {"area_width": 1800, "area_height": 2400, "width": 900, "height": 900, "top": 150, "left": 0, "limit_to_print_area": true}}],
    },
    "phd-vintage": {
      name: "(P,H,D) Vintage Tee",
      prices: [25.2, 28.0, 38.0],
      defaultColor: "Black",
      colors: ["Black", "Navy", "Forest", "Maroon", "Military Green", "True Royal", "Red", "Brown", "Dark Grey Heather"],
      variants: {"Black": {"S": 5683315328, "M": 5683315329, "L": 5683315330, "XL": 5683315331, "2XL": 5683315332}},
      catalogVariants: {"Black": {"S": 4016, "M": 4017, "L": 4018, "XL": 4019, "2XL": 4020}, "Navy": {"S": 4111, "M": 4112, "L": 4113, "XL": 4114, "2XL": 4115}, "Forest": {"S": 8451, "M": 8452, "L": 8453, "XL": 8454, "2XL": 8455}, "Maroon": {"S": 4106, "M": 4107, "L": 4108, "XL": 4109, "2XL": 4110}, "Military Green": {"S": 17203, "M": 17204, "L": 17205, "XL": 17206, "2XL": 17209}, "True Royal": {"S": 4171, "M": 4172, "L": 4173, "XL": 4174, "2XL": 4175}, "Red": {"S": 4141, "M": 4142, "L": 4143, "XL": 4144, "2XL": 4145}, "Brown": {"S": 4046, "M": 4047, "L": 4048, "XL": 4049, "2XL": 4050}, "Dark Grey Heather": {"S": 8460, "M": 8461, "L": 8462, "XL": 8463, "2XL": 8464}},
      printFiles: [{"type": "front_large", "id": 1121056966, "position": {"area_width": 2250, "area_height": 2700, "width": 1800, "height": 1800, "top": 300, "left": 225, "limit_to_print_area": true}}],
    },
    "phd-reddirt": {
      name: "(P,H,D) Red Dirt Road Tee",
      prices: [25.2, 28.0, 38.0],
      defaultColor: "Black",
      colors: ["Black", "Navy", "Forest", "Maroon", "Military Green", "True Royal", "Red", "Brown", "Dark Grey Heather"],
      variants: {"Black": {"S": 5683315975, "M": 5683315976, "L": 5683315977, "XL": 5683315978, "2XL": 5683315979}},
      catalogVariants: {"Black": {"S": 4016, "M": 4017, "L": 4018, "XL": 4019, "2XL": 4020}, "Navy": {"S": 4111, "M": 4112, "L": 4113, "XL": 4114, "2XL": 4115}, "Forest": {"S": 8451, "M": 8452, "L": 8453, "XL": 8454, "2XL": 8455}, "Maroon": {"S": 4106, "M": 4107, "L": 4108, "XL": 4109, "2XL": 4110}, "Military Green": {"S": 17203, "M": 17204, "L": 17205, "XL": 17206, "2XL": 17209}, "True Royal": {"S": 4171, "M": 4172, "L": 4173, "XL": 4174, "2XL": 4175}, "Red": {"S": 4141, "M": 4142, "L": 4143, "XL": 4144, "2XL": 4145}, "Brown": {"S": 4046, "M": 4047, "L": 4048, "XL": 4049, "2XL": 4050}, "Dark Grey Heather": {"S": 8460, "M": 8461, "L": 8462, "XL": 8463, "2XL": 8464}},
      printFiles: [{"type": "front_large", "id": 1121063776, "position": {"area_width": 2250, "area_height": 2700, "width": 1800, "height": 1800, "top": 300, "left": 225, "limit_to_print_area": true}}],
    },
    "hoodie": {
      name: "Classic Unisex Pullover Hoodie",
      prices: [45.0, 50.0, 60.0],
      defaultColor: "Dark Chocolate",
      colors: ["Dark Chocolate", "Black", "White", "Navy", "Forest Green", "Maroon", "Military Green", "Royal", "Red", "Charcoal", "Sport Grey"],
      variants: {"Dark Chocolate": {"S": 5683316596, "M": 5683316597, "L": 5683316598, "XL": 5683316599, "2XL": 5683316600}},
      catalogVariants: {"Dark Chocolate": {"S": 5554, "M": 5555, "L": 5556, "XL": 5557, "2XL": 5558}, "Black": {"S": 5530, "M": 5531, "L": 5532, "XL": 5533, "2XL": 5534}, "White": {"S": 5522, "M": 5523, "L": 5524, "XL": 5525, "2XL": 5526}, "Navy": {"S": 5594, "M": 5595, "L": 5596, "XL": 5597, "2XL": 5598}, "Forest Green": {"S": 20570, "M": 20571, "L": 20572, "XL": 20573, "2XL": 20574}, "Maroon": {"S": 5586, "M": 5587, "L": 5588, "XL": 5589, "2XL": 5590}, "Military Green": {"S": 12989, "M": 12990, "L": 12991, "XL": 12992, "2XL": 12993}, "Royal": {"S": 16850, "M": 16851, "L": 16852, "XL": 16853, "2XL": 16854}, "Red": {"S": 5538, "M": 5539, "L": 5540, "XL": 5541, "2XL": 5542}, "Charcoal": {"S": 16859, "M": 16860, "L": 16861, "XL": 16862, "2XL": 16863}, "Sport Grey": {"S": 5610, "M": 5611, "L": 5612, "XL": 5613, "2XL": 5614}},
      printFiles: [{"type": "front", "id": 1146853888, "position": {"area_width": 2100, "area_height": 2100, "width": 900, "height": 900, "top": 0, "left": 0, "limit_to_print_area": true}}],
    },
    "phd-vintage-hoodie": {
      name: "(P,H,D) Vintage Hoodie",
      prices: [45.0, 50.0, 60.0],
      defaultColor: "Dark Chocolate",
      colors: ["Dark Chocolate", "Black", "Navy", "Forest Green", "Maroon", "Military Green", "Royal", "Red", "Charcoal"],
      variants: {"Dark Chocolate": {"S": 5683316990, "M": 5683316991, "L": 5683316992, "XL": 5683316993, "2XL": 5683316994}},
      catalogVariants: {"Dark Chocolate": {"S": 5554, "M": 5555, "L": 5556, "XL": 5557, "2XL": 5558}, "Black": {"S": 5530, "M": 5531, "L": 5532, "XL": 5533, "2XL": 5534}, "Navy": {"S": 5594, "M": 5595, "L": 5596, "XL": 5597, "2XL": 5598}, "Forest Green": {"S": 20570, "M": 20571, "L": 20572, "XL": 20573, "2XL": 20574}, "Maroon": {"S": 5586, "M": 5587, "L": 5588, "XL": 5589, "2XL": 5590}, "Military Green": {"S": 12989, "M": 12990, "L": 12991, "XL": 12992, "2XL": 12993}, "Royal": {"S": 16850, "M": 16851, "L": 16852, "XL": 16853, "2XL": 16854}, "Red": {"S": 5538, "M": 5539, "L": 5540, "XL": 5541, "2XL": 5542}, "Charcoal": {"S": 16859, "M": 16860, "L": 16861, "XL": 16862, "2XL": 16863}},
      printFiles: [{"type": "back", "id": 1121056966, "position": {"area_width": 1800, "area_height": 2400, "width": 1800, "height": 1800, "top": 300, "left": 0, "limit_to_print_area": true}}],
    },
    "phd-reddirt-hoodie": {
      name: "(P,H,D) Red Dirt Road Hoodie",
      prices: [45.0, 50.0, 60.0],
      defaultColor: "Dark Chocolate",
      colors: ["Dark Chocolate", "Black", "Navy", "Forest Green", "Maroon", "Military Green", "Royal", "Red", "Charcoal"],
      variants: {"Dark Chocolate": {"S": 5683323461, "M": 5683323462, "L": 5683323463, "XL": 5683323464, "2XL": 5683323465}},
      catalogVariants: {"Dark Chocolate": {"S": 5554, "M": 5555, "L": 5556, "XL": 5557, "2XL": 5558}, "Black": {"S": 5530, "M": 5531, "L": 5532, "XL": 5533, "2XL": 5534}, "Navy": {"S": 5594, "M": 5595, "L": 5596, "XL": 5597, "2XL": 5598}, "Forest Green": {"S": 20570, "M": 20571, "L": 20572, "XL": 20573, "2XL": 20574}, "Maroon": {"S": 5586, "M": 5587, "L": 5588, "XL": 5589, "2XL": 5590}, "Military Green": {"S": 12989, "M": 12990, "L": 12991, "XL": 12992, "2XL": 12993}, "Royal": {"S": 16850, "M": 16851, "L": 16852, "XL": 16853, "2XL": 16854}, "Red": {"S": 5538, "M": 5539, "L": 5540, "XL": 5541, "2XL": 5542}, "Charcoal": {"S": 16859, "M": 16860, "L": 16861, "XL": 16862, "2XL": 16863}},
      printFiles: [{"type": "back", "id": 1121063776, "position": {"area_width": 1800, "area_height": 2400, "width": 1800, "height": 1800, "top": 300, "left": 0, "limit_to_print_area": true}}],
    },
    "cap": {
      name: "‘A‘ohe Pilikia Ball Cap",
      prices: [28.8, 32.0],
      defaultColor: "Cranberry",
      colors: ["Cranberry", "Stone", "Black", "Navy", "Dark Grey", "Khaki", "Spruce", "White", "Light Blue", "Pink", "Green Camo"],
      variants: {"Cranberry": {"One size": 5683320182}, "Stone": {"One size": 5683322949}},
      catalogVariants: {"Cranberry": {"One size": 12735}, "Stone": {"One size": 7859}, "Black": {"One size": 7854}, "Navy": {"One size": 7857}, "Dark Grey": {"One size": 12736}, "Khaki": {"One size": 7855}, "Spruce": {"One size": 8745}, "White": {"One size": 7853}, "Light Blue": {"One size": 7856}, "Pink": {"One size": 7858}, "Green Camo": {"One size": 9794}},
      printFiles: [{"type": "embroidery_front_large", "id": 1146854040}],
      printOptions: [{"id": "thread_colors_front_large", "value": ["#e25c27", "#ffcc00", "#cc3333", "#000000"]}, {"id": "thread_colors_3d_front_large", "value": ["#e25c27", "#ffcc00", "#cc3333", "#000000"]}],
    },
    "beanie": {
      name: "‘A‘ohe Pilikia Cuffed Beanie",
      prices: [25.0],
      defaultColor: "Black",
      colors: ["Black", "Navy", "Dark Grey", "Brown", "Olive", "Red", "Royal", "Spruce", "Heather Grey", "White", "Gold", "Baby Pink"],
      variants: {"Black": {"One size": 5701975780}},
      catalogVariants: {"Black": {"One size": 8936}, "Navy": {"One size": 8940}, "Dark Grey": {"One size": 12881}, "Brown": {"One size": 12880}, "Olive": {"One size": 17495}, "Red": {"One size": 8939}, "Royal": {"One size": 17496}, "Spruce": {"One size": 8941}, "Heather Grey": {"One size": 8937}, "White": {"One size": 8938}, "Gold": {"One size": 12882}, "Baby Pink": {"One size": 17494}},
      printFiles: [{"type": "default", "id": 1146854040}],
      printOptions: [{"id": "thread_colors", "value": ["#000000", "#cc3333", "#ffcc00", "#e25c27", "#e25c27", "#cc3333"]}, {"id": "thread_colors_3d", "value": ["#000000", "#cc3333", "#ffcc00", "#e25c27", "#e25c27", "#cc3333"]}],
    },
    "mug": {
      name: "‘A‘ohe Pilikia Mug",
      prices: [18.0],
      defaultColor: "White",
      colors: ["White"],
      variants: {"White": {"One size": 5705761885}},
      catalogVariants: {},
      printFiles: [],
    },
    "bottle": {
      name: "‘A‘ohe Pilikia Water Bottle",
      prices: [45.0],
      defaultColor: "Black",
      colors: ["Black", "White"],
      variants: {"Black": {"One size": 5705769954}, "White": {"One size": 5705769955}},
      catalogVariants: {},
      printFiles: [],
    },
    "phd-sticker-5x3": {
      name: "PHD Poor Hungry and Determined Sticker",
      prices: [15.0],
      defaultColor: "Satin",
      colors: ["Satin"],
      variants: {},
      catalogVariants: {"Satin": {"One size": 24967}},
      printFiles: [{"type": "default", "url": "https://aohepilikia.org/phd-sticker-printful.png"}],
    },
  },
};
