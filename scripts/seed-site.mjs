// One-off seed of src/site.json for the print shop client's V1 (#1852). Every line is his own, from his public pages
// (docs/product/cases/fly-digital-print* in midasappai/midas). After the seed, src/site.json is the source: Midas edits it.
import { writeFileSync } from 'node:fs';
import { readTree } from './tree.mjs';

const CATS = [
  ['Banners', ['Banners (Vinyl)', 'Mesh Banner', 'Supersmooth Banner', 'Blockout Banner', 'Backlit Banner', 'Propylene & Styrene', 'Street Banners']],
  ['3M Products', ['Windows', 'Walls Graphics', 'Floors & Sidewalk', 'Vehicle Graphics']],
  ['Adhesives', ['Adhesive Vinyls', 'Adhesive Textiles', 'Adhesive Poster Paper', 'Cut Vinyl']],
  ['Paper & Other', ['Backlit Film', 'Poster Paper', 'Propylene & Styrene', 'Static Cling (Window Cling)', 'Wall Cover', 'Heat Transfer Graphics', 'Packaging Mock-Up']],
  ['Textiles', ['Canvas - Rolled', 'Canvas - Stretched', 'Textiles - Printed']],
  ['Rigids', ['Acrylic', 'Aluminum', 'Coroplast', 'Foam, PVC & Others', 'Magnetics', 'Propylene & Styrene', 'Giant Checks & Shakers', 'Mounted Products']],
  ['Displays+Prints', ['Retractables - Standard', 'Retractables - Deluxe', 'A Frame Signs', 'X Stands', 'Banner Stands', 'Flags', 'Trapeze Bars', 'Table Throws & Table Runners', 'Tradeshow Pop Up Displays', 'Canopy & Tents', 'Window Roller Shades', 'Custom Printed Luggage']],
  ['Hardware Only', ['Accessories', 'A Frames', 'Bars & Frames', 'Displays & Stands', 'Easels', 'Retractable Stands', 'X Stands']],
];
// Each category's own page (role "detail": reached from Home and Products, not the menu), his list line, and the
// product-tree slug of each subcategory, in his menu order.
const CAT_PAGE = {
  'Banners': ['/banners', "Wholesale Banner Printing to the print industry using high quality branded media and original manufacturer's inks.", ['wholesale-vinyl-banners', 'wholesale-banners-mesh-banner', 'wholesale-banners-supersmooth-banner', 'wholesale-banner-blockout-banner', 'wholesale-banners-backlit-banner', 'wholesale-propylene-styrene', 'wholesale-banners-street-banners']],
  '3M Products': ['/3m-products', null, ['wholesale-windows', 'wholesale-walls-graphics', 'wholesale-floors-sidewalk', 'wholesale-vehicle-graphics']],
  'Adhesives': ['/adhesives', "Wholesale Adhesive Vinyl to the print trade using high quality branded media and original manufacturer's inks.", ['wholesale-adhesive-vinyls', 'wholesale-adhesive-textiles', 'wholesale-adhesive-poster-paper', 'wholesale-cut-vinyl']],
  'Paper & Other': ['/paper-and-other', "Wholesale Large Format Paper Printing to the print trade using high quality branded media and original manufacturer's inks.", ['wholesale-backlit-film', 'wholesale-poster-paper', 'wholesale-propylene-styrene', 'wholesale-static-cling-window-cling', 'wholesale-wall-cover', 'wholesale-heat-transfer-graphics', 'packaging-mock-up']],
  'Textiles': ['/textiles', null, ['wholesale-canvas-rolled', 'wholesale-stretched-canvas', 'wholesale-printed-textiles']],
  'Rigids': ['/rigids', "Wholesale Foamboard Printing, Wholesale Coroplast printing to the print trade using high quality branded media and original manufacturer's inks.", ['acrylic', 'wholesale-aluminum-sheets', 'wholesale-coroplast', 'wholesale-printed-rigid-boards', 'wholesale-magnetics', 'wholesale-propylene-styrene', 'wholesale-giant-checks-shakers', 'wholesale-mounted-products']],
  'Displays+Prints': ['/displays-and-prints', null, ['wholesale-retractables-standard', 'wholesale-deluxe-retractable-stands', 'a-frame-signs', 'wholesale-x-stands', 'banner-stands', 'flags', 'wholesale-trapeze-bars', 'wholesale-table-throws', 'pop-up-displays', 'canopy-tents', 'window-roller-shades', 'custom-printed-luggage']],
  'Hardware Only': ['/hardware-only', "Wholesale Hardware for Displays for the print trade using high quality branded media and original manufacturer's inks.", ['accessories', 'a-frames', 'bars-frames', 'displays-stands', 'easels', 'retractable-stands', 'x-stands']],
};
const TREE = readTree(new URL('./product-tree.md', import.meta.url));
const ask = (product) => ({ label: 'Ask for a quote', page: '/get-a-quote', product });
const categoryPage = ([cat, subs]) => {
  const [path, line, slugs] = CAT_PAGE[cat];
  return { path, role: 'detail', title: cat, description: `${cat} from Fly Digital Print, El Monte: ${subs.join(', ')}. Trade only; ask for a quote.`, sections: [
    { kind: 'intro', tone: 'tint', eyebrow: TRADE, heading: cat, body: line ?? `${subs.join(', ')}.`, cta: quote, secondaryCta: { label: 'All products', page: '/products' } },
    { kind: 'menu', variant: 'list', itemLinks: true, groups: subs.map((sub, i) => {
      const tree = TREE[slugs[i]] ?? { items: [], partial: true };
      // His general line (e.g. "Banners (Vinyl)") lists items that also have their own line: each item shows once, under
      // the last line that lists it (Site Quality, #1852).
      const later = new Set(slugs.slice(i + 1).flatMap((s) => (TREE[s]?.items ?? []).map((it) => it.code)));
      const items = tree.items.filter(({ code }) => !later.has(code)).map(({ title, code }) => ({ title, text: `Item ${code}`, cta: ask(sub) }));
      return { title: sub, ...(tree.partial || !items.length ? { note: 'Ask us for the full range in this line.' } : {}), items: items.length ? items : [{ title: sub, cta: ask(sub) }] };
    }) },
  ] };
};
const products = [...new Set(CATS.flatMap(([, subs]) => subs))];
const quote = { label: 'Request a quote', page: '/get-a-quote' };
const TRADE = 'Trade Only - No Retail Customers Please';
const KEEP = ['Fly Digital Print reads what you send here, to answer you.', 'It is kept for up to a year, then deleted.'];
const HOURS = ['Monday - Friday 8:30AM - 6:00PM (PST)', 'Closed for Lunch: 12:30PM - 1:30PM (PST)', 'Closed on weekends'];
const contactItems = [
  { icon: 'phone', title: 'Phone', text: '626.448.7000', cta: { label: 'Call 626.448.7000', page: '/', href: 'tel:+16264487000' } },
  { icon: 'mail', title: 'Email', text: 'support@flydigitalprint.com' },
  { icon: 'pin', title: 'Address', text: '11400 Ramona Blvd. El Monte, CA 91731' },
  { icon: 'clock', title: 'Hours', text: HOURS.join(' · ') },
];

// The eight categories as a grid of links, one tap to each category page.
const catGrid = (heading, id) => ({ kind: 'highlights', variant: 'grid', ...(id ? { id } : {}), heading, items: CATS.map(([cat, subs]) => ({ icon: 'arrow', title: cat, text: subs.join(' · '), cta: { label: `See ${cat}`, page: CAT_PAGE[cat][0] } })) });

const site = {
  name: 'Fly Digital Print',
  tagline: 'Wholesale Large Format Printing & Displays.',
  language: 'en',
  badge: false,
  theme: { direction: 'corporate-trust' },
  navCta: quote,
  footerVariant: 'simple',
  footerLines: [TRADE, '11400 Ramona Blvd. El Monte, CA 91731 · 626.448.7000 · support@flydigitalprint.com', HOURS[0]],
  business: { phone: '626.448.7000', address: '11400 Ramona Blvd. El Monte, CA 91731', email: 'support@flydigitalprint.com' },
  labels: {
    placeholder: 'Placeholder: replace with your real details', formName: 'Your name', formEmail: 'Your email', formMessage: 'Your message',
    formSend: 'Send to Fly Digital Print', formInvalid: 'Please enter a valid email address.', formMessageRequired: 'Please write a message.',
    formMock: 'Thanks! This form is a demo (Midas Forms mock), so your message was not sent anywhere.', formSending: 'Sending…',
    formSent: 'Thank you. Fly Digital Print has your message and will reply by email or phone.',
    formFailed: 'Sorry, your message could not be sent. Please try again in a moment, or call 626.448.7000.',
    formRateLimited: 'You have sent several messages in a short time. Please wait a little and try again.',
    formCaptcha: 'Please complete the check above the button, then send again.',
    menu: 'Menu', skip: 'Skip to content', nav: 'Main', badge: 'Built with Midas', photo: 'Photo', map: 'Map', today: 'Today',
    artworkLabel: 'Artwork files (optional)', artworkHint: 'Up to 3 files, 50 MB each: PDF, AI, EPS, TIFF, PNG or JPG. Larger files: please email them to support@flydigitalprint.com.',
    artworkTooMany: 'Please attach up to 3 files. Everything else you typed is kept.', artworkTooLarge: 'Each file can be up to 50 MB. Everything else you typed is kept; please email larger files.',
    artworkNotAllowed: 'Please attach PDF, AI, EPS, TIFF, PNG or JPG files.',
    quoteJob: 'The job', quoteBusiness: 'Business name', quotePhone: 'Phone', quoteProduct: 'Product', quoteProductPick: 'Choose a product', quoteProductOther: 'Other',
    quoteWidth: 'Width (in)', quoteHeight: 'Height (in)', quoteMaterial: 'Material', quoteQuantity: 'Quantity', quoteFinishing: 'Finishing (Sewing, Velcro, etc.)',
    quoteWantedBy: 'Wanted by (optional)', quoteNotes: 'Notes', quoteInvalid: 'Please check the size, quantity, date and phone.', quoteSend: 'Request a quote',
    quoteSent: 'Thank you. Your quote request is with Fly Digital Print. Custom estimates are ready within 24 hours; we reply by email.',
    quoteFailed: 'Sorry, your quote request could not be sent. Please try again in a moment, or call 626.448.7000.',
    sampleBusiness: 'Business name', samplePhone: 'Phone', sampleAddress: 'Where to send the samples', sampleStreet: 'Street address', sampleStreet2: 'Address line 2 (optional)',
    sampleCity: 'City', sampleRegion: 'State', samplePostcode: 'Zip', sampleCountry: 'Country (optional)',
    sampleNotes: 'Which products or materials, and how many of each', sampleInvalid: 'Please give the street and the city, and check the zip and phone.',
  },
  pages: [
    { path: '/', title: 'Home', description: 'Fly Digital Print, El Monte: wholesale large format printing and displays for resellers and sign shops. Trade only.', sections: [
      { kind: 'intro', tone: 'tint', eyebrow: TRADE, heading: 'Wholesale Large Format Printing & Displays.', body: 'Banners, 3M window, wall, floor and vehicle graphics, adhesives, textiles, rigids and trade-show displays, printed in El Monte for resellers and sign shops.', cta: quote, secondaryCta: { label: 'See all products', page: '/products' } },
      { kind: 'highlights', variant: 'grid', heading: 'How we print', items: [
        { icon: 'clock', title: 'Turnaround', text: 'Standard 1-2 Business Days at 3:30pm / Next Day Turnaround at 12:30pm. *Rigids Turnaround 2-3 Business Days. Turnaround time is based off of when artworks are received, not by order date/time.' },
        { icon: 'spark', title: 'Colour', text: 'Artworks must be in CMYK color mode to get accurate printing. We Cannot Guarantee RGB and Pantone color accuracy.' },
        { icon: 'shield', title: 'Trade only', text: TRADE + '.' },
      ] },
      catGrid('What we print', 'products'),
      { kind: 'closing', tone: 'bold', heading: 'Send us the job', body: 'Custom estimates are ready within 24 hours and do not include shipping. Attach your print-ready files to the request.', cta: quote, secondaryCta: { label: 'Call 626.448.7000', page: '/', href: 'tel:+16264487000' } },
    ] },
    { path: '/products', title: 'Products', description: 'Every product Fly Digital Print prints, by category. Ask for a quote; trade only.', sections: [
      { kind: 'intro', tone: 'tint', eyebrow: TRADE, heading: 'Products', body: 'Eight categories, in the order of our menu. Pricing is for trade customers: ask for a quote on any item.', cta: quote },
      catGrid('Categories'),
      { kind: 'menu', variant: 'list', itemLinks: true, heading: 'Every line, by category', groups: CATS.map(([cat, subs]) => ({ title: cat, items: subs.map((s) => ({ title: s, cta: ask(s) })) })) },
    ] },
    ...CATS.map(categoryPage),
    { path: '/get-a-quote', title: 'Get a quote', description: 'Request a custom estimate from Fly Digital Print. Trade only.', sections: [
      { kind: 'contact', variant: 'form', eyebrow: TRADE, heading: 'Request a quote', body: 'Custom estimates are ready within 24 hours. Estimates do not include shipping.', items: contactItems.slice(0, 2), quote: { artwork: true, fields: { products } }, collection: { heading: 'Your details', lines: KEEP } },
    ] },
    { path: '/samples', title: 'Samples', description: 'Ask Fly Digital Print about samples of its materials.', sections: [
      { kind: 'contact', variant: 'form', heading: 'Ask us about samples', body: 'Tell us which materials you would like to see, and where to send them.', items: contactItems.slice(0, 2), sample: { address: true }, collection: { heading: 'Your details', lines: KEEP } },
    ] },
    { path: '/contact', title: 'Contact', description: 'Fly Digital Print, 11400 Ramona Blvd. El Monte, CA 91731. 626.448.7000.', sections: [
      { kind: 'contact', variant: 'form', heading: 'Contact us', items: contactItems, collection: { heading: 'Your details', lines: KEEP } },
    ] },
  ],
};
// The template wants page paths and page links without a leading slash ("" is Home, "products" a page): App.tsx builds
// relative links from them, so a slash gives "../..//page/" and breaks the site when served from a folder (Site Quality, #1852).
const stripSlash = (o) => {
  if (Array.isArray(o)) o.forEach(stripSlash);
  else if (o && typeof o === 'object') for (const k of Object.keys(o)) {
    if ((k === 'path' || k === 'page') && typeof o[k] === 'string') o[k] = o[k].replace(/^\/+/, '');
    else stripSlash(o[k]);
  }
};
stripSlash(site.pages); stripSlash(site.navCta);
writeFileSync(new URL('../src/site.json', import.meta.url), JSON.stringify(site, null, 2) + '\n');
console.log('pages', site.pages.length, 'products', products.length);
