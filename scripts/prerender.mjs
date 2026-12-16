// Writes one real HTML file per page, plus sitemap and robots. Works on any operating system.
// SEO basics (Sites lane): a unique title and description per page, the right lang tag (zh-HK, zh-CN), canonical and
// hreflang links, Open Graph and Twitter tags, and Organization structured data on each homepage (with the owner's own
// contact facts and opening hours, never placeholders).
// Addresses are root-relative ("/menu/") unless site.json has "siteUrl"; Midas makes them absolute when it publishes.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const dist = join(process.cwd(), 'dist');
const template = readFileSync(join(dist, 'index.html'), 'utf8');
const server = await import(pathToFileURL(join(process.cwd(), 'dist-ssr', 'entry-server.js')).href);

const escapeHtml = (s) =>
  String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

const { site, render, langTag, shopHandles } = server;

// Online-store links: every handle the loader reports live must be a real item here, so no link points to a product that
// does not exist. The full handle list is written to dist/shop-handles.json for the store loader.
{
  const map = shopHandles();
  const handles = [...new Set(map.values())];
  const owner = new Map();
  for (const [item, h] of map) {
    const key = `${item.title}|${item.text ?? ''}`;
    if (owner.get(h) && owner.get(h) !== key) throw new Error('Two different products share one store handle');
    owner.set(h, key);
  }
  const unknown = (site.shop?.live ?? []).filter((h) => !handles.includes(h));
  if (unknown.length) throw new Error(`site.shop.live names handles that are not items: ${unknown.join(', ')}`);
  writeFileSync(join(dist, 'shop-handles.json'), JSON.stringify(handles, null, 1));
}
const origin = typeof site.siteUrl === 'string' && /^https?:\/\/[^/\s]+/.test(site.siteUrl) ? site.siteUrl.replace(/\/+$/, '') : '';
const url = (path) => `${origin}/${path}${path ? '/' : ''}`;
const localeOf = (page) => page.locale ?? site.language;
// Translations of a page live under their locale's prefix: "zh" is the Chinese home, "zh/menu" the Chinese menu.
const basePath = (page) => (page.locale && (page.path === 'zh' || page.path === 'en') ? '' : page.locale && /^(zh|en)\//.test(page.path) ? page.path.slice(3) : page.path);
const OG_LOCALE = { 'zh-HK': 'zh_HK', 'zh-CN': 'zh_CN', 'zh-TW': 'zh_TW' };

const titleOf = (page) => {
  const home = basePath(page) === '';
  const line = localeOf(page) === site.language ? site.tagline ?? site.oneLiner : site.localeLabels?.[localeOf(page)]?.tagline;
  return home ? `${site.name}${line ? `: ${line}` : ''}` : `${page.title} | ${site.name}`;
};
// Search engines treat repeated titles and descriptions as duplicate pages, so every page gets its own.
const seen = { title: new Set(), description: new Set() };
const unique = (kind, text, page) => {
  let value = text || site.name;
  if (seen[kind].has(value)) value = `${value} (${page.title})`;
  if (seen[kind].has(value)) value = `${value} /${page.path}`;
  seen[kind].add(value);
  return value;
};
/** The first real photo on the page, for link previews. */
const firstPhoto = (page) => {
  let found;
  JSON.stringify(page.sections, (key, value) => {
    if (!found && key === 'src' && typeof value === 'string' && /^(https?:\/\/|\/)/.test(value)) found = value;
    return value;
  });
  return found;
};
const json = (value) => JSON.stringify(value).replaceAll('<', '\\u003c');
// Opening hours for search engines, from an hours table (1 Monday … 7 Sunday) whose rows hold real times.
const DAYS = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const openingHours = (page) =>
  page.sections
    .flatMap((s) => s.blocks ?? [])
    .filter((b) => b.kind === 'hours')
    .flatMap((b) => b.rows ?? [])
    .flatMap((r) => {
      const m = String(r.value).trim().match(/^(\d{1,2}):(\d{2})\s*(?:[–—~-]|to|至)\s*(\d{1,2}):(\d{2})$/);
      if (!m || !DAYS[r.day]) return [];
      const t = (h, min) => `${h.padStart(2, '0')}:${min}`;
      return [{ '@type': 'OpeningHoursSpecification', dayOfWeek: `https://schema.org/${DAYS[r.day]}`, opens: t(m[1], m[2]), closes: t(m[3], m[4]) }];
    });

// A fact the owner gave, never a placeholder ("[Phone number]") or an example ("for example …", hello@example.com).
const EXAMPLE = /[[\]]|\be\.g\.|\bfor example\b|例如|\bexample\.(?:com|org|net)\b|\.example\b/i;
const fact = (value) => (typeof value === 'string' && value.trim() && !EXAMPLE.test(value) ? value.trim() : '');
/**
 * The owner's social profiles (site.socialLinks, set only from the Business details form, flag business_details) as
 * `sameAs`: https only, no user names or passwords in the address, each profile once, never a placeholder or example.
 * They go in with or without the owner's other contact facts: an Organization with its name, url and sameAs is enough.
 */
const socialProfiles = () => {
  const seen = new Set();
  const out = [];
  for (const link of Array.isArray(site.socialLinks) ? site.socialLinks : []) {
    let u;
    try {
      u = new URL(fact(link?.url));
    } catch {
      continue;
    }
    if (u.protocol !== 'https:' || u.username || u.password) continue;
    u.hash = '';
    // The same profile written twice ("…/rise" and "…/rise/") is listed once.
    const key = `${u.host}${u.pathname.replace(/\/+$/, '')}${u.search}`.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(u.href);
  }
  return out;
};
/** Every string the site's pages and footer show, which is where a phone number appears on the page. */
const shownText = () => {
  const out = [];
  JSON.stringify({ pages: site.pages, footerLines: site.footerLines }, (_key, value) => {
    if (typeof value === 'string') out.push(value);
    return value;
  });
  return out.join('\n');
};
const digits = (s) => s.replace(/\D/g, '');
/**
 * The phone for structured data: the owner's (site.business.phone), read at prerender like the page text, and only
 * when that text shows the same number. If the two ever differ (the field changed but a page still shows the old
 * number), search engines get no phone rather than one that disagrees with the page.
 */
const shownPhone = (phone) => {
  const want = digits(phone);
  if (want.length < 6) return '';
  const runs = shownText().match(/\+?\d[\d\s().\-–]{4,}\d/g) ?? [];
  return runs.some((r) => digits(r) === want) ? phone : '';
};
/**
 * The owner's own map link from the facts block, for `hasMap`: https, no user name or password, never an example.
 * A map search built from the address is not the owner's link, so it never goes in.
 */
const ownMap = (value) => {
  try {
    const u = new URL(fact(value));
    return u.protocol === 'https:' && !u.username && !u.password ? u.href : '';
  } catch {
    return '';
  }
};
/**
 * The owner's contact facts (site.business, set only by the Business details form, flag business_details) and their
 * social profiles. Where the form gave no phone or address, the owner's facts block (site.facts, written only with
 * flag shop_facts, ADR 0016) gives them, through the same checks; its map link adds `hasMap` (with an address). Facts hours are free
 * text and never go in. A site without them gets none: nothing here is ever guessed.
 */
const contactFacts = () => {
  const given = site.business && typeof site.business === 'object' ? site.business : {};
  const facts = site.facts && typeof site.facts === 'object' ? site.facts : {};
  const phone = shownPhone(fact(given.phone) || fact(facts.phone));
  const street = (fact(given.address) || fact(facts.address)).split('\n').map((l) => l.trim()).filter(Boolean).join(', ');
  const email = fact(given.email);
  const map = ownMap(facts.map);
  const sameAs = socialProfiles();
  return {
    ...(phone ? { telephone: phone } : {}),
    ...(street ? { address: { '@type': 'PostalAddress', streetAddress: street } } : {}),
    ...(email ? { email } : {}),
    // hasMap belongs to a place, so it needs the street address that makes this a LocalBusiness.
    ...(map && street ? { hasMap: map } : {}),
    ...(sameAs.length ? { sameAs } : {}),
  };
};

/** Organization, or LocalBusiness once the owner has given a street address or filled real opening times in. */
const organization = (page, description) => {
  const hours = openingHours(page);
  const contact = contactFacts();
  const local = hours.length || contact.address;
  return { '@context': 'https://schema.org', '@type': local ? 'LocalBusiness' : 'Organization', name: site.name, url: url(page.path), ...(description ? { description } : {}), ...(hours.length ? { openingHoursSpecification: hours } : {}), ...contact };
};

for (const page of site.pages) {
  const depth = page.path === '' ? 0 : page.path.split('/').length;
  const prefix = '../'.repeat(depth);
  const lang = langTag(localeOf(page));
  const title = unique('title', titleOf(page), page);
  const description = unique('description', page.description, page);
  const photo = firstPhoto(page);
  const image = photo && photo.startsWith('/') ? `${origin}${photo}` : photo;
  const versions = site.pages.filter((p) => basePath(p) === basePath(page));
  const head = [
    `<title>${escapeHtml(title)}</title>`,
    `<meta name="description" content="${escapeHtml(description)}" />`,
    ...(site.noindex || page.role === 'unlisted' ? ['<meta name="robots" content="noindex, nofollow" />'] : []),
    `<link rel="canonical" href="${escapeHtml(url(page.path))}" />`,
    ...(versions.length > 1
      ? [
          ...versions.map((p) => `<link rel="alternate" hreflang="${escapeHtml(langTag(localeOf(p)))}" href="${escapeHtml(url(p.path))}" />`),
          `<link rel="alternate" hreflang="x-default" href="${escapeHtml(url(versions.find((p) => localeOf(p) === site.language)?.path ?? page.path))}" />`,
        ]
      : []),
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="${escapeHtml(site.name)}" />`,
    `<meta property="og:title" content="${escapeHtml(title)}" />`,
    `<meta property="og:description" content="${escapeHtml(description)}" />`,
    `<meta property="og:url" content="${escapeHtml(url(page.path))}" />`,
    ...(OG_LOCALE[lang] ? [`<meta property="og:locale" content="${OG_LOCALE[lang]}" />`] : []),
    ...(image ? [`<meta property="og:image" content="${escapeHtml(image)}" />`] : []),
    `<meta name="twitter:card" content="${image ? 'summary_large_image' : 'summary'}" />`,
    ...(basePath(page) === ''
      ? [`<script type="application/ld+json">${json(organization(page, description))}</script>`]
      : []),
  ].join('\n    ');
  const html = template
    .replace('<!--head-->', head)
    .replace('<!--app-->', render(page.path))
    .replaceAll('"./assets/', `"${prefix || './'}assets/`)
    .replace('<html lang="en">', `<html lang="${escapeHtml(lang)}">`);
  const file = join(dist, page.path, 'index.html');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, html);
}

// An unlisted site (noindex) advertises nothing: no sitemap, and a robots file without one.
if (!site.noindex) {
  // An unlisted page (role "unlisted") is left out of the sitemap too.
  const locations = site.pages.filter((p) => p.role !== 'unlisted').map((p) => `  <url><loc>${escapeHtml(url(p.path))}</loc></url>`);
  writeFileSync(
    join(dist, 'sitemap.xml'),
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${locations.join('\n')}\n</urlset>\n`,
  );
  writeFileSync(join(dist, 'robots.txt'), `User-agent: *\nAllow: /\nSitemap: ${origin}/sitemap.xml\n`);
} else {
  writeFileSync(join(dist, 'robots.txt'), 'User-agent: *\nAllow: /\n');
}
rmSync(join(process.cwd(), 'dist-ssr'), { recursive: true, force: true });
console.log(`Prerendered ${site.pages.length} pages.`);
