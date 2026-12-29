// Everything that has to be decided to sell the extension, in one place. The
// extension, the website and the packaging script all read this file.
//
// While checkoutUrl or productId is empty the extension is in early access:
// every feature works, no price is shown and nothing can be bought. Whoever has
// it by then keeps everything for free when the sale starts (lib/pro.js).
const WLM_CONFIG = {
  brand: 'Sash',

  // Gumroad: the product page, and the product ID shown under "License keys".
  checkoutUrl: '',
  productId: '',
  priceLabel: '$15',
  trialDays: 14,
  refundDays: 14,
  // How many times one key can be activated (reinstalling counts).
  maxActivations: 10,
  verifyUrl: 'https://api.gumroad.com/v2/licenses/verify',

  // Where the program for Windows that opens other programs can be downloaded:
  // helper/windows. While this is empty the extension does not mention it.
  programsUrl: '',
  // Given by the Chrome Web Store at the first upload. Sash Programs answers only
  // the extension that has it.
  extensionId: '',

  // Shown on the website and in the extension. The store and EU law want buyers
  // to know who sells and how to reach them.
  siteUrl: 'https://sash-extension.vercel.app',
  storeUrl: '',
  sellerName: '',
  contactEmail: '',
};

if (typeof module !== 'undefined') module.exports = WLM_CONFIG;
