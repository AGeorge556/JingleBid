export type IdeaFor = "guy" | "girl" | "anyone";

interface Shop {
  name: string;
  instagram: string;
  delivery: string; // what the shop itself states
}

const MARKETCHINO: Shop = { name: "Marketchino", instagram: "https://www.instagram.com/marketchino/", delivery: "2 to 5 working days in Cairo" };
const CALMA: Shop = { name: "Calma", instagram: "https://www.instagram.com/calmaa_eg/", delivery: "2 to 5 working days, or pick up in Zayed or October" };
const HOMEPRO: Shop = { name: "HomePro", instagram: "https://www.instagram.com/homepro.eg/", delivery: "same day in Cairo and Giza if ordered before 1 PM, 90 EGP" };
const STEELIXE: Shop = { name: "Steelixe", instagram: "https://www.instagram.com/steelixe/", delivery: "3 to 5 working days" };
const DI_PELLE: Shop = { name: "Di Pelle", instagram: "https://www.instagram.com/_dipelle/", delivery: "ask the shop how long it takes" };
const TOTEM: Shop = { name: "Totem Gift", instagram: "https://www.instagram.com/totemgift/", delivery: "2 to 4 working days, 100 EGP. Choose Standard, not Engraved" };
const SNACKS: Shop = { name: "Snacks Roastery", instagram: "https://www.instagram.com/snacksroastery", delivery: "24 to 48 hours in Cairo and Giza" };

export interface Idea {
  for: IdeaFor;
  title: string;
  shop: Shop;
  price: number; // EGP, before delivery
  was?: number; // struck-through price on the shop's page
  url: string;
}

const marketchino = (path: string) => `https://www.marketchino.com/en/${path}.html`;

/** The day every link and price below was last read on the shop's own page. */
export const IDEAS_CHECKED = "13 December";

export const IDEAS: Idea[] = [
  { for: "guy", title: "Genuine leather wallet, 15 card slots", shop: DI_PELLE, price: 450, url: "https://dipelle.net/en/products/dipelle-mens-genuine-leather-wallet-bifold-wallet-with-2-id-window-genuine/black" },
  { for: "guy", title: "Thermal mug, 550 ml", shop: MARKETCHINO, price: 495, url: marketchino("thermal-mug-50710") },
  { for: "guy", title: "Magnetic chess set in a metal box", shop: MARKETCHINO, price: 380, url: marketchino("large-chess-game49812") },
  { for: "guy", title: "Alarm clock with a torch", shop: MARKETCHINO, price: 325, url: marketchino("alarm-clock50628") },
  { for: "guy", title: "Leather-cover notebook", shop: MARKETCHINO, price: 270, url: marketchino("daily-notebook-49535") },
  { for: "guy", title: "Foldable phone stand for the desk", shop: MARKETCHINO, price: 460, url: marketchino("stand48477") },
  { for: "guy", title: "Beard oil, citrus and bergamot", shop: MARKETCHINO, price: 350, url: marketchino("signature-beard-oil-30ml50938") },
  { for: "guy", title: "Black pen duo in a tin", shop: TOTEM, price: 450, url: "https://www.totemgift.com/products/stealth-black-pen-duo" },
  { for: "guy", title: "Flat steel bracelet", shop: STEELIXE, price: 300, was: 450, url: "https://steelixe.com/products/flat-serpentine-bracelet" },
  { for: "guy", title: "Steel curb bracelet", shop: STEELIXE, price: 450, url: "https://steelixe.com/products/classic-bracelet" },
  { for: "guy", title: "Star pendant necklace", shop: STEELIXE, price: 490, url: "https://steelixe.com/products/lode-star-necklace" },

  { for: "girl", title: "Dotted ceramic mug and plate", shop: MARKETCHINO, price: 325, was: 365, url: marketchino("mug-301") },
  { for: "girl", title: "Niacinamide face serum", shop: MARKETCHINO, price: 360, was: 410, url: marketchino("niacinamide-serum-30-ml49145") },
  { for: "girl", title: "Matcha body scrub", shop: MARKETCHINO, price: 230, url: marketchino("matcha-mood-body-scrub-250ml47784") },
  { for: "girl", title: "Amber body whip", shop: MARKETCHINO, price: 185, url: marketchino("mystic-amber-body-whip-50ml47778") },
  { for: "girl", title: "Strawberry lip balm", shop: MARKETCHINO, price: 150, url: marketchino("lipbalm-with-ceramides-strawberry-49486") },
  { for: "girl", title: "Secret pearl necklace, surprise design", shop: MARKETCHINO, price: 265, url: marketchino("necklace-random") },
  { for: "girl", title: "Plush winter socks, surprise design", shop: MARKETCHINO, price: 185, url: marketchino("plush-winter-socks50569") },
  { for: "girl", title: "Frost Christmas mug, red", shop: CALMA, price: 299, was: 350, url: "https://calma-eg.com/products/crm26014051" },
  { for: "girl", title: "Simba mug, light brown", shop: CALMA, price: 395, was: 450, url: "https://calma-eg.com/products/crm26014049" },

  { for: "anyone", title: "Christmas socks mug", shop: CALMA, price: 490, was: 650, url: "https://calma-eg.com/products/crm26014048" },
  { for: "anyone", title: "Leaves Christmas mug, pottery", shop: CALMA, price: 445, was: 550, url: "https://calma-eg.com/products/ptr26012044" },
  { for: "anyone", title: "Santa mug", shop: HOMEPRO, price: 335, was: 405, url: "https://homeproeg.com/products/santa-mug" },
  { for: "anyone", title: "Espresso cup and saucer", shop: TOTEM, price: 410, url: "https://www.totemgift.com/products/the-elegant-coffee-set" },
  { for: "anyone", title: "Chocolate-covered coffee beans, 250 g", shop: SNACKS, price: 210, url: "https://snacks-roastery.com/en/products/chocolate-coffee-beans" },
  { for: "anyone", title: "Tic-tac-toe table game", shop: MARKETCHINO, price: 195, url: marketchino("x-o-game49550") },
];

/** Offers and inspiration, as each shop posted them. */
export const OFFERS: { name: string; url: string; note: string }[] = [
  { name: "The Gift Club", url: "https://www.instagram.com/p/DgLTOl2kfRC/", note: "A whole post of Secret Santa ideas" },
  { name: "Calma", url: "https://www.instagram.com/p/Dgk_dn0Nqwx/", note: "Christmas mug bundles on offer" },
  { name: "Steelixe", url: "https://www.instagram.com/p/Dgx-AKwRS3a/", note: "A free gift with every order" },
  { name: "Snacks Roastery", url: "https://www.instagram.com/snacksroastery", note: "10% off a first order with code SAVE10" },
  { name: "Totem Gift", url: "https://www.instagram.com/totemgift/", note: "10% off a first order" },
  { name: "HITCH", url: "https://www.instagram.com/get_hitch", note: "Leather wallets, 10% off when you buy two" },
  { name: "Catmint", url: "https://www.instagram.com/catmint.eg/", note: "Candles and gift boxes made in Egypt" },
];
