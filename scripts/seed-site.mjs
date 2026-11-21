// One-off seed of src/site.json for the print shop client's V1 (#1852). Every line is his own, from his public pages
// (docs/product/cases/fly-digital-print* in midasappai/midas). After the seed, src/site.json is the source: Midas edits it.
import { writeFileSync } from 'node:fs';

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
const ICON = { 'Banners': 'flag', '3M Products': 'shield', 'Adhesives': 'spark', 'Paper & Other': 'star', 'Textiles': 'heart', 'Rigids': 'shield', 'Displays+Prints': 'star', 'Hardware Only': 'clock' };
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
      { kind: 'menu', variant: 'list', id: 'products', heading: 'What we print', link: { label: 'All products', page: '/products' }, itemLinks: false,
        groups: CATS.map(([cat, subs]) => ({ title: cat, items: subs.slice(0, 4).map((s) => ({ title: s })).concat(subs.length > 4 ? [{ title: `+ ${subs.length - 4} more` }] : []) })) },
      { kind: 'closing', tone: 'bold', heading: 'Send us the job', body: 'Custom estimates are ready within 24 hours and do not include shipping. Attach your print-ready files to the request.', cta: quote, secondaryCta: { label: 'Call 626.448.7000', page: '/', href: 'tel:+16264487000' } },
    ] },
    { path: '/products', title: 'Products', description: 'Every product Fly Digital Print prints, by category. Ask for a quote; trade only.', sections: [
      { kind: 'intro', tone: 'tint', eyebrow: TRADE, heading: 'Products', body: 'Eight categories, in the order of our menu. Pricing is for trade customers: ask for a quote on any item.', cta: quote },
      { kind: 'menu', variant: 'list', itemLinks: true, groups: CATS.map(([cat, subs]) => ({ title: cat, items: subs.map((s) => ({ title: s, cta: { label: 'Ask for a quote', page: '/get-a-quote', product: s } })) })) },
    ] },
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
