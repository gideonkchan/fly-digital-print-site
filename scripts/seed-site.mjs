// One-off seed of src/site.json for the print shop client's V1 (#1852). Every line is his own, from his public pages
// (docs/product/cases/fly-digital-print* in midasappai/midas). After the seed, src/site.json is the source: Midas edits it.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { readTree, clean } from './tree.mjs';
// His FAQ, artwork setup and reprint policy text, read from his pages (raw/pages in the case docs) once.
const INFO = JSON.parse(readFileSync(new URL('./info.json', import.meta.url), 'utf8'));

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
// Lab Quality (low): sizes read small to large (see bySize). A size is a pair or a width in inches (12" x 18", 33.5" x 80", 47"), never a thickness
// like 1/8" or .040". Nothing is renamed. A group with a size that may be in feet (a bare pair under 12, e.g. "8x8") keeps his order.
const PAIR = /(?<![\d./])(\d+(?:\.\d+)?)\s*["”]?\s*[xX×]\s*(\d+(?:\.\d+)?)/;
const WIDTH = /(?<![\d./])(\d+(?:\.\d+)?)["”]/;
const size = (t) => { const p = PAIR.exec(t); if (p) return [Number(p[1]), Number(p[2]), /["”]/.test(p[0]) || Number(p[1]) >= 12]; const w = WIDTH.exec(t); return w ? [Number(w[1]), 0, true] : null; };
const family = (t) => t.replace(/[\d.\/]+\s*(mm|["”])?/g, '#').replace(/\s+/g, ' ').trim();
// Each family reads together, at the place of its first item (Site Quality, #1852: the Standard stands no longer split around the
// Deluxe ones). Within a family: thinner stock first (.040" before .063"), then width, then height; a "Custom" item of the same
// stock goes last in it. Unsized items keep his order.
const THICK = /(?<![\d])(\.\d+|\d+\/\d+)["”]/;
const thick = (t) => { const m = THICK.exec(t); if (!m) return 0; const [a, b] = m[1].split('/'); return b ? Number(a) / Number(b) : Number(a); };
const stem = (t) => family(t).split(' - ')[0];
const bySize = (items) => {
  const sizes = items.map((it) => size(it.title));
  if (sizes.some((s) => s && !s[2])) return items;
  const fams = items.map((it, i) => (sizes[i] ? family(it.title) : null));
  const stems = new Set(items.map((it, i) => (sizes[i] ? stem(it.title) : null)).filter(Boolean));
  // A "Custom" item with no size joins the sized family that shares its stem (e.g. White Aluminum Sheet .040" - Custom Size).
  items.forEach((it, i) => { if (!fams[i] && /custom/i.test(it.title) && stems.has(stem(it.title))) fams[i] = fams.find((f, j) => f && sizes[j] && stem(items[j].title) === stem(it.title)); });
  const key = (i) => [thick(items[i].title), sizes[i] ? 0 : 1, sizes[i]?.[0] ?? 0, sizes[i]?.[1] ?? 0, i];
  const cmp = (x, y) => { const a = key(x), b = key(y); for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) return a[k] - b[k]; return 0; };
  const out = [], done = new Set();
  items.forEach((it, i) => {
    if (!fams[i]) { out.push(it); return; }
    if (done.has(fams[i])) return;
    done.add(fams[i]);
    items.map((_, j) => j).filter((j) => fams[j] === fams[i]).sort(cmp).forEach((j) => out.push(items[j]));
  });
  return out;
};

// His product pictures (case doc section 8; scripts/images.json is its table). A picture is used only once its re-encoded
// file is in public/images and its sha256 starts with the table's hash; fly-001 and fly-016 are under the upload's 200 px,
// and fly-039 waits for gate (c)'s look (possibly AI-made). Pictures that show another company's brand as if it were a
// customer (table throws with Google, Firefox, Taco Bell, Hardee's or Propel; fly-050 with Ford and Subway) stay out: a
// reseller could read them as a client claim (Site Review and Site Quality on #1852). Material makers (3M, Kodak) stay. A picture names its line by his alt text: it goes to the item
// with the same name (ignoring case and punctuation), or the item his cut name starts, never a guess between several.
const IMAGES = JSON.parse(readFileSync(new URL('./images.json', import.meta.url), 'utf8')).rows;
const SKIP = new Set(['fly-001.jpg', 'fly-016.jpg', 'fly-039.png', 'fly-039.jpg',
  'fly-007.jpg', 'fly-050.jpg', 'fly-195.jpg', 'fly-196.jpg', 'fly-226.jpg', 'fly-227.jpg']);
const norm = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const onDisk = (row) => {
  const f = new URL(`../public/images/${row.file}`, import.meta.url);
  return !SKIP.has(row.file) && existsSync(f) && createHash('sha256').update(readFileSync(f)).digest('hex').startsWith(row.sha256_12);
};
const READY = IMAGES.filter((r) => r.line && onDisk(r));
const pictureFor = (title) => {
  const t = norm(title);
  const hits = READY.filter((r) => { const n = norm(r.line); return n === t || n.startsWith(t) || t.startsWith(n); });
  const exact = hits.filter((r) => norm(r.line) === t);
  const pick = exact.length ? exact : hits;
  return new Set(pick.map((r) => r.sha256_12)).size === 1 ? pick[0] : null;
};

// Each of his lines: its items once (under the last line that lists them; Site Quality, #1852), small to large.
const lineItems = (subs, slugs, i) => {
  const tree = TREE[slugs[i]] ?? { items: [], partial: true };
  const later = new Set(slugs.slice(i + 1).flatMap((s) => (TREE[s]?.items ?? []).map((it) => it.code)));
  const items = bySize(tree.items.filter(({ code }) => !later.has(code)));
  return { partial: tree.partial || !items.length, items };
};
// Without pictures: one list of his lines (as approved in #2). With pictures: one section per line, the list beside one
// picture: his first item in that line with a picture not already shown on the page (the subcategory picture rule, PO
// #2525 6908818619; an item without a picture is passed over). A line with no such picture stays a plain list.
const group = ({ sub, partial, items }) => ({
  title: sub, ...(partial ? { note: 'Ask us for the full range in this line.' } : {}),
  items: items.length ? items.map(({ title, code }) => ({ title, text: `Item ${code}`, cta: ask(sub) })) : [{ title: sub, cta: ask(sub) }],
});
const lines = (subs, slugs) => {
  const all = subs.map((sub, i) => ({ sub, ...lineItems(subs, slugs, i) }));
  if (!all.some(({ items }) => items.some((it) => pictureFor(it.title)))) return [{ kind: 'menu', variant: 'list', itemLinks: true, groups: all.map(group) }];
  const seen = new Set();
  return all.map((line, k) => {
    const pic = line.items.map((it) => ({ it, pic: pictureFor(it.title) })).find(({ pic }) => pic && !seen.has(pic.sha256_12));
    if (pic) seen.add(pic.pic.sha256_12);
    return { kind: 'menu', variant: pic ? 'photo' : 'list', itemLinks: true, ...(k % 2 ? { tone: 'tint' } : {}),
      ...(pic ? { photo: { subject: pic.it.title, alt: pic.it.title, src: `/images/${pic.pic.file}` } } : {}),
      groups: [group(line)] };
  });
};

// Home opens with a type-led hero, his name as the mark (design pass towards wow 8, #1852). His three pop-up pictures were
// tried as a split hero once the files were in and passed over (Level 1): fly-173 (3333x2500) is a close-up of a frame joint
// with arrows; fly-175 (666x879) crops to a grocery brand's graphic, so the hero reads as that brand's ad (shots/trial/);
// fly-176 (800x600) carries "Optional LED Lights" text. No stock or invented picture, ever.
// Design Critic 1 and Site Quality (#1852 7074047786, 7074203988): the first screen should show his work, not his name a
// third time. So the hero is a collage of three of his own pictures, each near its own 290 px (site-only CSS block):
// the "NEW ARRIVALS" banner stand, the desktop retractables and the custom backpack, none showing a customer's brand
// and none used as a category cover below (Level 1). On phones only the first shows, under the buttons.
// The retractables picture (fly-187) had white bands baked in above and below, so the second tile is now the window
// film picture (fly-008, edge to edge, no brand), which is also on the 3M Products page (Design Critic 1 7074615014).
const HERO = ['fly-038.jpg', 'fly-008.jpg', 'fly-157.jpg'];
const heroPhoto = (f) => { const r = READY.find((x) => x.file === f); return r && { subject: clean(r.line), alt: clean(r.line), src: `/images/${r.file}` }; };
const homeHero = () => HERO.every(heroPhoto)
  ? { kind: 'hero', variant: 'collage', photo: heroPhoto(HERO[0]), photo2: heroPhoto(HERO[1]), photo3: heroPhoto(HERO[2]) }
  : { kind: 'hero', variant: 'type', mark: 'FLY\nDIGITAL\nPRINT' };

const categoryPage = ([cat, subs]) => {
  const [path, line, slugs] = CAT_PAGE[cat];
  return { path, role: 'detail', title: cat, description: cat === 'Hardware Only' ? `Display hardware only, for resellers from Fly Digital Print in El Monte, CA: stands, frames, easels and accessories. Trade only, no retail customers.` : `${cat}: wholesale large format printing for resellers from Fly Digital Print in El Monte, CA. Trade only, no retail customers.`, sections: [
    { kind: 'intro', tone: 'tint', eyebrow: TRADE, heading: cat, body: line ?? `${subs.join(', ')}.`, cta: quote, secondaryCta: { label: 'All products', page: '/products' } },
    ...lines(subs, slugs),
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
  { icon: 'map', title: 'Address', text: '11400 Ramona Blvd. El Monte, CA 91731' },
  { icon: 'clock', title: 'Hours', text: HOURS.join(' · ') },
];

// The eight categories as a grid of links, one tap to each category page.
// One of his pictures for each category on Home and Products (Site Quality point 3, #1852): picked by eye from the
// pictures already placed on that category's page, with no customer brand and little baked-in text. Alt is the line it
// shows. If any is missing, the grid stays the text-only highlights grid.
// Banners moved off fly-038 (now the hero) to fly-037; Paper & Other off the Kodak-logo fly-128 to fly-025, his own
// peel picture placed on that page (Design Critic 1 and Site Quality point 2).
const COVER = { Banners: 'fly-037.jpg', '3M Products': 'fly-011.jpg', Adhesives: 'fly-032.jpg', 'Paper & Other': 'fly-025.jpg',
  Textiles: 'fly-074.jpg', Rigids: 'fly-048.jpg', 'Displays+Prints': 'fly-147.jpg', 'Hardware Only': 'fly-127.jpg' };
const cover = (cat) => { const r = READY.find((x) => x.file === COVER[cat]); return r && { subject: clean(r.line), alt: clean(r.line), src: `/images/${r.file}` }; };
const catGrid = (heading, id) => {
  const items = CATS.map(([cat, subs]) => ({ title: cat, text: subs.join(' · '), cta: { label: `See ${cat}`, page: CAT_PAGE[cat][0] } }));
  return CATS.every(([cat]) => cover(cat))
    ? { kind: 'products', variant: 'compact', ...(id ? { id } : {}), heading, items: items.map((it) => ({ ...it, photo: cover(it.title) })) }
    : { kind: 'highlights', variant: 'grid', ...(id ? { id } : {}), heading, items: items.map((it) => ({ icon: 'arrow', ...it })) };
};

const site = {
  name: 'Fly Digital Print',
  tagline: 'Wholesale Large Format Printing & Displays.',
  language: 'en',
  badge: false,
  theme: { direction: 'bold-playful' },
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
    artworkTooMany: 'Please attach up to 3 files. Everything else you typed is kept.', artworkTooLarge: 'Each file can be up to 50 MB. Please email larger files to support@flydigitalprint.com.',
    artworkNotAllowed: 'Please attach PDF, AI, EPS, TIFF, PNG or JPG files.',
    // The server's other file refusals (Midas theme-wiring.ts wording, with the shop's own email; shorter, and saying the rest is kept, per SQ 7082901010), so none falls back to the file-type line (SQ, #1852 7082167249).
    artworkType: 'Please attach PDF, AI, EPS, TIFF, PNG or JPG files.', artworkEmpty: 'One of the files is empty. Please choose it again. Everything else you typed is kept.',
    artworkSenderHourly: 'Too many files in a short time. Please email them to support@flydigitalprint.com.',
    artworkSiteDaily: 'We cannot take more files online today. Please email them to support@flydigitalprint.com.',
    artworkSiteFull: 'We cannot take more files online today. Please email them to support@flydigitalprint.com.',
    artworkFailed: 'We could not take your files online. Please email them to support@flydigitalprint.com.',
    artworkCleared: 'We took the files off the form. You can send your quote request without them, or choose other files.',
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
    { path: '/', title: 'Home', description: 'Trade-only wholesale large format printing for resellers: banners, 3M products, adhesives, rigids, textiles, displays and hardware. El Monte, CA.', sections: [
      { ...homeHero(), eyebrow: TRADE, heading: 'Wholesale Large Format Printing & Displays.', body: 'Banners, 3M window, wall, floor and vehicle graphics, adhesives, textiles, rigids and trade-show displays, printed in El Monte for resellers and sign shops.', cta: quote, secondaryCta: { label: 'See all products', page: '/products' } },
      { kind: 'highlights', variant: 'grid', heading: 'How we print', items: [
        { icon: 'clock', title: 'Turnaround', text: 'Standard 2-3 Business Days at 3:30pm / Optional Next Day Turnaround at 12:30pm. Rigids Turnaround 2-3 Business Days. Turnaround time begins once the final proof is approved (or waived), not at the time of order.' },
        { icon: 'spark', title: 'Color', text: 'CMYK only. We Cannot Guarantee RGB and Pantone color accuracy.' },
        { icon: 'shield', title: 'No Banding Lines Guarantee', text: 'When you order a printed product from us you can have confidence that it will be free from banding lines. We only use original manufacturers inks and name brand products.', cta: { label: 'About us', page: '/about' } },
      ] },
      catGrid('What we print', 'products'),
      { kind: 'closing', tone: 'bold', heading: 'Send us the job', body: 'Custom estimates are ready within 24 hours and do not include shipping. Attach your print-ready files to the request.', cta: quote, secondaryCta: { label: 'Call 626.448.7000', page: '/', href: 'tel:+16264487000' } },
    ] },
    { path: '/products', title: 'Products', description: "Fly Digital Print's products for resellers, by category: banners, 3M products, adhesives, paper, textiles, rigids, displays and hardware. Trade only.", sections: [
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
    { path: '/about', title: 'About', description: 'Fly Digital Print is a Trade Only wholesale large format printing company in El Monte, CA, printing for resellers.', sections: [
      { kind: 'intro', tone: 'tint', eyebrow: TRADE, heading: 'Let us be your print partner', body: 'Fly Digital Print is a Trade Only wholesale large format printing company specializing in wholesale printing for resellers including large format prints and displays, wholesale banners, premium quality grand format printing and so much more!', cta: quote, secondaryCta: { label: 'See all products', page: '/products' } },
      { kind: 'text', variant: 'document', blocks: [
        { title: 'Our Service Will Save You Time & Money', lines: ['Our company will save you the time, money and hassle of printing products in house so you can focus on growing your business and adding more money to your bottom line.', 'If the trade printing service that you need is not on our website, please request a custom quote. We also offer personalized service and excellent support for all of your printing needs.'] },
        { title: 'At Fly Digital Print Quality Comes First', lines: ['We use branded media and original manufactures inks. We believe that quality prints begin with quality materials. We are so confident in quality that we give you a NO BANDING LINES Guarantee. We regularly maintain and replace print heads so that your prints will always be free of any Banding Lines.', 'Because we use latex inks for rolled media and UV inks for rigid media, you will never have to smell solvent when you receive your order.'] },
        { title: 'We Are Committed To Serving You', lines: ['We always answer your phone calls during business hours. No automated voice attendant and no leaving voice mails. You can always reach us during normal business hours.', 'You can visit us anytime. We have no secrets, come see our operation to learn more about how we will be an asset for your business.'] },
      ] },
      { kind: 'text', heading: 'Get To Know Our Products', cta: { label: 'See all products', page: '/products' }, bullets: ['Outdoor Banners', 'Indoor Banners', 'Posters', 'Window Decals', 'Window Clings', 'Floor Graphics', 'Wall Graphics', 'Vehicle Graphics', 'Concrete Graphics', 'Magnetics', 'Gallery Wrapped Canvas', 'Promotional Signs', 'Displays & Stands', 'Table Throws', 'Flags', 'Tents/Canopies'] },
      { kind: 'closing', tone: 'bold', heading: 'Let us know how we can serve you!', body: 'We work hard to serve our clients because, when you look good, we look good.', cta: quote, secondaryCta: { label: 'Call 626.448.7000', page: '/', href: 'tel:+16264487000' } },
    ] },
    { path: '/faq', title: 'FAQ', description: 'Fly Digital Print FAQs in printing: file types, CMYK, resolution, white ink, grommets, hemming and sizes.', sections: [
      { kind: 'intro', tone: 'tint', eyebrow: TRADE, heading: 'FAQs in Printing', body: 'Artwork must be in CMYK color mode to get accurate printing. Turnaround time begins once the final proof is approved (or waived), not at the time of order.', cta: quote, secondaryCta: { label: 'Help with Artwork Setup', page: '/artwork-setup' } },
      ...INFO.faq.map((g) => ({ kind: 'faq', heading: g.title, items: g.items })),
    ] },
    { path: '/artwork-setup', role: 'detail', title: 'Help with Artwork Setup', description: 'How to set up white ink (mask file) and contour cut files for Fly Digital Print.', sections: [
      { kind: 'intro', tone: 'tint', eyebrow: TRADE, heading: 'Help with Artwork Setup', body: 'Our preferred file type is PDF, however we also accept Photoshop (PSD), Illustrator (AI), TIFF and JPG/JPEG.', cta: quote, secondaryCta: { label: 'FAQs in Printing', page: '/faq' } },
      { kind: 'text', variant: 'document', blocks: [
        { title: 'White Ink Setup', lines: ['When creating a White Ink job, You must include a White Ink template file (Mask File) along with the regular full color file.', 'The White Ink template file (Mask File) is used to show where the White Ink will be placed.', 'Note: White Mask File must be made in vector format and be saved as EPS or PDF format.', 'To setup your mask file (White Ink) we need it to be represented in a 100% black and white format. Black will represent where the finishing will be placed in relevance to the print size while the white will remain untouched. The rest of the area will be represent transparency.'] },
        { title: 'Contour Cut file Setup', lines: ['Vector graphic images are fairly simple. The difficulty lies when creating a contour around a bitmap image or certain portions of the bitmap (for example, there may be white space surrounding the image). Cutting individual images out of a larger sheet with tight tolerances is very exacting work, therefore, correct image preparations are vitally important.', 'Before producing Die-Cut stickers, the images must be made ready for cutting by first generating a line or contour around each image that is to be cut out. This line - called a cut contour line - is added to indicate to cutting equipment the shape of the image that needs to be cut out and indicates the path which the blade should follow.', 'The finished sticker will have a 1/16” to 1/8” border around it when removed from the backing.'] },
        { title: 'Color Cut Lines For A Bleed Effect', lines: ['Contours cuts in various colors to give the illusion of a full bleed or to accomplish other visual effects. While white cut contour lines as standard, we have the capability to accept files that have custom cut contour lines applied.', 'With a cut line the same color as the image, the 1/16“ to 1/8” border still exists on the final sticker, but is invisible since it’s the same color as the image it surrounds.'] },
        { title: 'Designer Information', lines: ['Please note that adding custom cut lines is a procedure that requires an advanced level of proficiency in vector design applications. When submitting an image with a color cut line, we must receive one of the following pure vector layered formats: .EPS /.AI /.PDF'] },
      ] },
    ] },
    { path: '/reprint-policy', role: 'detail', title: 'Reprint/Return Policy', description: 'Fly Digital Print reprint and return policy.', sections: [
      { kind: 'text', variant: 'document', heading: 'Reprint/Return Policy', paragraphs: INFO.reprint.slice(0, 3), blocks: [{ title: INFO.reprint[3].replace(/:$/, ''), lines: INFO.reprint.slice(4) }], cta: { label: 'Call 626.448.7000', page: '/', href: 'tel:+16264487000' } },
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
