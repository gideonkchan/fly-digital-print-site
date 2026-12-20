import { createContext, Fragment, useContext, useEffect, useRef, useState, type CSSProperties, type FormEvent, type ReactNode, type RefObject } from 'react';
import { Icon, Photo, PhotoAlts, resolveSrc, SiteRoot, type PhotoInput } from './Decor';
import siteJson from './site.json';
import { flushSync } from 'react-dom';
import { compareSize, inches, measureArtwork, type Measured, type Verdict } from './artworkSize';

/** `product` (flag print_category_pages, gap C3): the link opens the quote form with that product chosen (`?product=`).
 *  `item`: the one line the reseller clicked on a category page (its name and item number), written into the form's
 *  Material box (`&item=`), so the request says which line it is about, not only its product group. */
type Cta = { label: string; page: string; href?: string; product?: string; item?: string };
const ctaHref = (cta: Cta, href: (target: string) => string) =>
  cta.product ? `${href(cta.page)}?product=${encodeURIComponent(cta.product)}${cta.item ? `&item=${encodeURIComponent(cta.item)}` : ''}` : href(cta.page);
/** A menu line's quote link, carrying the line itself: "White Aluminum Sheet .040\" - 24 x 36 (Item 601-1037)". */
const itemCta = (item: Item): Cta | undefined =>
  item.cta?.product && (item.title !== item.cta.product || /^Item \S/.test(item.text ?? ''))
    ? { ...item.cta, item: Array.from(`${item.title}${item.text && /^Item \S/.test(item.text) ? ` (${item.text})` : ''}`).slice(0, 100).join('') }
    : item.cta;
type Item = { handle?: string; icon?: string; title: string; text?: string; price?: string; photo?: PhotoInput; meta?: string; featured?: boolean; bullets?: string[]; cta?: Cta; example?: boolean; exampleNoted?: boolean; exampleQuiet?: string; noPhoto?: boolean };
type Group = { title: string; note?: string; items: Item[] };
type Channel = { kind: 'whatsapp' | 'wechat'; value: string; qr?: PhotoInput; message?: string };
type Row = { label: string; value: string; day?: number };
type SiteFile = { title: string; href?: string; format?: string; size?: string; note?: string };
/** One job of the old store's backend (docs/parity.md row `n`), where it lives now, and links to open it. */
type BackendJob = { n: number; area: string; job: string; status: 'shopify' | 'app' | 'site' | 'not-yet' | 'ask' | 'dropped' | 'unused'; note?: string; links?: { label: string; href?: string; page?: string }[] };
type Section = {
  kind: string;
  variant?: string;
  id?: string;
  eyebrow?: string;
  heading?: string;
  body?: string;
  paragraphs?: string[];
  items?: Item[];
  groups?: Group[];
  /** Menu sections: each item's `cta` is shown as a link under it (flag print_category_pages, gap C3). */
  itemLinks?: boolean;
  /** Menu sections: a search box over every item on the category pages (words typed, any order). */
  search?: boolean;
  /** Promo sections: a picture banner that is one link (the offer is in the picture, so `photo.alt` must say it); `srcSmall` is its 900 px copy. */
  srcSmall?: string;
  bullets?: string[];
  facts?: { icon?: string; text: string }[];
  rows?: Row[];
  blocks?: { title: string; kind?: 'hours'; lines?: string[]; rows?: Row[]; cta?: Cta }[];
  photo?: PhotoInput;
  photo2?: PhotoInput;
  photo3?: PhotoInput;
  map?: string;
  mark?: string;
  reverse?: boolean;
  tone?: 'plain' | 'tint' | 'bold';
  placeholder?: boolean;
  cta?: Cta;
  secondaryCta?: Cta;
  link?: Cta;
  smallPrint?: string;
  examplesNote?: string;
  channels?: Channel[];
  /** Contact sections: a collection statement above the submit button (flag trial_collection_statement, PDPO DPP1). */
  collection?: { heading: string; lines: string[] };
  /** Downloads sections (flag downloads_section, #1852): the owner's files, and the link words in the page's language. */
  files?: SiteFile[];
  fileLabels?: { download: string; toAdd: string };
  booking?: { party?: boolean };
  rsvp?: { meal?: boolean; siteData?: boolean };
  /** Contact sections: the form is a print quote request (`_kind=quote`); `artwork` adds an optional file input (flag print_artwork_upload, T-1). `fields` adds the job fields (flag print_quote_fields, gap C1 on #2076): `products` makes the product a select, with an "Other" choice. */
  quote?: { artwork?: boolean; fields?: { products?: string[] } };
  /** Contact sections with `quote.artwork`: the artwork check page. The order number and ordered size come from the link (?order=&w=&h=, inches); the browser reads the file's size and compares; a mismatch needs a fixed-wording tick box before it can be sent. Everything is folded into the message. */
  artworkCheck?: boolean;
  /** Contact sections: a print shop's sample request; `address` adds the business name, phone and mailing address fields and posts `_kind=sample` (flag print_sample_fields; gap G10 on #2076). */
  sample?: { address?: boolean };
  /** Contact sections: a trade shop's reseller account request (parity rows 19 and 20). The business details are folded into the message as "label: answer" lines, so the form posts as a plain message and needs nothing new on the forms server. */
  reseller?: boolean;
  /** Contact sections: `phone_or_email` adds a phone field, and a visitor may leave a phone instead of an email (flags tutoring_theme, trades_theme; #1665). */
  contact?: 'phone_or_email';
  /** Contact sections: a "keep this private" checkbox, off by default, posting `_private=1` (a church's prayer request, A-T1 3a; flag church_theme). */
  privateChoice?: { label: string };
  /** Contact sections: a one-line topic box of at most `topicMax` characters instead of the message box, posting `_kind=consultation` (law firms, A-T28; flag legal_theme). */
  consultation?: { topicLabel: string; topicMax: number };
  /** Flag legal_theme: left out of the published site while its text still holds an unfilled [placeholder] (A-T28). */
  dropUnfilled?: boolean;
  /** #2391: a note for the owner only; preview and export show it, the published site leaves it out. */
  ownerNote?: boolean;
  date?: string;
  /** Backend sections: the old store's backend jobs, grouped by area, and the words for each status. */
  jobs?: BackendJob[];
  statusLabels?: Record<BackendJob['status'], string>;
  /** Backend sections: the Shopify admin areas, in order; a link joins the first area one of whose paths starts its address after /store/<store>/. */
  adminGroups?: { label: string; paths: string[] }[];
  /** Backend sections: the headings of its parts. */
  groupHeadings?: { site: string; shopify: string; open: string; gone: string };
  /** Backend sections: what behaves differently from the old site, in groups, each item with how it was and how it is now. */
  changes?: { group: string; items: { what: string; before?: string; now: string }[] }[];
  /** Backend sections: the heading of the What has changed area. */
  changesHeading?: string;
};
/** `role`: "privacy" (footer and form only), "detail" (reached from Products), "unlisted" (no link anywhere, no search engines, no sitemap). */
type Page = { path: string; title: string; description: string; locale?: string; sections: Section[]; role?: string; review?: boolean };
type Site = {
  name: string;
  tagline?: string;
  language: string;
  badge: boolean;
  theme: Record<string, string | undefined>;
  navCta?: Cta;
  /** The shop's logo picture for the header, in place of the name in text (`alt` is its name for screen readers; width and height are its real pixels). */
  logo?: { src: string; alt: string; width: number; height: number };
  /** The online store: the header shows Cart and Sign in / My orders as links to it. Only an https address is used. */
  shop?: { url: string; cart?: string; account?: string; orderOnline?: string; live?: string[] };
  /** A notice bar under the header on every page: groups of lines, each group a block (`small` for a lead-in line). */
  notice?: { label?: string; groups: { small?: boolean; lines: string[] }[] };
  footerVariant?: string;
  footerLines?: string[];
  photoCredits?: { photographer: string; photographerUrl?: string; provider: string; providerUrl?: string }[];
  labels: Record<string, string>;
  localeLabels?: Record<string, Record<string, string>>;
  socialLinks?: { url: string; network: string; label?: string }[];
  localePhotoAlts?: Record<string, Record<string, string>>;
  localeNames?: Record<string, string>;
  pages: Page[];
  /** Display headings never break inside a word in Chinese or other CJK text (flag cjk_heading_words, #834). */
  keepWords?: boolean;
  /** With keepWords: a short Chinese clause between punctuation stays on one line (flag cjk_short_clauses, #629 round 31). */
  keepClauses?: boolean;
  /** A wide hero whose subject sits low in the photo gets a shorter desktop strip (flag hero_low_strip, #629 round 31b). */
  lowStrip?: boolean;
  /** On the shorter strip, the crop puts the subject about a third of the way down, in the first screen (flag hero_focus_top). */
  focusTop?: boolean;
  /** The couple's two initials for the header monogram (flag wedding_monogram). */
  monogram?: [string, string];
  /** A wide hero whose subject sits at one side gets a narrower desktop frame (flag hero_side_frame, #1192 a). */
  sideFrame?: boolean;
};

const site = siteJson as unknown as Site;

/*
 * "Hello, 你好" must not wrap between 你 and 好. keep-all breaks CJK text only at spaces and punctuation; a run too
 * long for the line still breaks (break-word), so nothing overflows. Inline, so a site without the flag is unchanged.
 */
const keep = site.keepWords ? ({ wordBreak: 'keep-all', overflowWrap: 'break-word' } as const) : undefined;
const wordSegmenter = keep && typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter('zh', { granularity: 'word' }) : undefined;
const HAN = /\p{Script=Han}/u;
/** Where a heading gets a line-break opportunity: between two Chinese words, as character offsets. */
const wordCuts = (text: string): number[] => {
  const known = typeof window === 'undefined' ? undefined : (window as { __midasHeadingCuts?: Map<string, number[]> }).__midasHeadingCuts?.get(text);
  // In the browser, a prerendered heading keeps the server's cuts (read from its wbr before hydrating, entry-client.tsx),
  // so a browser whose segmenter differs never re-segments it and hydration always matches.
  if (known) return known;
  if (!wordSegmenter) return [];
  const cuts: number[] = [];
  let han = false;
  for (const { segment, index } of wordSegmenter.segment(text)) {
    const next = HAN.test(segment);
    if (han && next) cuts.push(index);
    han = next;
  }
  return site.keepClauses ? cuts.filter((cut) => !inShortClause(text, cut)) : cuts;
};
/*
 * Flag cjk_short_clauses (Advisor 3, round 31): 忙碌一天，留一刻給指尖 wrapped as 忙碌一天，留 / 一刻給指尖, leaving 留 alone
 * at the end of the line. A clause of up to SHORT_CLAUSE characters gets no break inside it, so the line breaks at the
 * comma before it (keep-all still breaks at punctuation); a longer clause keeps its word breaks.
 */
const SHORT_CLAUSE = 6;
const CLAUSE_END = /[\s，、；：。！？,;:!?.「」『』（）()]/u;
const inShortClause = (text: string, cut: number) => {
  let from = cut;
  while (from > 0 && !CLAUSE_END.test(text[from - 1]!)) from -= 1;
  let to = cut;
  while (to < text.length && !CLAUSE_END.test(text[to]!)) to += 1;
  return [...text.slice(from, to)].length <= SHORT_CLAUSE;
};
/*
 * Flag hero_low_strip (Advisor 3, round 31b): nail B's bottles sit at y 82 of the photo. With hero_focus the strip crops
 * around them, but at 1280 x 800 the strip starts about 495 px down and the bottles land below the fold. A strip whose
 * subject is that low is shorter on desktop (about 2.8:1 instead of 2.15:1), so the subject reaches the first screen.
 */
// Only in a page that uses it, so every other page (and every page without the flag) is byte-identical.
const LOW_STRIP_CSS = '@media (min-width: 641px) { .hero-wide-low { height: clamp(16rem, 32vw, 26rem); } .hero-center.hero-low { padding-top: clamp(1.5rem, 3vw, 2.5rem); } .hero-center.hero-low .hero-copy { margin-bottom: clamp(1.5rem, 3vw, 2rem); } }';
/*
 * Round 33 (Advisor 3): under a centred heading the strip starts about 600 px down on every brief, so at 1280 x 800 the
 * first screen shows only the photo's top (wellness B: a wall and a bottle's neck), wherever the subject is. With the
 * flag, a centred hero's photo always gets the shorter strip and the tighter space above it.
 */
const centredFirst = (photo: unknown) => Boolean(site.lowStrip && photo && typeof photo === 'object' && (photo as { src?: string }).src);
const lowFocus = (photo: unknown) => Boolean(site.lowStrip && photo && typeof photo === 'object' && ((photo as { focus?: { y: number } }).focus?.y ?? 0) >= 70);
/*
 * Flag hero_focus_top (Advisor 3, round 46): object-position y P puts the photo's P% point at P% of the strip, so nail B's
 * bottles at focus y 80 sat at 80% of a strip that starts about 495 px down, below the fold at 1280 x 800 (only their
 * caps showed). On the shorter strip, P is chosen so the subject lands at TOP% of the strip instead: for a photo RATIO
 * times the strip's height once cropped to its width (a 3:2 photo in the 2.8:1 strip), P = (y * RATIO - TOP) / (RATIO - 1),
 * kept within 0 to 100. y 80 gives 100, which puts the subject at about 62% of the strip, in the first screen. Phones
 * crop a 3:2 photo at its full height, so y has no effect there.
 */
const FOCUS_TOP = 32;
const FOCUS_RATIO = 1.9;
const topFocus = <T,>(photo: T): T => {
  const focus = site.focusTop && photo && typeof photo === 'object' ? (photo as { focus?: { x: number; y: number } }).focus : undefined;
  if (!focus) return photo;
  const y = Math.round(Math.min(100, Math.max(0, (focus.y * FOCUS_RATIO - FOCUS_TOP) / (FOCUS_RATIO - 1))));
  return { ...(photo as object), focus: { x: focus.x, y } } as T;
};
/*
 * Flag hero_side_frame (#1192 option a, round 52): a full-width strip is wider than a 3:2 photo, so the crop shows the
 * photo's whole width and can only move up and down; A's white roses at focus x 74 left the strip's left half plain grey.
 * When the subject sits at one side (x under 35 or over 65), the desktop frame becomes a centred square at the strip's
 * own height (its width set to the strip's height, both clamps kept in step with .hero-wide and LOW_STRIP_CSS), which crops the photo's sides, and x P is chosen so the subject lands near the frame's middle: for a photo
 * RATIO times the frame's width once cropped to its height (a 3:2 photo in a square), P = (x * RATIO - 50) / (RATIO - 1),
 * kept within 0 to 100. x 74 gives 100 (the subject at about 61% of the frame, not 74% of a strip half empty). Phones
 * keep the full-width strip, which already crops a 3:2 photo's sides. Inline, so a site without the flag is unchanged.
 */
/*
 * Design Critic 1's view (#2292 comment 6889001749): in the square the photo shows its full height, so the subject was
 * half its strip size and still at about 61%. The desktop frame now zooms the photo SIDE_ZOOM times from a point chosen
 * so the subject lands at the frame's middle, both ways: for the subject at F of the frame (in 0 to 1), the point is
 * O = (Z * F - 0.5) / (Z - 1), kept within the frame so the photo still covers it (a y 82 subject reaches about 77%,
 * not the bottom edge). 1.3 keeps a 1600 px wide 3:2 photo (1,067 px tall) sharp at 2x in the 26rem frame. The
 * editorial square takes the shorter height too, so its subject is on a 1280 x 900 first screen.
 */
const SIDE_FRAME_CSS = '@media (min-width: 641px) { .hero-wide-side { width: min(100%, clamp(18rem, 42vw, 34rem)); margin-inline: auto; } .hero-wide-side.hero-wide-low, .hero-editorial .hero-wide-side { width: min(100%, clamp(16rem, 32vw, 26rem)); height: clamp(16rem, 32vw, 26rem); } .hero-wide-side img { transform: scale(1.3); transform-origin: var(--zoom-at, 50% 50%); } }';
const SIDE_RATIO = 1.5;
const SIDE_ZOOM = 1.3;
const zoomPoint = (at: number) => Math.round(Math.min(100, Math.max(0, ((SIDE_ZOOM * at) / 100 - 0.5) / (SIDE_ZOOM - 1) * 100)));
const sideFocus = (photo: unknown) => {
  if (!site.sideFrame || !photo || typeof photo !== 'object' || !(photo as { src?: string }).src) return false;
  const x = (photo as { focus?: { x: number } }).focus?.x;
  return typeof x === 'number' && (x < 35 || x > 65);
};
// `own` is the photo before hero_focus_top moved its y: the square shows a 3:2 photo's full height, so the subject sits at its own y.
const sideCrop = <T,>(photo: T, own: unknown = photo): T => {
  if (!sideFocus(photo)) return photo;
  const focus = (photo as { focus: { x: number; y: number } }).focus;
  const x = Math.round(Math.min(100, Math.max(0, (focus.x * SIDE_RATIO - 50) / (SIDE_RATIO - 1))));
  const y = (own as { focus?: { y: number } }).focus?.y ?? focus.y;
  const at = focus.x * SIDE_RATIO - (SIDE_RATIO - 1) * x;
  return { ...(photo as object), focus: { x, y: focus.y }, zoomAt: { x: zoomPoint(at), y: zoomPoint(y) } } as T;
};
/** A heading's text with a wbr between Chinese words, so a long run without punctuation still wraps, between words. */
const words = (text?: string): ReactNode => {
  if (!keep || !text || !HAN.test(text)) return text;
  const out: ReactNode[] = [];
  let from = 0;
  for (const cut of wordCuts(text)) {
    out.push(text.slice(from, cut), <wbr key={cut} />);
    from = cut;
  }
  out.push(text.slice(from));
  return out;
};

/**
 * The BCP 47 tag for a site locale, for lang attributes, hreflang and search engines. Chinese sites default to
 * Hong Kong (Traditional) wording; Simplified is Mainland China.
 */
export const langTag = (locale: string) =>
  ({ 'zh-Hant': 'zh-HK', 'zh-Hans': 'zh-CN', zh: 'zh-HK', 'zh-HK': 'zh-HK', 'zh-TW': 'zh-TW', 'zh-CN': 'zh-CN' })[locale] ?? locale;
const t = site.theme;
/** The direction sets everything in directions.css. The theme only overrides colours and the font pair chosen in the preview. */
const vars = Object.fromEntries(
  ([
    ['--primary', t.primary], ['--on-primary', t.onPrimary], ['--accent', t.accent], ['--bg', t.bg], ['--tint', t.tint], ['--text', t.text], ['--muted', t.muted],
    ['--font-display', t.fontDisplay], ['--font-body', t.fontBody],
  ] as const).filter(([, v]) => v),
) as CSSProperties;

/**
 * A couple's monogram before their names in the header (flag wedding_monogram, L-73 gap 1): their two initials in a
 * double ring, in the display face. Styled inline so that every site without one renders byte for byte as before; hidden
 * from screen readers, which read the names beside it.
 */
const MONOGRAM_BRAND: CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: '0.7em' };
const MONOGRAM_RING: CSSProperties = {
  display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flex: 'none', width: '3.6em', height: '3.6em', borderRadius: '50%',
  border: '1px solid var(--primary)', boxShadow: 'inset 0 0 0 3px var(--bg), inset 0 0 0 4px var(--primary)', color: 'var(--primary)',
  fontFamily: 'var(--font-display)', fontWeight: 500, fontStyle: 'italic', fontSize: '0.64em', letterSpacing: 0, lineHeight: 1,
};
const Monogram = ({ letters }: { letters: [string, string] }) => (
  <span aria-hidden="true" data-monogram="" style={MONOGRAM_RING}>{letters[0]}<span style={{ fontSize: '0.7em', margin: '0 0.12em', opacity: 0.8 }}>&amp;</span>{letters[1]}</span>
);

type Ctx = { href: (page: string) => string; labels: Record<string, string>; level: number; page: string; locale: string; privacy?: string };

/** Item titles sit one level below their section's heading, so heading levels never skip. */
const SubLevel = createContext<'h2' | 'h3'>('h3');
const Sub = ({ className = '', children }: { className?: string; children?: ReactNode }) => {
  const Tag = useContext(SubLevel);
  return <Tag className={`h3 ${className}`.trim()}>{children}</Tag>;
};

const Heading = ({ section, center, level, children }: { section: Section; center?: boolean; level: number; children?: ReactNode }) => {
  const Title = level === 1 ? 'h1' : 'h2';
  return (
    <div className={center ? 'head head-center' : 'head'}>
      <div className="head-text">
        {section.eyebrow && <p className="eyebrow">{section.eyebrow}</p>}
        {section.heading && <Title style={keep}>{words(section.heading)}</Title>}
        {section.body && <p className="lead">{section.body}</p>}
      </div>
      {children}
    </div>
  );
};

// An outside address opens in a new tab, like the messaging section's own button: WhatsApp's wa.me, and a Stripe
// Payment Link (P-98), which only Business details puts on a site, with flag pay_link_button on (`payLinkHref`).
const NEW_TAB = /^https:\/\/(wa\.me\/|buy\.stripe\.com\/[A-Za-z0-9_-]{1,200}$)/;
// A tap-to-call button ("Call us +852 2345 6789") rings the number it shows: a theme sets `tel:` only from the owner's
// own dialable number (7 to 15 digits). Before this, the button opened the Contact page instead. Anything else that
// starts with tel: is not drawn as a link; the button keeps its page.
const TEL = /^tel:\+?\d{7,15}$/;
const ownHref = (cta: Cta, href: Ctx['href']) => (cta.href && TEL.test(cta.href) ? cta.href : ctaHref(cta, href));
const Btn = ({ cta, style, href }: { cta?: Cta; style: string; href: Ctx['href'] }) =>
  cta ? (cta.href && NEW_TAB.test(cta.href) ? <a href={cta.href} className={`btn ${style}`} target="_blank" rel="noopener noreferrer">{cta.label}</a> : <a href={ownHref(cta, href)} className={`btn ${style}`}>{cta.label}</a>) : null;
const TextLink = ({ cta, href }: { cta?: Cta; href: Ctx['href'] }) =>
  cta ? <a href={ownHref(cta, href)} className="text-link">{cta.label}<Icon name="arrow" /></a> : null;

const Actions = ({ section, href, invert }: { section: Section; href: Ctx['href']; invert?: boolean }) =>
  section.cta || section.secondaryCta ? (
    <div className="actions">
      <Btn cta={section.cta} style={invert ? 'btn-invert' : 'btn-primary'} href={href} />
      <Btn cta={section.secondaryCta} style={invert ? 'btn-outline-invert' : 'btn-outline'} href={href} />
    </div>
  ) : null;

const Facts = ({ section }: { section: Section }) =>
  section.facts?.length ? (
    <ul className="facts">
      {section.facts.map((f) => <li key={f.text}><Icon name={f.icon ?? 'spark'} /><span>{f.text}</span></li>)}
    </ul>
  ) : null;

const Copy = ({ section }: { section: Section }) => (
  <>
    {section.paragraphs?.map((p) => <p key={p} className="para">{p}</p>)}
    {section.bullets && (
      <ul className="ticks">{section.bullets.map((b) => <li key={b}><Icon name="check" />{b}</li>)}</ul>
    )}
  </>
);

type Turnstile = { render: (el: HTMLElement, opts: Record<string, unknown>) => string; reset: (id: string) => void; remove?: (id: string) => void };

/**
 * Flag legal_theme: Midas adds this to each published page and takes the marked sections out of its HTML, so a section
 * marked `dropUnfilled` whose [placeholder] was never filled is not on the live site. Read on the first render, so
 * hydration matches the published HTML. Preview and export keep the section, labelled.
 */
const dropsUnfilled = () => typeof document !== 'undefined' && Boolean(document.querySelector('meta[name="midas-drop-unfilled"]'));
const UNFILLED = /\[[^\[\]\n]{2,80}\]/;
const unfilled = (s: Section) =>
  Boolean(s.dropUnfilled) && UNFILLED.test([s.eyebrow, s.heading, s.body, ...(s.paragraphs ?? []), ...(s.bullets ?? []), ...(s.items ?? []).flatMap((i) => [i.title, i.text])].filter(Boolean).join('\n'));

/**
 * #2391: the "Placeholder: replace with your real details" chip is a note for the owner, never for visitors. Midas adds
 * this meta to each published page and takes the chips out of its HTML (`applyOwnerOnly`, matched by their exact
 * words) and the sections marked `ownerNote` (their wrapper's `data-midas-owner-note`), so both show in preview and export only and their HTML is unchanged. Read on the first render, so hydration matches the published HTML.
 */
const ownerOnlyHidden = () => typeof document !== 'undefined' && Boolean(document.querySelector('meta[name="midas-owner-only"]'));
const PlaceholderTag = ({ label }: { label: string }) => (ownerOnlyHidden() ? null : <p className="tag">{label}</p>);

/** Midas Forms adds its address to each published page. Without it (preview, export) the form is a labelled demo. */
const formSettings = () => {
  if (typeof document === 'undefined') return null;
  const endpoint = document.querySelector<HTMLMetaElement>('meta[name="midas-form"]')?.content;
  if (!endpoint || !/^https?:\/\//.test(endpoint)) return null;
  return { endpoint, turnstile: document.querySelector<HTMLMetaElement>('meta[name="midas-form-turnstile"]')?.content ?? '' };
};

const loadTurnstile = () =>
  new Promise<Turnstile>((resolve, reject) => {
    const w = window as unknown as { turnstile?: Turnstile };
    if (w.turnstile) return resolve(w.turnstile);
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.onload = () => (w.turnstile ? resolve(w.turnstile) : reject(new Error('turnstile')));
    script.onerror = () => reject(new Error('turnstile'));
    document.head.append(script);
  });

/** Print artwork limits, the same as the server's (packages/core/src/form-attachments.ts): checked here first so a visitor is not made to upload 150 MB to hear no. */
const ARTWORK_MAX_FILES = 3;
const ARTWORK_MAX_BYTES = 50 * 1024 * 1024;
const PERMIT_TYPES = /\.(pdf|png|jpe?g)$/i;
const ARTWORK_ACCEPT = '.pdf,.ai,.psd,.eps,.tif,.tiff,.png,.jpg,.jpeg,application/pdf,image/vnd.adobe.photoshop,image/png,image/jpeg,image/tiff';

/**
 * Email fallback (#1852, Fly Digital Print launch): a site whose labels name `formEmailTo` never shows the demo form.
 * When the page has no Midas Forms address (forms off, preview, export), or the online send fails, the visitor's own
 * entries become an email to that address, opened in their email app by a plain link they press. Nothing is said to be
 * sent: the page says it is not sent until they press Send in their email. Files can't ride a mailto: link, so the
 * page asks them to attach artwork to that email.
 */
type MailDraft = { href: string; text: string; files: boolean };
const MAIL_FIELDS: [string, string, string][] = [
  ['name', 'formName', 'Name'],
  ['quote_business', 'quoteBusiness', 'Business name'],
  ['sample_business', 'sampleBusiness', 'Business name'],
  ['email', 'formEmail', 'Email'],
  ['phone', 'quotePhone', 'Phone'],
  ['quote_product', 'quoteProduct', 'Product'],
  ['quote_width', 'quoteWidth', 'Width (in)'],
  ['quote_height', 'quoteHeight', 'Height (in)'],
  ['quote_material', 'quoteMaterial', 'Material'],
  ['quote_quantity', 'quoteQuantity', 'Quantity'],
  ['quote_finishing', 'quoteFinishing', 'Finishing'],
  ['quote_wanted_by', 'quoteWantedBy', 'Wanted by'],
  ['sample_street', 'sampleStreet', 'Street address'],
  ['sample_street2', 'sampleStreet2', 'Address line 2'],
  ['sample_city', 'sampleCity', 'City'],
  ['sample_region', 'sampleRegion', 'State'],
  ['sample_postcode', 'samplePostcode', 'Zip'],
  ['sample_country', 'sampleCountry', 'Country'],
];
/** Server refusals the visitor fixes on the form itself. Any other (`invalidRequest` when forms are off, 5xx, rate limits) offers email. */
const FIXABLE_CODES = new Set(['invalidEmail', 'invalidContact', 'invalidQuote', 'invalidSample', 'invalidBooking', 'invalidRsvp', 'captchaFailed']);
/** Most email apps take a mailto: link up to about 2,000 characters; a longer note is cut there and kept whole in the copy box. */
const MAIL_HREF_MAX = 1800;
const mailDraft = (to: string, subject: string, data: FormData, labels: Record<string, string>, notesLabel: string, filesLabel: string): MailDraft => {
  const value = (k: string) => String(data.get(k) ?? '').trim();
  const lines = MAIL_FIELDS.flatMap(([k, label, fallback]) => (value(k) ? [`${(labels[label] ?? fallback).replace(/\s*\(optional\)\s*$/i, '')}: ${value(k)}`] : []));
  const files = data.getAll('artwork').filter((f): f is File => typeof f !== 'string' && f.size > 0).map((f) => f.name);
  if (files.length) lines.push(`${filesLabel}: ${files.join(', ')}`);
  const note = value('message');
  const body = (n: string) => [...lines, ...(n ? ['', `${notesLabel}:`, n] : [])].join('\r\n');
  const text = body(note);
  let cut = note;
  const link = (b: string) => `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(b)}`;
  // Cut whole characters (Array.from), never half an emoji: a lone surrogate makes encodeURIComponent throw.
  while (cut && link(body(cut)).length > MAIL_HREF_MAX) cut = Array.from(cut).slice(0, Math.max(0, Array.from(cut).length - 200)).join('');
  return { href: link(cut === note ? text : body(`${cut}…`)), text, files: files.length > 0 };
};

/** `booking` turns the form into a booking request (flag booking_requests): a date and time, and party size when asked. `rsvp` turns it into a wedding RSVP (flag wedding_theme): yes or no, guests, and a meal note when asked. `quote` makes it a print quote request; with `artwork` it takes up to three files (T-1), and every refusal says to email the artwork instead. `contact="phone_or_email"` adds a phone field: a phone or an email is enough, and a typed email must still be valid (#1665). */
/** A reseller account request's fields: form name, label key, fallback label, required. The answers become the message's first lines. */
export const RESELLER_FIELDS: [string, string, string, boolean][] = [
  ['reseller_business', 'resellerBusiness', 'Business name', true],
  ['reseller_phone', 'resellerPhone', 'Phone', true],
  ['reseller_street', 'resellerStreet', 'Street address', true],
  ['reseller_city', 'resellerCity', 'City', true],
  ['reseller_region', 'resellerRegion', 'State or province', true],
  ['reseller_postcode', 'resellerPostcode', 'Zip or postal code', true],
  ['reseller_country', 'resellerCountry', 'Country (optional)', false],
  ['reseller_id', 'resellerId', 'Resale certificate, state sales tax ID, reseller ID or license number (optional: any document listed above, not a Social Security number)', false],
  ['reseller_type', 'resellerType', 'Type of business, such as sign shop, print broker or agency (optional)', false],
  ['reseller_website', 'resellerWebsite', 'Website (optional)', false],
];
/** The notes box on a reseller request is shorter, so the folded message stays inside the server's 5,000 characters. */
export const RESELLER_NOTES_MAX = 3000;
/** The forms server's limit on a message. */
const RESELLER_MESSAGE_MAX = 5000;
/** The reseller fields that are missing or wrong: empty required answers, and a phone the server would refuse (same rule as phoneOf in core/src/forms.ts). */
export const resellerProblems = (get: (name: string) => string): string[] => {
  const phone = get('reseller_phone').trim();
  const digits = phone.replace(/\D/g, '').length;
  const phoneWrong = !/^[0-9+\-(). ]+$/.test(phone) || digits < 7 || digits > 20;
  // In page order, so the first one is the first wrong field the visitor meets.
  return RESELLER_FIELDS.filter(([name, , , required]) => (required && !get(name).trim()) || (name === 'reseller_phone' && phoneWrong)).map(([name]) => name);
};
/** A message's length as a multipart post sends it, where each line break becomes two characters. */
const sentLength = (text: string) => text.length + (text.match(/\n/g)?.length ?? 0);
/** A field's label without its trailing "(optional)" or other parenthetical, for the message and the error line. */
const resellerLabel = (labels: Record<string, string>, key: string, fallback: string) => (labels[key] ?? fallback).replace(/\s*\(.*\)\s*$/, '');
/** Folds a reseller request's answers into one message ("label: answer" lines, then the notes), or null when resellerProblems finds any. */
export const resellerMessage = (get: (name: string) => string, labels: Record<string, string>): string | null => {
  if (resellerProblems(get).length) return null;
  const lines: string[] = [];
  for (const [name, key, fallback] of RESELLER_FIELDS) {
    const value = get(name).trim().replace(/\s+/g, ' ');
    if (value) lines.push(`${resellerLabel(labels, key, fallback)}: ${value}`);
  }
  const head = [labels.resellerHeading ?? 'Reseller account request', ...lines].join('\n');
  const notesHead = `\n\n${labels.resellerNotes ?? 'Notes'}:\n`;
  // The server allows 5,000 characters, counted as sent: the notes are cut so the whole message fits, with a margin.
  const room = RESELLER_MESSAGE_MAX - sentLength(head + notesHead) - 20;
  let used = 0;
  let notes = '';
  for (const ch of get('message').replace(/\r\n?/g, '\n').trim().slice(0, RESELLER_NOTES_MAX)) {
    const size = ch === '\n' ? 2 : ch.length;
    if (used + size > room) break;
    used += size;
    notes += ch;
  }
  notes = notes.trim();
  return notes ? `${head}${notesHead}${notes}` : head;
};

const ContactForm = ({ labels, page, locale, booking, rsvp, quote, artworkCheck, sample, reseller, contact, collection, privateChoice, consultation }: { labels: Record<string, string>; page: string; locale: string; booking?: { party?: boolean }; rsvp?: { meal?: boolean; siteData?: boolean }; quote?: { artwork?: boolean; fields?: { products?: string[] } }; artworkCheck?: boolean; sample?: { address?: boolean }; reseller?: boolean; contact?: 'phone_or_email'; collection?: { heading: string; lines: string[] }; privateChoice?: { label: string }; consultation?: { topicLabel: string; topicMax: number } }) => {
  const phoneForm = contact === 'phone_or_email';
  const job = quote?.fields;
  // A print sample request with the shipping fields (flag print_sample_fields, gap G10 on #2076).
  const ship = Boolean(sample?.address) && !quote;
  // A reseller account request: a plain message whose first lines are the business details (see resellerMessage).
  const signup = Boolean(reseller) && !quote && !ship && !booking && !rsvp && !consultation && contact !== 'phone_or_email';
  // A consultation topic only (A-T28): never on a booking, RSVP, quote or sample form.
  const topic = consultation && !booking && !rsvp && !quote && !ship ? consultation : undefined;
  const [attending, setAttending] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'demo'>('idle');
  const [error, setError] = useState('');
  // The reseller fields that were missing or wrong at the last send, marked aria-invalid (and the email is not).
  const [resellerBad, setResellerBad] = useState<string[]>([]);
  // The resale permit file was refused: the file field is marked, not the email field.
  const [permitBad, setPermitBad] = useState(false);
  const [settings, setSettings] = useState<{ endpoint: string; turnstile: string; siteData?: boolean } | null>(null);
  // Email fallback (see mailDraft): only for a plain, quote or sample form whose site names a real address.
  const mailTo = !booking && !rsvp && labels.formEmailTo && PLAIN_EMAIL.test(labels.formEmailTo.trim()) ? labels.formEmailTo.trim() : '';
  const [mail, setMail] = useState<MailDraft | null>(null);
  const checkFailed = useRef(false);
  const [startedAt, setStartedAt] = useState(0);
  const [token, setToken] = useState('');
  // A guest's earlier RSVP on site data, kept on this device so they can change it (Fable finding 5 on #1715).
  const [saved, setSaved] = useState<SavedReply | null>(null);
  const [updated, setUpdated] = useState(false);
  // The earlier reply could not be read back (429, 5xx, offline): it is kept, but never overwritten blind (#1754 review).
  const [loadFailed, setLoadFailed] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const widget = useRef<string | undefined>(undefined);
  // A copy of each request for the backend's inbox (labels.inboxCopy "on"): saved to the site's data after the email is sent.
  // It needs its own human check (a Turnstile token is used once), drawn only when Cloudflare wants the visitor to act.
  const inboxOn = labels.inboxCopy === 'on' && !booking && !rsvp;
  const [inbox, setInbox] = useState<ReturnType<typeof siteDataSettings>>(null);
  const [inboxToken, setInboxToken] = useState('');
  const inboxBox = useRef<HTMLDivElement>(null);
  const inboxWidget = useRef<string | undefined>(undefined);
  // A category page's quote link (flag print_category_pages, gap C3) names its product in `?product=`: chosen here only
  // when it is one of the select's own choices, read after hydration so the prerendered HTML matches.
  const productPick = useRef<HTMLSelectElement>(null);
  const materialPick = useRef<HTMLInputElement>(null);
  // A quote's thank-you line replaces the whole form, so the page would land on the footer: it is scrolled into view
  // below the sticky header (html's scroll-padding-top) and focused, so a reseller sees it and a screen reader reads it (L-177, #1852 item 2).
  const sentLine = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    const line = sentLine.current;
    if (!(state === 'sent' && (quote || signup) && line)) return;
    line.scrollIntoView?.({ block: 'nearest' });
    line.focus({ preventScroll: true });
  }, [state]);
  // After a file refusal the files leave the form, so "send without them" needs no reload (#1852 7083663159).
  const artworkPick = useRef<HTMLInputElement>(null);
  const refuseArtwork = (line: string) => {
    if (artworkPick.current) artworkPick.current.value = '';
    const cleared = signup ? labels.permitCleared ?? 'We took the file off the form. You can send your request without it, or choose another file.' : labels.artworkCleared;
    setError(cleared ? `${line} ${cleared}` : line);
    if (signup) setPermitBad(true);
  };
  // The artwork check page: the file's measured size against the ordered size (see artworkSize.ts).
  const checkOn = Boolean(artworkCheck && quote?.artwork);
  const [checkFile, setCheckFile] = useState<Measured | null>(null);
  const [checkBusy, setCheckBusy] = useState(false);
  const [ordered, setOrdered] = useState({ w: '', h: '' });
  const [anyway, setAnyway] = useState(false);
  const [ack, setAck] = useState(false);
  const orderPick = useRef<HTMLInputElement>(null);
  const orderedNums = { w: Number(ordered.w), h: Number(ordered.h) };
  const orderedOk = orderedNums.w > 0 && orderedNums.h > 0 && /^\d{1,4}(\.\d{1,3})?$/.test(ordered.w.trim()) && /^\d{1,4}(\.\d{1,3})?$/.test(ordered.h.trim());
  const verdict: Verdict | 'manual' | null = !checkFile ? null : checkFile.kind === 'manual' ? 'manual' : orderedOk ? compareSize(orderedNums, checkFile) : null;
  useEffect(() => {
    if (!checkOn) return;
    try {
      const q = new URLSearchParams(window.location.search);
      const n = (k: string) => { const v = (q.get(k) ?? '').trim(); return /^\d{1,4}(\.\d{1,3})?$/.test(v) ? v : ''; };
      setOrdered({ w: n('w'), h: n('h') });
      const order = (q.get('order') ?? '').trim().slice(0, 40);
      if (orderPick.current && order && /^[\p{L}\p{N} #\-_.]+$/u.test(order)) orderPick.current.value = order;
    } catch { /* no query: the visitor types them */ }
  }, []);
  useEffect(() => { setAnyway(false); setAck(false); }, [ordered.w, ordered.h]);
  useEffect(() => { if (anyway) ackBox.current?.focus(); }, [anyway]);
  // Only the newest file's reading counts: an older, slower reading must not set the result for a newer file.
  const readCount = useRef(0);
  const ackBox = useRef<HTMLInputElement>(null);
  const readFile = async (file: File | undefined) => {
    const mine = ++readCount.current;
    setAnyway(false); setAck(false); setCheckFile(null);
    if (!file) { setCheckBusy(false); return; }
    setCheckBusy(true);
    const m = await measureArtwork(file);
    if (mine !== readCount.current) return;
    setCheckBusy(false);
    setCheckFile(m);
  };
  const differentFile = () => {
    readCount.current++;
    setCheckBusy(false);
    if (artworkPick.current) artworkPick.current.value = '';
    setCheckFile(null); setAnyway(false); setAck(false);
    artworkPick.current?.focus();
  };
  useEffect(() => {
    const select = productPick.current;
    if (!select) return;
    let wanted: string | null = null;
    try { wanted = new URLSearchParams(window.location.search).get('product'); } catch { return; }
    if (wanted && Array.from(select.options).some((o) => o.value === wanted && o.value !== '')) select.value = wanted;
    // The line clicked on a category page goes in Material, unless the visitor has typed there already.
    let line = '';
    try { line = (new URLSearchParams(window.location.search).get('item') ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 100); } catch { return; }
    if (line && materialPick.current && !materialPick.current.value) materialPick.current.value = line;
  }, [formKey]);
  // Read after hydration, so the prerendered HTML and the first client render match. An RSVP on site data (flag
  // rsvp_site_data) posts to the site's guest data when the page carries its address, otherwise to Midas Forms.
  useEffect(() => {
    const guestData = rsvp?.siteData ? siteDataSettings() : null;
    setSettings(guestData ? { ...guestData, siteData: true } : formSettings());
    if (inboxOn) setInbox(siteDataSettings());
    setStartedAt(Date.now());
    const kept = guestData ? readReply(guestData.endpoint) : null;
    if (!guestData || !kept) return;
    let active = true;
    setSaved(kept);
    // The stored reply fills the form; a reply the couple removed (404) is forgotten, so the guest can reply afresh.
    fetch(`${guestData.endpoint}/rsvp/${encodeURIComponent(kept.id)}`, { headers: { 'x-edit-token': kept.editToken } })
      .then(async (res) => {
        if (!active) return;
        if (res.status === 404) {
          writeReply(guestData.endpoint, null);
          return setSaved(null);
        }
        const record = res.ok ? ((await res.json().catch(() => ({}))) as { record?: { data?: Record<string, unknown> } }).record : undefined;
        if (!active) return;
        if (!record?.data) return setLoadFailed(true);
        const data = Object.fromEntries(Object.entries(record.data).filter((e): e is [string, string] => typeof e[1] === 'string'));
        setSaved({ ...kept, data });
        setAttending(data.rsvp_attending ?? '');
        setFormKey((k) => k + 1);
      })
      .catch(() => active && setLoadFailed(true));
    return () => {
      active = false;
    };
  }, [rsvp?.siteData]);
  useEffect(() => {
    if (!settings?.turnstile || !box.current) return;
    let active = true;
    loadTurnstile().then(
      (ts) => {
        if (active && box.current) widget.current = ts.render(box.current, { sitekey: settings.turnstile, language: locale, callback: setToken, 'expired-callback': () => setToken('') });
      },
      () => {
        if (!active) return;
        checkFailed.current = true;
        setError(labels.formFailed ?? '');
      },
    );
    return () => {
      active = false;
      // A re-mounted form (formKey) has a new box: drop the old widget and its token, and draw a fresh one.
      if (widget.current) (window as unknown as { turnstile?: Turnstile }).turnstile?.remove?.(widget.current);
      widget.current = undefined;
      setToken('');
    };
  }, [settings, locale, labels.formFailed, formKey]);
  useEffect(() => {
    if (!inbox?.turnstile || !inboxBox.current || !settings) return;
    let active = true;
    loadTurnstile().then(
      (ts) => {
        if (active && inboxBox.current) inboxWidget.current = ts.render(inboxBox.current, { sitekey: inbox.turnstile, language: locale, appearance: 'interaction-only', callback: setInboxToken, 'expired-callback': () => setInboxToken('') });
      },
      () => undefined,
    );
    return () => {
      active = false;
      if (inboxWidget.current) (window as unknown as { turnstile?: Turnstile }).turnstile?.remove?.(inboxWidget.current);
      inboxWidget.current = undefined;
      setInboxToken('');
    };
  }, [inbox, settings, locale, formKey]);
  // The inbox copy: the request's own fields as text and its file names, never the files. A failed copy is not shown to
  // the visitor: the email to the shop is the full record, so nothing is lost.
  const saveCopy = (data: FormData) => {
    // A message the visitor asked to keep private goes only to the shop's email.
    if (!inbox || data.get('_private')) return;
    const fields: Record<string, string> = {};
    const files: string[] = [];
    for (const [k, v] of data.entries()) {
      if (k.startsWith('_') || k.startsWith('cf-') || k === 'fax_number') continue;
      if (typeof v !== 'string') {
        if (v.name && v.size > 0) files.push(v.name.slice(0, 200));
        continue;
      }
      const s = v.trim();
      if (s) fields[k] = fields[k] ? `${fields[k]}, ${s}`.slice(0, 4000) : s.slice(0, 4000);
    }
    const form = checkOn ? 'artwork' : quote ? 'quote' : ship ? 'sample' : signup ? 'reseller' : topic ? 'consultation' : 'contact';
    const record = { kind: 'request', form, page: `/${page}`, at: new Date().toISOString(), status: 'new', note: '', fields, files };
    // The server keeps a record up to 16 KB (counted in bytes): a long message is cut first, then the longest other fields.
    const bytes = () => new TextEncoder().encode(JSON.stringify(record)).length;
    while (bytes() > 14000) {
      const longest = Object.keys(fields).sort((a, b) => fields[b]!.length - fields[a]!.length)[0];
      if (!longest || fields[longest]!.length < 2) break;
      fields[longest] = fields[longest]!.slice(0, Math.floor(fields[longest]!.length / 2));
    }
    const preview = previewTokenOfPage();
    // Not awaited, and kept alive past a page change: the visitor's thank-you line never waits on the copy.
    fetch(`${inbox.endpoint}/registration`, {
      method: 'POST',
      keepalive: true,
      headers: { 'content-type': 'application/json', ...(preview ? { 'x-midas-preview': preview } : {}) },
      body: JSON.stringify({ data: record, fax_number: String(data.get('fax_number') ?? ''), _t: String(startedAt), 'cf-turnstile-response': inboxToken }),
    }).catch(() => undefined);
  };
  // "Reply for someone else": forget this device's reply and give a blank form, so a second guest adds their own row.
  const replyAfresh = () => {
    if (settings) writeReply(settings.endpoint, null);
    setSaved(null);
    setLoadFailed(false);
    setUpdated(false);
    setError('');
    setAttending('');
    setState('idle');
    setStartedAt(Date.now());
    setFormKey((k) => k + 1);
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setResellerBad([]);
    setPermitBad(false);
    // A kept reply that has not been read back is never replaced: a PUT replaces the whole record (#1754 review).
    if (settings?.siteData && saved && !saved.data) return setError(labels.rsvpLoadFailed ?? labels.formFailed ?? '');
    const data = new FormData(event.currentTarget);
    const email = String(data.get('email') ?? '').trim();
    if (phoneForm) {
      // Same rule as the server (phoneOf in core/src/forms.ts): digits, spaces and + - ( ) . only, 7 to 20 digits.
      const phone = String(data.get('phone') ?? '').trim();
      const digits = phone.replace(/\D/g, '').length;
      const phoneOk = /^[0-9+\-(). ]+$/.test(phone) && digits >= 7 && digits <= 20;
      if (!email && !phone) return setError(labels.formContactRequired ?? 'Please leave a phone number or an email address.');
      if (phone && !phoneOk) return setError(labels.formPhoneInvalid ?? 'Please enter a valid phone number.');
      if (email && !/^\S+@\S+\.\S+$/.test(email)) return setError(labels.formInvalid ?? '');
    } else if (!/^\S+@\S+\.\S+$/.test(email)) return setError(labels.formInvalid ?? '');
    if (booking && (!data.get('booking_date') || !data.get('booking_time'))) return setError(labels.bookingRequired ?? '');
    if (rsvp && !data.get('rsvp_attending')) return setError(labels.rsvpRequired ?? '');
    const guests = String(data.get('rsvp_guests') ?? '').trim();
    if (rsvp?.siteData && guests && !(/^\d{1,2}$/.test(guests) && Number(guests) >= 1 && Number(guests) <= 20)) return setError(labels.rsvpInvalid ?? '');
    if (job) {
      // The same rules as the server (quoteOf in core/src/forms.ts): sizes up to two decimals, a whole quantity, a real date.
      const size = (k: string) => { const v = String(data.get(k) ?? '').trim(); return !v || (/^\d{1,5}(\.\d{1,2})?$/.test(v) && Number(v) > 0); };
      const qty = String(data.get('quote_quantity') ?? '').trim();
      const tel = String(data.get('phone') ?? '').trim();
      const telOk = !tel || (/^[0-9+\-(). ]+$/.test(tel) && tel.replace(/\D/g, '').length >= 7 && tel.replace(/\D/g, '').length <= 20);
      if (!size('quote_width') || !size('quote_height') || (qty && !(/^\d{1,7}$/.test(qty) && Number(qty) >= 1)) || !telOk) return setError(labels.quoteInvalid ?? labels.formInvalid ?? '');
    }
    if (ship) {
      // The same rules as the server (sampleOf in core/src/forms.ts): a street and a city, a plain postal code, a valid phone.
      const text = (k: string) => String(data.get(k) ?? '').trim();
      const tel = text('phone');
      const telOk = !tel || (/^[0-9+\-(). ]+$/.test(tel) && tel.replace(/\D/g, '').length >= 7 && tel.replace(/\D/g, '').length <= 20);
      const post = text('sample_postcode');
      if (!text('sample_street') || !text('sample_city') || (post && !/^[\p{L}\p{N}][\p{L}\p{N} -]*$/u.test(post)) || !telOk) return setError(labels.sampleInvalid ?? labels.formInvalid ?? '');
    }
    if (signup) {
      const read = (k: string) => String(data.get(k) ?? '');
      const bad = resellerProblems(read);
      if (bad.length) {
        // Marked invalid before the focus moves, so a screen reader announces it on arrival.
        flushSync(() => setResellerBad(bad));
        const first = event.currentTarget.elements.namedItem(bad[0]);
        if (first instanceof HTMLInputElement) first.focus();
        const [, key, fallback] = RESELLER_FIELDS.find(([name]) => name === bad[0])!;
        return setError(`${labels.resellerInvalid ?? labels.formInvalid ?? ''} ${labels.resellerCheck ?? 'Please check:'} ${resellerLabel(labels, key, fallback)}.`.trim());
      }
      const folded = resellerMessage(read, labels);
      if (!folded) return setError(labels.resellerInvalid ?? labels.formInvalid ?? '');
      for (const [name] of RESELLER_FIELDS) data.delete(name);
      data.set('message', folded);
      // The resale permit (Patrick, 17 Dec): one optional file. An empty file input still posts one empty file: drop it.
      const permit = data.getAll('artwork').filter((f): f is File => typeof f !== 'string' && f.size > 0);
      data.delete('artwork');
      if (permit.some((f) => !PERMIT_TYPES.test(f.name))) return refuseArtwork(labels.permitType ?? 'Please choose a PDF, PNG or JPG file for your resale permit.');
      if (permit.some((f) => f.size > ARTWORK_MAX_BYTES)) return refuseArtwork(labels.artworkTooLarge ?? labels.formFailed ?? '');
      for (const f of permit) data.append('artwork', f, f.name);
    }
    if (checkOn) {
      const text = (k: string) => String(data.get(k) ?? '').trim();
      if (!text('check_order') || !orderedOk) return setError(labels.checkInvalid ?? labels.formInvalid ?? '');
      const file = data.getAll('artwork').find((f): f is File => typeof f !== 'string' && f.size > 0);
      if (!file) return setError(labels.checkNoFile ?? 'Please choose your artwork file.');
      if (checkBusy || !checkFile) return setError(labels.checkWait ?? 'Please wait while the file is read.');
      if (verdict === 'mismatch' && !(anyway && ack)) return setError(labels.checkMismatchBlock ?? 'The file is not the size you ordered. Upload a different file, or choose Use this file anyway and tick the box.');
      const wording = labels.checkAckWording ?? 'The size of this file does not match my order. I accept responsibility for the printed result.';
      const measured = checkFile.kind === 'size' ? `${inches(checkFile.widthIn)} x ${inches(checkFile.heightIn)} in (${checkFile.format}${checkFile.dpi ? `, ${checkFile.dpi} dpi${checkFile.assumedDpi ? ' assumed' : ''}` : ''})` : `not read (${checkFile.format}); staff to check`;
      const lines = [
        `Artwork check`,
        `Order: ${text('check_order')}`,
        `Ordered size: ${inches(orderedNums.w)} x ${inches(orderedNums.h)} in`,
        `File: ${file.name.replace(/[\r\n]+/g, ' ')}`,
        `Measured size: ${measured}`,
        `Result: ${verdict === 'match' ? 'match' : verdict === 'mismatch' ? 'mismatch' : 'not checked (staff to check)'}`,
        `Customer accepted responsibility: ${verdict === 'mismatch' ? 'yes' : 'not needed'}`,
        ...(verdict === 'mismatch' ? [`Wording shown: ${wording}`] : []),
        `Sent: ${new Date().toISOString()}`,
      ];
      const notes = text('message').slice(0, 3500);
      data.set('message', notes ? `${lines.join('\n')}\nNotes: ${notes}` : lines.join('\n'));
      data.delete('check_order'); data.delete('check_width'); data.delete('check_height');
    }
    const hasJob = Boolean(job && (String(data.get('quote_product') ?? '').trim() || String(data.get('quote_quantity') ?? '').trim()));
    if (!booking && !rsvp && !hasJob && !String(data.get('message') ?? '').trim()) return setError(labels.formMessageRequired ?? labels.formInvalid ?? '');
    if (quote?.artwork) {
      // An empty file input still posts one nameless, empty file: drop it, so a quote without artwork is a plain quote.
      const files = data.getAll('artwork').filter((f): f is File => typeof f !== 'string' && f.size > 0);
      data.delete('artwork');
      if (files.length > ARTWORK_MAX_FILES) return refuseArtwork(labels.artworkTooMany ?? labels.formFailed ?? '');
      if (files.some((f) => f.size > ARTWORK_MAX_BYTES)) return refuseArtwork(labels.artworkTooLarge ?? labels.formFailed ?? '');
      for (const f of files) data.append('artwork', f, f.name);
    }
    setError('');
    const draft = () =>
      mailDraft(
        mailTo,
        (quote ? labels.formEmailSubjectQuote : ship ? labels.formEmailSubjectSample : signup ? labels.formEmailSubjectReseller : labels.formEmailSubject) ?? (quote ? 'Quote request' : ship ? 'Sample request' : signup ? 'Reseller account request' : 'Message from the website'),
        data,
        labels,
        job ? labels.quoteNotes ?? 'Notes' : ship ? labels.sampleNotes ?? 'Notes' : labels.formMessage ?? 'Message',
        signup ? labels.permitEmailFilesLine ?? 'Resale permit (attached to this email)' : labels.formEmailFilesLine ?? 'Artwork files (attached to this email)',
      );
    setMail(null);
    if (!settings) {
      if (mailTo) return setMail(draft());
      return setState('demo');
    }
    if (settings.turnstile && !token) {
      setError(labels.formCaptcha ?? '');
      // The check could not load (blocked or offline): the visitor still has a way to send, by email.
      if (mailTo && checkFailed.current) setMail(draft());
      return;
    }
    const offerMail = () => {
      if (mailTo) setMail(draft());
    };
    data.set('_t', String(startedAt));
    data.set('_page', `/${page}`);
    data.set('_locale', locale);
    if (booking) data.set('_kind', 'booking');
    if (rsvp) data.set('_kind', 'rsvp');
    if (quote) data.set('_kind', 'quote');
    // The forms server takes files only on a quote request, as the artwork check page does, so a reseller request with
    // its permit attached goes as one. Its message still opens "Reseller account request", and the inbox copy is filed as a reseller request; the shop's email subject may read as a quote request.
    if (signup && data.getAll('artwork').length > 0) data.set('_kind', 'quote');
    if (ship) data.set('_kind', 'sample');
    if (topic) data.set('_kind', 'consultation');
    if (phoneForm) data.set('_contact', 'phone_or_email');
    if (token) data.set('cf-turnstile-response', token);
    setState('sending');
    try {
      // Site data takes JSON: the reply goes in `data` (stored as text, shown to the couple as text), the spam fields beside it.
      const reply = settings.siteData
        ? Object.fromEntries((['name', 'email', 'rsvp_attending', 'rsvp_guests', 'rsvp_meal', 'message'] as const).map((k) => [k, String(data.get(k) ?? '').trim()]).filter(([, v]) => v))
        : null;
      const stored = reply ? { ...reply, _page: `/${page}`, _locale: locale } : null;
      const create = () =>
        fetch(`${settings.endpoint}/rsvp`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ data: stored, fax_number: String(data.get('fax_number') ?? ''), _t: String(startedAt), 'cf-turnstile-response': token }),
        });
      // A guest who replied before on this device changes that reply instead of adding a second one.
      const changed = Boolean(stored && saved);
      const res = stored && saved
        ? await fetch(`${settings.endpoint}/rsvp/${encodeURIComponent(saved.id)}`, { method: 'PUT', headers: { 'content-type': 'application/json', 'x-edit-token': saved.editToken }, body: JSON.stringify({ data: stored }) })
        : stored
          ? await create()
          : await fetch(settings.endpoint, { method: 'POST', body: data });
      if (stored && saved && res.status === 404) {
        // The couple removed the earlier reply: forget it and ask the guest to send this one as new (a fresh
        // Turnstile check may be needed for a create, so it is never sent on the guest's behalf).
        writeReply(settings.endpoint, null);
        setSaved(null);
        setState('idle');
        return setError(labels.rsvpRemoved ?? labels.formFailed ?? '');
      }
      if (res.ok) {
        if (!stored) saveCopy(data);
        if (stored) {
          const created = changed ? null : ((await res.json().catch(() => ({}))) as { id?: unknown; editToken?: unknown });
          const next = changed && saved ? { ...saved, data: stored } : typeof created?.id === 'string' && typeof created.editToken === 'string' ? { id: created.id, editToken: created.editToken, data: stored } : null;
          if (next) writeReply(settings.endpoint, next);
          setSaved(next);
          setUpdated(changed);
        }
        return setState('sent');
      }
      const code = ((await res.json().catch(() => ({}))) as { error?: string }).error;
      // A refusal the visitor can fix on the form (a field, a file, the check) keeps them here; anything else (forms
      // switched off, server error, rate limit) also offers the same entries by email.
      // A reseller request with a permit goes as a quote; a quote refusal there is nothing the visitor can fix, so offer email.
      if (!(code && (FIXABLE_CODES.has(code) || code.startsWith('artwork'))) || (signup && code === 'invalidQuote')) offerMail();
      if (signup && code?.startsWith('artwork')) refuseArtwork((code === 'artworkTooLarge' ? labels.artworkTooLarge : code === 'artworkType' || code === 'artworkNotAllowed' ? labels.permitType : labels.permitFailed) ?? labels.formFailed ?? '');
      else if (quote && code?.startsWith('artwork')) refuseArtwork(labels[code] ?? labels.artworkFailed ?? labels.formFailed ?? '');
      else setError(code === 'rateLimited' ? labels.formRateLimited ?? '' : code === 'invalidEmail' ? labels.formInvalid ?? '' : code === 'invalidContact' ? labels.formContactRequired ?? 'Please leave a phone number or an email address.' : code === 'captchaFailed' ? labels.formCaptcha ?? '' : code === 'invalidBooking' ? labels.bookingInvalid ?? '' : code === 'invalidRsvp' ? labels.rsvpInvalid ?? '' : code === 'invalidQuote' && signup ? labels.formFailed ?? '' : code === 'invalidQuote' ? labels.quoteInvalid ?? labels.formInvalid ?? '' : code === 'invalidSample' ? labels.sampleInvalid ?? labels.formInvalid ?? '' : code === 'collectionFull' ? labels.rsvpClosed ?? labels.formFailed ?? '' : (quote ? labels.quoteFailed : undefined) ?? labels.formFailed ?? '');
    } catch {
      setError((quote ? labels.quoteFailed : undefined) ?? labels.formFailed ?? '');
      offerMail();
    }
    setState('idle');
    if (token && widget.current) {
      setToken('');
      (window as unknown as { turnstile?: Turnstile }).turnstile?.reset(widget.current);
    }
  };
  if (state === 'sent' && rsvp && saved)
    return (
      <div className="form">
        <p role="status" className="notice">{updated ? labels.rsvpUpdated ?? labels.rsvpSent ?? labels.formSent : labels.rsvpSent ?? labels.formSent}</p>
        <button type="button" className="btn" onClick={() => { setState('idle'); setAttending(saved.data?.rsvp_attending ?? ''); setFormKey((k) => k + 1); setStartedAt(Date.now()); }}>{labels.rsvpChange ?? 'Change my reply'}</button>
        <button type="button" className="btn" onClick={replyAfresh}>{labels.rsvpSomeoneElse ?? 'Reply for someone else'}</button>
      </div>
    );
  if (state === 'sent') return <p ref={sentLine} role="status" className="notice" {...(quote || signup ? { tabIndex: -1, style: { scrollMarginBottom: '1rem' } } : {})}>{checkOn ? labels.checkSent ?? labels.formSent : booking ? labels.bookingSent ?? labels.formSent : rsvp ? labels.rsvpSent ?? labels.formSent : quote ? labels.quoteSent ?? labels.formSent : signup ? labels.resellerSent ?? labels.formSent : labels.formSent}</p>;
  if (state === 'demo') return <p role="status" className="notice">{labels.formMock}</p>;
  return (
    <form key={formKey} onSubmit={submit} noValidate className="form">
      {rsvp && saved && (
        <div className="form-row">
          {saved.data ? <p className="notice">{labels.rsvpSaved ?? 'We have your reply. You can change it below.'}</p> : loadFailed && <p className="notice">{labels.rsvpLoadFailed ?? labels.formFailed}</p>}
          <button type="button" className="btn" onClick={replyAfresh}>{labels.rsvpSomeoneElse ?? 'Reply for someone else'}</button>
        </div>
      )}
      <label>{labels.formName}<input name="name" autoComplete="name" maxLength={200} defaultValue={saved?.data?.name} /></label>
      {phoneForm ? (
        <>
          <label>{labels.formPhone ?? 'Phone'}<input name="phone" type="tel" autoComplete="tel" inputMode="tel" maxLength={40} aria-invalid={Boolean(error)} /></label>
          <label>{labels.formEmailOptional ?? 'Email (optional if you leave a phone)'}<input name="email" type="email" autoComplete="email" maxLength={254} aria-invalid={Boolean(error)} /></label>
        </>
      ) : (
        <label>{labels.formEmail}<input name="email" type="email" autoComplete="email" maxLength={254} aria-invalid={Boolean(error) && !resellerBad.length && !permitBad} defaultValue={saved?.data?.email} /></label>
      )}
      {booking && (
        <div className="form-row">
          <label>{labels.bookingDate ?? 'Date'}<input name="booking_date" type="date" required /></label>
          <label>{labels.bookingTime ?? 'Time'}<input name="booking_time" type="time" required /></label>
          {booking.party && <label>{labels.bookingParty ?? 'Guests'}<input name="party_size" type="number" min={1} max={100} inputMode="numeric" /></label>}
        </div>
      )}
      {rsvp && (
        <fieldset className="form-row">
          <legend>{labels.rsvpAttending ?? 'Will you come?'}</legend>
          <label><input type="radio" name="rsvp_attending" value="yes" defaultChecked={saved?.data?.rsvp_attending === 'yes'} onChange={() => setAttending('yes')} />{labels.rsvpYes ?? 'Joyfully accept'}</label>
          <label><input type="radio" name="rsvp_attending" value="no" defaultChecked={saved?.data?.rsvp_attending === 'no'} onChange={() => setAttending('no')} />{labels.rsvpNo ?? 'Regretfully decline'}</label>
          {attending === 'yes' && <label>{labels.rsvpGuests ?? 'Number of guests'}<input name="rsvp_guests" type="number" min={1} max={20} inputMode="numeric" defaultValue={saved?.data?.rsvp_guests} /></label>}
          {attending === 'yes' && rsvp.meal && <label>{labels.rsvpMeal ?? 'Meal or dietary needs'}<input name="rsvp_meal" maxLength={100} defaultValue={saved?.data?.rsvp_meal} /></label>}
        </fieldset>
      )}
      {job && (
        <>
          <label>{labels.quoteBusiness ?? 'Business name'}<input name="quote_business" autoComplete="organization" maxLength={200} /></label>
          {!phoneForm && <label>{labels.quotePhone ?? 'Phone'}<input name="phone" type="tel" autoComplete="tel" inputMode="tel" maxLength={40} /></label>}
          <fieldset className="form-row" data-quote-job="">
            <legend>{labels.quoteJob ?? 'The job'}</legend>
            {job.products?.length ? (
              <label>{labels.quoteProduct ?? 'Product'}<select ref={productPick} name="quote_product" defaultValue=""><option value="">{labels.quoteProductPick ?? 'Choose a product'}</option>{job.products.map((p) => <option key={p} value={p}>{p}</option>)}<option value={labels.quoteProductOther ?? 'Other'}>{labels.quoteProductOther ?? 'Other'}</option></select></label>
            ) : (
              <label>{labels.quoteProduct ?? 'Product'}<input name="quote_product" maxLength={100} /></label>
            )}
            <label>{labels.quoteWidth ?? 'Width (in)'}<input name="quote_width" inputMode="decimal" maxLength={8} /></label>
            <label>{labels.quoteHeight ?? 'Height (in)'}<input name="quote_height" inputMode="decimal" maxLength={8} /></label>
            <label>{labels.quoteMaterial ?? 'Material'}<input ref={materialPick} name="quote_material" maxLength={100} /></label>
            <label>{labels.quoteQuantity ?? 'Quantity'}<input name="quote_quantity" type="number" min={1} max={9999999} inputMode="numeric" /></label>
            <label>{labels.quoteFinishing ?? 'Finishing (sewing, Velcro and so on)'}<input name="quote_finishing" maxLength={200} /></label>
            <label>{labels.quoteWantedBy ?? 'Wanted by (optional)'}<input name="quote_wanted_by" type="date" /></label>
          </fieldset>
        </>
      )}
      {ship && (
        <>
          <label>{labels.sampleBusiness ?? 'Business name'}<input name="sample_business" autoComplete="organization" maxLength={200} /></label>
          {!phoneForm && <label>{labels.samplePhone ?? 'Phone'}<input name="phone" type="tel" autoComplete="tel" inputMode="tel" maxLength={40} /></label>}
          <fieldset data-sample-address="">
            <legend>{labels.sampleAddress ?? 'Where to send the samples'}</legend>
            <label>{labels.sampleStreet ?? 'Street address'}<input name="sample_street" autoComplete="address-line1" maxLength={200} required /></label>
            <label>{labels.sampleStreet2 ?? 'Address line 2 (optional)'}<input name="sample_street2" autoComplete="address-line2" maxLength={200} /></label>
            <div className="form-row">
              <label>{labels.sampleCity ?? 'City'}<input name="sample_city" autoComplete="address-level2" maxLength={100} required /></label>
              <label>{labels.sampleRegion ?? 'State or region (optional)'}<input name="sample_region" autoComplete="address-level1" maxLength={100} /></label>
            </div>
            <div className="form-row">
              <label>{labels.samplePostcode ?? 'Postal code (optional)'}<input name="sample_postcode" autoComplete="postal-code" maxLength={20} /></label>
              <label>{labels.sampleCountry ?? 'Country (optional)'}<input name="sample_country" autoComplete="country-name" maxLength={100} /></label>
            </div>
          </fieldset>
        </>
      )}
      {signup && (
        <fieldset data-reseller="">
          <legend>{labels.resellerLegend ?? 'Your business'}</legend>
          {RESELLER_FIELDS.map(([name, key, fallback, required]) => (
            <label key={name}>{labels[key] ?? fallback}<input name={name} aria-invalid={resellerBad.includes(name)} maxLength={name === 'reseller_postcode' ? 20 : name === 'reseller_phone' ? 40 : name === 'reseller_city' || name === 'reseller_region' || name === 'reseller_country' ? 100 : 200} required={required} {...(name === 'reseller_phone' ? { type: 'tel', autoComplete: 'tel', inputMode: 'tel' as const } : name === 'reseller_business' ? { autoComplete: 'organization' } : name === 'reseller_street' ? { autoComplete: 'address-line1' } : name === 'reseller_city' ? { autoComplete: 'address-level2' } : name === 'reseller_region' ? { autoComplete: 'address-level1' } : name === 'reseller_postcode' ? { autoComplete: 'postal-code' } : name === 'reseller_country' ? { autoComplete: 'country-name' } : name === 'reseller_website' ? { type: 'url', autoComplete: 'url' } : {})} /></label>
          ))}
          <label>{labels.permitLabel ?? 'Resale permit (optional): one PDF, PNG or JPG file, up to 50 MB'}<input ref={artworkPick} name="artwork" type="file" accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg" aria-invalid={permitBad} aria-describedby="permit-hint" onChange={() => { if (permitBad) { setPermitBad(false); setError(''); } }} /></label>
          <p id="permit-hint" className="small form-note">{labels.permitHint ?? 'Without a resale permit, Fly Digital Print can still open your account, but it charges sales tax on your orders.'}</p>
        </fieldset>
      )}
      {checkOn && (
        <fieldset className="form-row" data-artwork-check="">
          <legend>{labels.checkLegend ?? 'Your order'}</legend>
          <label>{labels.checkOrder ?? 'Order number'}<input ref={orderPick} name="check_order" maxLength={40} required autoComplete="off" /></label>
          <label>{labels.checkWidth ?? 'Ordered width (in)'}<input name="check_width" inputMode="decimal" maxLength={9} required value={ordered.w} onChange={(e) => setOrdered({ ...ordered, w: e.target.value })} /></label>
          <label>{labels.checkHeight ?? 'Ordered height (in)'}<input name="check_height" inputMode="decimal" maxLength={9} required value={ordered.h} onChange={(e) => setOrdered({ ...ordered, h: e.target.value })} /></label>
        </fieldset>
      )}
      {topic ? (
        <label>{topic.topicLabel}<input name="message" maxLength={topic.topicMax} autoComplete="off" /></label>
      ) : (
        <label>{checkOn ? labels.checkNotes ?? 'Notes (optional)' : job ? labels.quoteNotes ?? labels.formMessage : ship ? labels.sampleNotes ?? labels.formMessage : signup ? labels.resellerNotesLabel ?? labels.formMessage : booking ? labels.bookingNote ?? labels.formMessage : rsvp ? labels.rsvpNote ?? labels.formMessage : labels.formMessage}<textarea name="message" rows={booking || rsvp ? 3 : 4} maxLength={signup ? RESELLER_NOTES_MAX : 5000} defaultValue={rsvp ? saved?.data?.message : undefined} /></label>
      )}
      {privateChoice && !booking && !rsvp && !quote && (
        <label className="form-private" style={{ display: 'flex', alignItems: 'flex-start', gap: '.6rem', fontWeight: 400 }}><input type="checkbox" name="_private" value="1" style={{ flex: 'none', width: '1.5rem', height: '1.5rem', minHeight: 0, margin: 0, padding: 0, accentColor: 'var(--primary)' }} />{privateChoice.label}</label>
      )}
      {quote?.artwork && (
        <>
          <label>{checkOn ? labels.checkFile ?? 'Your artwork file' : labels.artworkLabel ?? 'Artwork files (optional)'}<input ref={artworkPick} name="artwork" type="file" multiple={!checkOn} required={checkOn} accept={ARTWORK_ACCEPT} onChange={checkOn ? (e) => { void readFile(e.currentTarget.files?.[0]); } : undefined} /></label>
          <p className="small form-note">{checkOn ? labels.checkHint ?? 'One file, up to 50 MB: PDF, AI, PSD, EPS, TIFF, PNG or JPG. We read its size here in your browser; nothing is sent until you press Send.' : labels.artworkHint ?? 'Up to 3 files, 50 MB each: PDF, AI, PSD, EPS, TIFF, PNG or JPG. Larger files: please email them.'}</p>
        </>
      )}
      {checkOn && (
        <div role="status" aria-live="polite" className={`check-result check-${checkBusy ? 'busy' : verdict ?? 'wait'}`} data-check-result={verdict ?? ''}>
          {!checkBusy && !checkFile ? null : checkBusy ? <p>{labels.checkReading ?? 'Reading the file…'}</p> : checkFile?.kind === 'manual' ? (
            <p>{labels.checkManual ?? 'We cannot read this file type here. That is fine: our staff will check its size before printing.'}</p>
          ) : checkFile && verdict === 'match' ? (
            <p><strong>{labels.checkMatch ?? 'The size matches your order.'}</strong> {`${inches(checkFile.widthIn)} × ${inches(checkFile.heightIn)} in`}</p>
          ) : checkFile && verdict === 'mismatch' ? (
            <>
              <p><strong>{labels.checkMismatch ?? 'This file is not the size you ordered.'}</strong> {`${labels.checkFileIs ?? 'File'}: ${inches(checkFile.widthIn)} × ${inches(checkFile.heightIn)} in. ${labels.checkOrderedIs ?? 'Ordered'}: ${inches(orderedNums.w)} × ${inches(orderedNums.h)} in.`}</p>
              {!anyway ? (
                <p className="check-actions"><button type="button" className="btn btn-primary" onClick={differentFile}>{labels.checkDifferent ?? 'Upload a different file'}</button> <button type="button" className="btn" onClick={() => setAnyway(true)}>{labels.checkAnyway ?? 'Use this file anyway'}</button></p>
              ) : (
                <label className="form-private" style={{ display: 'flex', alignItems: 'flex-start', gap: '.6rem', fontWeight: 400 }}><input ref={ackBox} type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} style={{ flex: 'none', width: '1.5rem', height: '1.5rem', minHeight: 0, margin: 0 }} />{labels.checkAckWording ?? 'The size of this file does not match my order. I accept responsibility for the printed result.'}</label>
              )}
            </>
          ) : <p>{labels.checkNeedSize ?? 'Enter the ordered width and height to compare.'}</p>}
          {checkFile?.kind === 'size' && checkFile.assumedDpi && <p className="small">{labels.checkAssumed ?? 'This file does not say its resolution, so 72 dpi is assumed. If the size looks wrong, your file may still be fine: choose Use this file anyway, or send a different file.'}</p>}
        </div>
      )}
      {collection && !(mailTo && startedAt > 0 && !settings) && (
        <div className="small form-note" data-collection="">
          <strong>{collection.heading}</strong>
          <ul style={{ margin: '.35rem 0 0', paddingLeft: '1.1rem' }}>{collection.lines.map((line) => <li key={line}>{line}</li>)}</ul>
        </div>
      )}
      {/* Spam trap: hidden from people and screen readers. Bots that fill every field are dropped quietly. */}
      <div className="hp" aria-hidden="true"><label>Fax<input name="fax_number" tabIndex={-1} autoComplete="off" /></label></div>
      {settings?.turnstile && <div ref={box} className="form-check" />}
      {settings && inbox?.turnstile && <div ref={inboxBox} />}
      {error && <p role="alert" className="form-error">{error}</p>}
      {mailTo && startedAt > 0 && !settings && !mail && labels.formEmailNote && <p className="small form-note" data-email-note="">{labels.formEmailNote}</p>}
      {mail && (
        <div role="status" className="notice" data-email-fallback="">
          <p style={{ marginTop: 0 }}><strong>{settings ? labels.formEmailAfterFail ?? 'Your request was not sent online. You can send it by email instead.' : labels.formEmailReady ?? 'Nothing has been sent yet. Open your email to send it.'}</strong></p>
          {mail.files && <p>{(signup ? labels.permitEmailFiles : undefined) ?? labels.formEmailFiles ?? 'Please attach your files to the email before you send it.'}</p>}
          <p><a className="btn btn-primary" href={mail.href}>{labels.formEmailOpen ?? 'Open my email'}</a></p>
          <label className="small">{labels.formEmailCopy ?? `No email app? Copy this into an email to ${mailTo}.`}<textarea readOnly rows={6} value={mail.text} onFocus={(e) => e.currentTarget.select()} /></label>
        </div>
      )}
      <button className="btn btn-primary" disabled={state === 'sending'}>{state === 'sending' ? labels.formSending ?? labels.formSend : checkOn ? labels.checkSend ?? 'Send my artwork' : booking ? labels.bookingSend ?? labels.formSend : quote ? labels.quoteSend ?? labels.formSend : rsvp ? (saved?.data ? labels.rsvpUpdate : undefined) ?? labels.rsvpSend ?? labels.formSend : labels.formSend}</button>
      {booking && <p className="small form-note">{labels.bookingNoteConfirm}</p>}
    </form>
  );
};

const band = (section: Section) => `band tone-${section.tone ?? 'plain'}`;

const Hero = ({ section, ctx }: { section: Section; ctx: Ctx }) => {
  const { href, labels } = ctx;
  const variant = section.variant ?? 'overlap';
  const photo = section.photo ?? section.heading;
  const copy = (invert = false) => (
    <div className="hero-copy rise">
      {section.eyebrow && <p className="eyebrow">{section.eyebrow}</p>}
      <h1 style={keep}>{words(section.heading)}</h1>
      {section.body && <p className="lead">{section.body}</p>}
      <Actions section={section} href={href} invert={invert} />
      <Facts section={section} />
    </div>
  );
  const common = { label: labels.photo, priority: true };
  switch (variant) {
    case 'full-bleed':
      return (
        <section id={section.id} className="hero hero-bleed">
          <Photo photo={photo} n={0} className="hero-bleed-photo" {...common} pill="end" />
          <div className="hero-scrim" aria-hidden="true" />
          <div className="wrap">{copy(true)}</div>
        </section>
      );
    case 'split':
      return (
        <section id={section.id} className="hero hero-edge">
          <div className="hero-edge-copy">{copy()}</div>
          <Photo photo={photo} n={0} className="hero-edge-photo rise rise-2" {...common} />
        </section>
      );
    case 'collage':
      return (
        <section id={section.id} className="hero wrap hero-pair">
          {copy()}
          <div className="hero-collage rise rise-2">
            <Photo photo={photo} n={0} className="c-a" {...common} />
            <Photo photo={section.photo2 ?? photo} n={1} className="c-b" label={labels.photo} small />
            <Photo photo={section.photo3 ?? photo} n={2} className="c-c" label={labels.photo} small />
          </div>
        </section>
      );
    case 'centered':
      return (
        <section id={section.id} className={`hero wrap hero-center${centredFirst(photo) ? ' hero-low' : ''}`}>
          {centredFirst(photo) && <style>{LOW_STRIP_CSS}</style>}
          {sideFocus(photo) && <style>{SIDE_FRAME_CSS}</style>}
          {copy()}
          <Photo photo={sideCrop(centredFirst(photo) ? topFocus(photo) : photo, photo)} n={0} className={`hero-wide${centredFirst(photo) ? ' hero-wide-low' : ''}${sideFocus(photo) ? ' hero-wide-side' : ''} rise rise-2`} {...common} />
        </section>
      );
    case 'editorial':
      return (
        <section id={section.id} className="hero wrap hero-editorial">
          <div className="hero-copy rise">
            {section.eyebrow && <p className="eyebrow">{section.eyebrow}</p>}
            <h1 style={keep}>{words(section.heading)}</h1>
            <div className="hero-editorial-row">
              {section.body && <p className="lead">{section.body}</p>}
              <div><Actions section={section} href={href} /><Facts section={section} /></div>
            </div>
          </div>
          {lowFocus(photo) && <style>{LOW_STRIP_CSS}</style>}
          {sideFocus(photo) && <style>{SIDE_FRAME_CSS}</style>}
          <Photo photo={sideCrop(lowFocus(photo) ? topFocus(photo) : photo, photo)} n={0} className={`hero-wide${lowFocus(photo) ? ' hero-wide-low' : ''}${sideFocus(photo) ? ' hero-wide-side' : ''} rise rise-2`} {...common} />
        </section>
      );
    // No photo at all: a type-led hero, used when no on-brief photo could be found (never a pattern in the hero).
    case 'type':
      return (
        <section id={section.id} className="hero hero-type">
          <div className="wrap hero-type-row">
            {copy()}
            {section.mark && <p className="hero-mark rise rise-2" aria-hidden="true" style={{ '--mark-em': markEm(section.mark) } as CSSProperties}>{section.mark}</p>}
          </div>
        </section>
      );
    case 'card':
      return (
        <section id={section.id} className="hero wrap hero-card">
          <Photo photo={photo} n={0} className="hero-card-photo" {...common} />
          <div className="hero-card-panel">{copy()}</div>
        </section>
      );
    default:
      return (
        <section id={section.id} className="hero wrap hero-pair">
          {copy()}
          <div className="hero-overlap rise rise-2">
            <Photo photo={photo} n={0} className="o-a" {...common} pill="end" />
            <Photo photo={section.photo2 ?? photo} n={1} className="o-b" label={labels.photo} small />
          </div>
        </section>
      );
  }
};

const Highlights = ({ section, ctx }: { section: Section; ctx: Ctx }) => {
  const variant = section.variant ?? 'strip';
  const inner = (
    <ul className={`hl hl-${variant}`}>
      {section.items?.map((item) => (
        <li key={item.title} className="reveal">
          <span className="hl-icon"><Icon name={item.icon ?? 'spark'} /></span>
          <div>
            <Ex item={item} ctx={ctx} />
            <Sub className="hl-title">{item.title}</Sub>
            {item.text && <p>{item.text}</p>}
            {/* An item's own link (#1892): items with no cta render exactly as before. */}
            <TextLink cta={item.cta} href={ctx.href} />
          </div>
        </li>
      ))}
    </ul>
  );
  if (variant === 'strip') {
    return (
      <section id={section.id} aria-label={section.heading ?? section.eyebrow ?? section.items?.[0]?.title} className={`strip tone-${section.tone ?? 'tint'}`}>
        <div className="wrap">{inner}</div>
      </section>
    );
  }
  return (
    <section id={section.id} className={band(section)}>
      <div className="wrap">
        <Heading section={section} level={ctx.level} center={variant === 'grid'} />
        {inner}
        {/* Product cards turned into the ruled list keep their examples caption (flag quiet_example_label, #810). */}
        {section.examplesNote && <p className="examples-note" style={{ marginTop: '1rem', fontSize: '.8125rem', color: 'var(--muted)' }}>{section.examplesNote}</p>}
      </div>
    </section>
  );
};

/**
 * "Photo by <photographer> on <provider>", linked and always visible, as Unsplash and Pexels ask (#84). The wording
 * is a site label with {photographer} and {provider}, so Chinese pages credit in Chinese.
 */
const PhotoCredits = ({ site, labels }: { site: Site; labels: Record<string, string> }) => {
  if (!site.photoCredits?.length) return null;
  const pattern = labels.photoCredit ?? 'Photo by {photographer} on {provider}';
  return (
    <p className="footer-credits">
      {site.photoCredits.map((c, i) => (
        <span key={`${c.photographer}-${i}`}>
          {i > 0 && ' · '}
          {pattern.split(/(\{photographer\}|\{provider\})/).map((part, j) =>
            part === '{photographer}' ? (c.photographerUrl ? <a key={j} href={c.photographerUrl}>{c.photographer}</a> : c.photographer)
            : part === '{provider}' ? (c.providerUrl ? <a key={j} href={c.providerUrl}>{c.provider}</a> : c.provider)
            : part,
          )}
        </span>
      ))}
    </p>
  );
};

/** Spec 22.12: an example the owner did not give is always labelled, and publishing waits until it is replaced. */
const Ex = ({ item, ctx }: { item: Item; ctx: Ctx }) => {
  if (!item.example) return null;
  const full = ctx.labels.example ?? 'Example, replace with yours';
  // Flag quiet_example_label (#810): a short muted marker, the full label read out and on hover.
  // Styled inline, so pages without the flag render byte for byte as before (their CSS is unchanged).
  if (item.exampleQuiet) return <span className="tag-example-quiet" data-example="" title={full} style={{ display: 'block', marginBottom: '.35rem', fontSize: '.6875rem', letterSpacing: '.04em', textTransform: 'uppercase', color: 'var(--muted)' }}><span aria-hidden="true">{item.exampleQuiet}</span><span className="sr-only">{full}</span></span>;
  // When the whole list is examples, one note above it says so; each item's label is still read out (#113).
  return <span className={item.exampleNoted ? 'sr-only' : 'tag tag-example'} data-example="">{full}</span>;
};

const Products = ({ section, ctx }: { section: Section; ctx: Ctx }) => {
  const variant = section.variant ?? 'tall';
  return (
    <section id={section.id} className={band(section)}>
      <div className="wrap">
        <Heading section={section} level={ctx.level}><TextLink cta={section.link} href={ctx.href} /></Heading>
        <div className={`products products-${variant}`}>
          {section.items?.map((item, i) => (
            <article key={item.title} className="product reveal">
              {/* Flag guest_card_no_photo (#3389): no photo shows the card's title, so a tinted panel with its icon keeps the
                  list even. Styled inline, so pages without the flag render byte for byte as before. */}
              {(() => {
                const photo = item.noPhoto
                  ? <div className="product-photo product-no-photo" aria-hidden="true" style={{ display: 'grid', placeItems: 'center', background: 'var(--tint)', color: 'var(--primary)', fontSize: '2.5rem' }}><Icon name={item.icon ?? 'spark'} /></div>
                  : <Photo photo={item.photo ?? item.title} n={i} className="product-photo" label={ctx.labels.photo} small />;
                // The picture opens the same page as the card's own link. It is a second way in for a mouse or a tap only,
                // so it stays out of the tab order and screen readers, which already have the card's text link.
                return item.cta ? <a href={ownHref(item.cta, ctx.href)} className="product-photo-link" tabIndex={-1} aria-hidden="true">{photo}</a> : photo;
              })()}
              <div className="product-text">
                <Ex item={item} ctx={ctx} />
                <div className="product-line">
                  <Sub>{item.cta ? <a href={ownHref(item.cta, ctx.href)} className="product-title-link">{item.title}</a> : item.title}</Sub>
                  {item.price && <span className="price">{item.price}</span>}
                </div>
                {item.text && <p>{item.text}</p>}
                <TextLink cta={item.cta} href={ctx.href} />
              </div>
            </article>
          ))}
        </div>
        {section.examplesNote && <p className="examples-note" style={{ marginTop: '1rem', fontSize: '.8125rem', color: 'var(--muted)' }}>{section.examplesNote}</p>}
      </div>
    </section>
  );
};

const Story = ({ section, ctx }: { section: Section; ctx: Ctx }) => {
  const variant = section.variant ?? (section.reverse ? 'photo-right' : 'photo-left');
  const Title = ctx.level === 1 ? 'h1' : 'h2';
  const text = (
    <div className="story-text reveal">
      {section.eyebrow && <p className="eyebrow">{section.eyebrow}</p>}
      {section.heading && <Title style={keep}>{words(section.heading)}</Title>}
      {section.body && <p className="lead">{section.body}</p>}
      <Copy section={section} />
      {section.cta && <Actions section={{ ...section, secondaryCta: undefined }} href={ctx.href} />}
      <TextLink cta={section.link} href={ctx.href} />
    </div>
  );
  const photo = section.photo ?? section.heading;
  if (variant === 'overlay') {
    return (
      <section id={section.id} className="story-overlay">
        <Photo photo={photo} n={3} className="story-overlay-photo" label={ctx.labels.photo} pill="end" />
        <div className="wrap"><div className="story-overlay-card">{text}</div></div>
      </section>
    );
  }
  if (variant === 'quote') {
    return (
      <section id={section.id} className={band(section)}>
        <div className="wrap story-quote">{text}</div>
      </section>
    );
  }
  return (
    <section id={section.id} className={band(section)}>
      <div className={`wrap story ${variant === 'photo-right' ? 'story-reverse' : ''}`}>
        <Photo photo={photo} n={3} className="story-photo reveal" label={ctx.labels.photo} />
        {text}
      </div>
    </section>
  );
};

/** A price still to add: a quiet dash in the price column (the section's note says so once, above the list). */
const PricePending = () => <span className="price price-pending" aria-hidden="true">–</span>;

const NO_ALTS: Record<string, string> = {};

/**
 * How wide a type-led hero's mark is, in em, at its longest line: Chinese characters are one em, capitals and digits
 * wider than lower case. The stylesheet sizes the mark so that line fits its column instead of breaking mid-word (#504).
 */
const markEm = (mark: string) =>
  Math.max(1, ...mark.split('\n').map((line) => [...line].reduce((w, c) => w + (/[\u3400-\u9fff\uff00-\uffef]/.test(c) ? 1 : /[A-Z0-9]/.test(c) ? 0.72 : c === ' ' ? 0.3 : 0.58), 0)));

// A dotted leader only runs to something: a price or the price-to-add dash. A plain list of names (no price,
// not a placeholder) gets none, so it never reads like a price list with the prices taken out.
/** A product's name in the online store (its "handle"): the item's own `handle` if it has one, else its name in lower case
 *  with dashes. The same product under several categories shares one handle; a different product with the same name takes its item number, then a count. The list of every handle is printed by
 *  the build, so the store loader makes products with exactly these. */
const slug = (t: string) => t.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80).replace(/-+$/, '');
export const shopHandles = (): Map<Item, string> => {
  const out = new Map<Item, string>();
  const taken = new Set<string>();
  const byProduct = new Map<string, string>();
  const items = site.pages.filter((p) => p.role === 'detail').flatMap((p) =>
    p.sections.filter((sec) => sec.kind === 'menu').flatMap((sec) => (sec.groups ?? []).flatMap((g) => g.items)));
  // The same product listed under several categories (same name and item number) is one product in the store, so its items share one handle.
  const productKey = (item: Item) => `${item.title}|${item.text ?? ''}`;
  for (const item of items) if (item.handle) { out.set(item, item.handle); taken.add(item.handle); byProduct.set(productKey(item), item.handle); }
  for (const item of items) {
    if (out.has(item)) continue;
    const key = productKey(item);
    const known = byProduct.get(key);
    if (known) { out.set(item, known); continue; }
    const number = slug((item.text ?? '').replace(/^Item\s*/i, ''));
    let h = slug(item.title) || 'item';
    if (taken.has(h) && number) h = slug(`${item.title} ${number}`);
    for (let n = 2; taken.has(h); n++) h = `${slug(item.title)}-${n}`;
    taken.add(h);
    byProduct.set(key, h);
    out.set(item, h);
  }
  return out;
};
const handleOf = shopHandles();
const shopBase = site.shop && /^https:\/\/[a-z0-9.-]+\/?$/i.test(site.shop.url) ? site.shop.url.replace(/\/$/, '') : '';
const liveHandles = new Set(site.shop?.live ?? []);
/** "Order online" on an item, only once its handle is in `shop.live`: the loader's Active handles, plus the size-priced ones added by hand. */
const OrderOnline = ({ item }: { item: Item }) => {
  const h = handleOf.get(item);
  return shopBase && h && liveHandles.has(h) ? (
    <a className="order-online" href={`${shopBase}/products/${h}`}>{site.shop?.orderOnline ?? 'Order online'}</a>
  ) : null;
};

/** Every named item on the category pages, for the Products search. */
const searchIndex = () =>
  site.pages.filter((p) => p.role === 'detail').flatMap((p) =>
    p.sections.filter((sec) => sec.kind === 'menu').flatMap((sec) =>
      (sec.groups ?? []).flatMap((g) => g.items.map((item) => ({ page: p, group: g.title, item }))),
    ),
  );

const ProductSearch = ({ ctx }: { ctx: Ctx }) => {
  const [query, setQuery] = useState('');
  const [index] = useState(searchIndex);
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  // An item matches when every typed word is in its name, its item number, its group or its category.
  const found = words.length === 0 ? [] : index.filter(({ page, group, item }) => {
    const text = `${page.title} ${group} ${item.title} ${item.text ?? ''}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
  const shown = found.slice(0, 40);
  const L = ctx.labels;
  return (
    <div className="menu-search">
      <label htmlFor="menu-search-box">{L.searchLabel ?? 'Search every item'}</label>
      <input id="menu-search-box" type="search" value={query} placeholder={L.searchPlaceholder ?? 'Name or item number'} onChange={(e) => setQuery(e.target.value)} autoComplete="off" />
      <p className="menu-note" role="status" aria-live="polite">
        {words.length === 0 ? '' : found.length === 0 ? (L.searchNone ?? 'Nothing matches. Ask us and we will find it.') : `${found.length} ${found.length === 1 ? (L.searchOne ?? 'match') : (L.searchMany ?? 'matches')}${found.length > shown.length ? ` (${L.searchFirst ?? 'showing the first'} ${shown.length})` : ''}`}
      </p>
      {shown.length > 0 && (
        <ul className="search-results">
          {shown.map(({ page, group, item }) => (
            <li key={`${page.path}/${group}/${item.title}`} className="menu-item">
              {isItemNumber(item.text) && <p className="menu-number">{item.text}</p>}
              <span className="menu-name">{item.title}</span>
              {item.text && !isItemNumber(item.text) && <p>{item.text}</p>}
              <p className="menu-note"><a href={ctx.href(page.path)}>{page.title}</a> · {group}</p>
              <TextLink cta={itemCta(item)} href={ctx.href} />
              <OrderOnline item={item} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

/** A line's text that is only its item number ("Item 101-1001G") shows above the name, as Patrick lists them. */
const isItemNumber = (text?: string) => !!text && /^Item \S+$/.test(text.trim());

const MenuView = ({ section, ctx }: { section: Section; ctx: Ctx }) => {
  const groups = (
    <div className="menu">
      {section.groups?.map((group) => (
        <div key={group.title} className="menu-group reveal">
          <Sub>{group.title}</Sub>
          {group.note && <p className="menu-note">{group.note}</p>}
          {group.items.map((item) => (
            <div key={item.title} className="menu-item">
              <Ex item={item} ctx={ctx} />
              {isItemNumber(item.text) && <p className="menu-number">{item.text}</p>}
              <div className="menu-line"><span className="menu-name">{item.title}</span>{(item.price || section.placeholder) && <span className="menu-dots" aria-hidden="true" />}{item.price ? <span className="price">{item.price}</span> : section.placeholder && <PricePending />}</div>
              {item.text && !isItemNumber(item.text) && <p>{item.text}</p>}
              {section.itemLinks && <TextLink cta={itemCta(item)} href={ctx.href} />}
              {section.itemLinks && <OrderOnline item={item} />}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
  return (
    <section id={section.id} className={band(section)}>
      <div className="wrap">
        <Heading section={section} level={ctx.level}><TextLink cta={section.link} href={ctx.href} /></Heading>
        {section.search && <ProductSearch ctx={ctx} />}
        {section.variant === 'photo' ? (
          <div className="menu-photo">
            <Photo photo={section.photo ?? section.heading} n={2} className="story-photo reveal" label={ctx.labels.photo} />
            {groups}
          </div>
        ) : groups}
      </div>
    </section>
  );
};

const Pricing = ({ section, ctx }: { section: Section; ctx: Ctx }) => (
  <section id={section.id} className={band(section)}>
    <div className="wrap">
      <Heading section={section} level={ctx.level} center={section.variant !== 'rows'} />
      {section.variant === 'rows' && section.smallPrint && <p className="menu-note">{section.smallPrint}</p>}
      {section.variant === 'rows' ? (
        <div className="price-rows">
          {section.items?.map((item) => (
            <article key={item.title} className="price-row reveal">
              <div><Ex item={item} ctx={ctx} /><Sub>{item.title}</Sub>{item.text && <p>{item.text}</p>}</div>
              <div className="price-row-end">
                {item.price ? <span className="price">{item.price}</span> : section.placeholder && <PricePending />}
                <TextLink cta={item.cta} href={ctx.href} />
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="tiers">
          {section.items?.map((item) => (
            <article key={item.title} className={`tier reveal${item.featured ? ' tier-featured' : ''}`}>
              <Ex item={item} ctx={ctx} />
              <Sub>{item.title}</Sub>
              {item.price && <p className="tier-price">{item.price}</p>}
              {item.text && <p>{item.text}</p>}
              {item.bullets && <ul className="ticks">{item.bullets.map((b) => <li key={b}><Icon name="check" />{b}</li>)}</ul>}
              <Btn cta={item.cta} style={item.featured ? 'btn-primary' : 'btn-outline'} href={ctx.href} />
            </article>
          ))}
        </div>
      )}
    </div>
  </section>
);

const GalleryView = ({ section, ctx }: { section: Section; ctx: Ctx }) => (
  <section id={section.id} className={band(section)}>
    <div className="wrap">
      <Heading section={section} level={ctx.level} />
      <div className={`gallery gallery-${section.variant ?? 'grid'}`}>
        {section.items?.map((item, i) => (
          <figure key={item.title} className="reveal">
            <Photo photo={item.photo ?? item.title} n={i} className="gallery-photo" label={ctx.labels.photo} small />
            <figcaption><Ex item={item} ctx={ctx} />{item.title}</figcaption>
          </figure>
        ))}
      </div>
    </div>
  </section>
);

const Team = ({ section, ctx }: { section: Section; ctx: Ctx }) => {
  if (section.variant === 'grid') {
    return (
      <section id={section.id} className={band(section)}>
        <div className="wrap">
          <Heading section={section} level={ctx.level} />
          <div className="products products-compact">
            {section.items?.map((item, i) => (
              <article key={item.title} className="product reveal">
                <Photo photo={item.photo ?? item.title} n={i} className="product-photo" label={ctx.labels.photo} small />
                <div className="product-text"><Ex item={item} ctx={ctx} /><Sub>{item.title}</Sub>{item.meta && <p className="meta">{item.meta}</p>}{item.text && <p>{item.text}</p>}</div>
              </article>
            ))}
          </div>
        </div>
      </section>
    );
  }
  return <Story section={{ ...section, variant: 'photo-right' }} ctx={ctx} />;
};

const Faq = ({ section, ctx }: { section: Section; ctx: Ctx }) => {
  const list = (
    <div className="faq">
      {section.items?.map((item) => (
        <details key={item.title} className="reveal">
          <summary>{item.title}<Icon name="plus" /></summary>
          <p>{item.text}</p>
        </details>
      ))}
    </div>
  );
  if (section.variant === 'columns') {
    return (
      <section id={section.id} className={band(section)}>
        <div className="wrap faq-columns">
          <Heading section={section} level={ctx.level} />
          {list}
        </div>
      </section>
    );
  }
  return (
    <section id={section.id} className={band(section)}>
      <div className="wrap wrap-narrow">
        <Heading section={section} level={ctx.level} center />
        {list}
      </div>
    </section>
  );
};

const Steps = ({ section, ctx }: { section: Section; ctx: Ctx }) => (
  <section id={section.id} className={band(section)}>
    <div className="wrap">
      <Heading section={section} level={ctx.level} />
      <ol className={`steps steps-${section.variant ?? 'cards'}`}>
        {section.items?.map((item, i) => (
          <li key={item.title} className="step reveal">
            <span className="step-num" aria-hidden="true">{i + 1}</span>
            <div><Ex item={item} ctx={ctx} /><Sub>{item.title}</Sub>{item.text && <p>{item.text}</p>}</div>
          </li>
        ))}
      </ol>
    </div>
  </section>
);

const CallToAction = ({ section, ctx }: { section: Section; ctx: Ctx }) => {
  const Title = ctx.level === 1 ? 'h1' : 'h2';
  const variant = section.variant ?? 'closing';
  if (variant === 'band') {
    return (
      <section id={section.id} className="band tone-plain">
        <div className="wrap">
          <div className="cta-band">
            <div className="cta-band-text reveal">
              {section.eyebrow && <p className="eyebrow">{section.eyebrow}</p>}
              {section.heading && <Title style={keep}>{words(section.heading)}</Title>}
              {section.body && <p className="lead">{section.body}</p>}
              <Actions section={section} href={ctx.href} invert />
              {section.smallPrint && <p className="small">{section.smallPrint}</p>}
            </div>
            <Photo photo={section.photo ?? section.heading} n={2} className="cta-band-photo" label={ctx.labels.photo} />
          </div>
        </div>
      </section>
    );
  }
  if (variant === 'banner') {
    return (
      <section id={section.id} className="wrap banner-wrap">
        <div className="banner reveal">
          {section.eyebrow && <p className="eyebrow">{section.eyebrow}</p>}
          {section.heading && <Title style={keep}>{words(section.heading)}</Title>}
          {section.body && <p>{section.body}</p>}
          <Actions section={section} href={ctx.href} invert />
        </div>
      </section>
    );
  }
  return (
    <section id={section.id} className={band(section)}>
      <div className="wrap closing reveal">
        {section.eyebrow && <p className="eyebrow">{section.eyebrow}</p>}
        {section.heading && <Title style={keep}>{words(section.heading)}</Title>}
        {section.body && <p className="lead">{section.body}</p>}
        <Actions section={section} href={ctx.href} />
      </div>
    </section>
  );
};

/** Today's ISO weekday (1 Monday … 7 Sunday), read after hydration so the prerendered page never depends on it. */
const useToday = () => {
  const [today, setToday] = useState(0);
  useEffect(() => setToday(((new Date().getDay() + 6) % 7) + 1), []);
  return today;
};

const Blocks = ({ section, labels }: { section: Section; labels?: Record<string, string> }) => {
  const today = useToday();
  return (
    <div className="blocks">
      {section.blocks?.map((block) => (
        <div key={block.title} className={`block${block.kind === 'hours' ? ' block-hours' : ''}`}>
          <Sub className="block-title">{block.title}</Sub>
          {block.lines?.map((line) => <p key={line}>{line}</p>)}
          <FactLink cta={block.cta} block />
          {block.rows && (
            <dl className="rows">
              {block.rows.map((row) => {
                // An opening-hours table marks today, so a visitor sees at a glance whether it is open.
                const isToday = block.kind === 'hours' && row.day === today;
                return (
                  <div key={row.label} className={isToday ? 'row-today' : undefined} aria-current={isToday ? 'date' : undefined}>
                    <dt>{row.label}{isToday && labels?.today ? <span className="today-tag"> · {labels.today}</span> : null}</dt>
                    <dd>{row.value}</dd>
                  </div>
                );
              })}
            </dl>
          )}
        </div>
      ))}
    </div>
  );
};

/** A drawn, clearly illustrative map in the site's own colours: streets and one pin, so the slot looks finished. */
const MapArt = () => (
  <svg className="map-art" viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <g className="streets">
      <path d="M-10 80 C 90 70 160 110 250 95 S 380 60 420 70" strokeWidth="14" />
      <path d="M-10 210 C 80 220 170 190 260 205 S 360 240 420 230" strokeWidth="10" />
      <path d="M120 -10 C 115 80 140 170 125 310" strokeWidth="12" />
      <path d="M290 -10 C 300 90 280 200 300 310" strokeWidth="8" />
      <path d="M-10 150 L 420 145" strokeWidth="5" />
      <path d="M200 -10 L 210 310" strokeWidth="4" />
    </g>
    <path className="pin" d="M205 128c-13 0-23 10-23 23 0 17 23 39 23 39s23-22 23-39c0-13-10-23-23-23zm0 31a8 8 0 110-16 8 8 0 010 16z" />
  </svg>
);

const Visit = ({ section, ctx }: { section: Section; ctx: Ctx }) => (
  <section id={section.id} className={band({ ...section, tone: section.tone ?? 'tint' })}>
    <div className="wrap visit">
      <div className="visit-text">
        <Heading section={section} level={ctx.level} />
        <Blocks section={section} labels={ctx.labels} />
        <Actions section={section} href={ctx.href} />
      </div>
      {section.variant === 'photo' ? (
        <Photo photo={section.photo ?? section.heading} n={1} className="visit-map" label={ctx.labels.photo} />
      ) : (
        <div role="img" aria-label={section.map ?? ctx.labels.map} className="visit-map map-slot">
          <MapArt />
          <span className="ph-pill"><Icon name="map" />{section.map ?? ctx.labels.map}</span>
        </div>
      )}
    </div>
  </section>
);

/** Days to go to a date (YYYY-MM-DD), worked out once when the page loads: no timer. Negative after the day. */
const daysTo = (date: string) => {
  const [y, m, d] = date.split('-').map(Number);
  const now = new Date();
  return Math.round((Date.UTC(y!, m! - 1, d!) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
};

const Countdown = ({ section, ctx }: { section: Section; ctx: Ctx }) => {
  const [days] = useState(() => (section.date ? daysTo(section.date) : -1));
  // After the day the section shows nothing.
  if (!section.date || days < 0) return null;
  return (
    <section id={section.id} className={band(section)}>
      <div className="wrap wrap-narrow reveal" style={{ textAlign: 'center' }}>
        {section.eyebrow && <p className="eyebrow">{section.eyebrow}</p>}
        {days === 0
          ? <p role="status" style={{ fontFamily: 'var(--font-display)', fontSize: 'clamp(1.5rem, 4vw, 2.25rem)', margin: 0 }}>{ctx.labels.countdownToday}</p>
          : <p role="status" style={{ fontFamily: 'var(--font-display)', fontSize: 'clamp(1.5rem, 4vw, 2.25rem)', margin: 0 }}><strong style={{ display: 'block', fontSize: 'clamp(3rem, 12vw, 5.5rem)', lineHeight: 1, color: 'var(--primary)' }}>{days}</strong>{section.heading}</p>}
      </div>
    </section>
  );
};

/** Site data (flag site_data) adds its address to each published page. Without it (preview, export) check-in is a labelled demo. */
const siteDataSettings = () => {
  if (typeof document === 'undefined') return null;
  const endpoint = document.querySelector<HTMLMetaElement>('meta[name="midas-site-data"]')?.content;
  if (!endpoint || !/^https?:\/\//.test(endpoint)) return null;
  return { endpoint, turnstile: document.querySelector<HTMLMetaElement>('meta[name="midas-site-data-turnstile"]')?.content ?? '' };
};

/** A guest's own RSVP on site data: its id and edit token, kept in this browser per site address so the guest can change it. */
type SavedReply = { id: string; editToken: string; data?: Record<string, string> };
const replyKey = (endpoint: string) => `midas-rsvp:${endpoint}`;
const readReply = (endpoint: string): SavedReply | null => {
  try {
    const kept = JSON.parse(localStorage.getItem(replyKey(endpoint)) ?? 'null') as Partial<SavedReply> | null;
    return typeof kept?.id === 'string' && typeof kept.editToken === 'string' ? { id: kept.id, editToken: kept.editToken } : null;
  } catch {
    return null;
  }
};
const writeReply = (endpoint: string, reply: SavedReply | null) => {
  try {
    // Only the id and the token: the reply itself is read back from Midas, so it never sits in the browser.
    if (reply) localStorage.setItem(replyKey(endpoint), JSON.stringify({ id: reply.id, editToken: reply.editToken }));
    else localStorage.removeItem(replyKey(endpoint));
  } catch {
    // Private windows may refuse storage: the guest can still reply, just not change it later from this device.
  }
};

type Arrival = { id: string; name: string; at: string };
const sessionKey = (endpoint: string) => `midas-checkin:${endpoint}`;
const readSession = (endpoint: string) => {
  try {
    return sessionStorage.getItem(sessionKey(endpoint)) ?? '';
  } catch {
    return '';
  }
};
const writeSession = (endpoint: string, token: string) => {
  try {
    if (token) sessionStorage.setItem(sessionKey(endpoint), token);
    else sessionStorage.removeItem(sessionKey(endpoint));
  } catch {
    // Private windows may refuse storage: the usher signs in again after a reload.
  }
};
const recordId = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`);

/**
 * A guest app's Check-in page on site data (flag guest_checkin, proposal P8 S3): an usher signs in with the code the hosts
 * set in Midas, then checks each guest in by name and sees who has arrived. Guest names are shown as text, never as HTML.
 */
const CheckIn = ({ section, ctx }: { section: Section; ctx: Ctx }) => {
  const { labels, locale } = ctx;
  const [settings, setSettings] = useState<ReturnType<typeof siteDataSettings>>(null);
  const [bearer, setBearer] = useState('');
  const [arrivals, setArrivals] = useState<Arrival[]>([]);
  const [state, setState] = useState<'idle' | 'sending' | 'demo'>('idle');
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [needCheck, setNeedCheck] = useState(false);
  const [token, setToken] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const widget = useRef<string | undefined>(undefined);
  useEffect(() => {
    const found = siteDataSettings();
    setSettings(found);
    if (found) setBearer(readSession(found.endpoint));
  }, []);
  useEffect(() => {
    if (!needCheck || !settings?.turnstile || !box.current) return;
    let active = true;
    loadTurnstile().then(
      (ts) => {
        if (active && box.current) widget.current = ts.render(box.current, { sitekey: settings.turnstile, language: locale, callback: setToken, 'expired-callback': () => setToken('') });
      },
      () => active && setError(labels.checkinFailed ?? ''),
    );
    return () => {
      active = false;
    };
  }, [needCheck, settings, locale, labels.checkinFailed]);
  const call = async (method: string, path: string, body?: unknown, auth = bearer) => {
    const res = await fetch(`${settings!.endpoint}${path}`, {
      method,
      headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(auth ? { authorization: `Bearer ${auth}` } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { ok: res.ok, status: res.status, json };
  };
  const signOut = (message = '') => {
    if (settings) writeSession(settings.endpoint, '');
    setBearer('');
    setArrivals([]);
    setDone('');
    setError(message);
  };
  const failed = (status: number, code: unknown) => {
    if (code === 'wrongCode' || status === 401) return signOut(labels.checkinWrongCode ?? '');
    if (code === 'captchaFailed') {
      setNeedCheck(true);
      return setError(labels.checkinCaptcha ?? '');
    }
    if (code === 'signInClosedToday') return setError(labels.checkinClosedToday ?? labels.checkinRateLimited ?? '');
    setError(code === 'rateLimited' ? labels.checkinRateLimited ?? '' : labels.checkinFailed ?? '');
  };
  const load = async (auth: string) => {
    const out = await call('GET', '/checkin', undefined, auth);
    if (!out.ok) return failed(out.status, out.json.error);
    const records = Array.isArray(out.json.records) ? (out.json.records as { id?: unknown; data?: { name?: unknown; at?: unknown } }[]) : [];
    setArrivals(
      records
        .map((r) => ({ id: String(r.id ?? ''), name: String(r.data?.name ?? ''), at: String(r.data?.at ?? '') }))
        .filter((r) => r.name)
        .sort((a, b) => b.at.localeCompare(a.at)),
    );
  };
  useEffect(() => {
    if (settings && bearer) load(bearer).catch(() => setError(labels.checkinFailed ?? ''));
    // Only when a session starts or is restored after a reload.
  }, [settings, bearer]);
  const signIn = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const code = String(new FormData(event.currentTarget).get('usher_code') ?? '').trim();
    if (!code) return setError(labels.checkinWrongCode ?? '');
    setError('');
    if (!settings) return setState('demo');
    if (needCheck && settings.turnstile && !token) return setError(labels.checkinCaptcha ?? '');
    setState('sending');
    try {
      const out = await call('POST', '/session', { code, 'cf-turnstile-response': token }, '');
      if (out.ok && typeof out.json.token === 'string') {
        writeSession(settings.endpoint, out.json.token);
        setNeedCheck(false);
        setBearer(out.json.token);
      } else failed(out.status, out.json.error);
    } catch {
      setError(labels.checkinFailed ?? '');
    }
    setState('idle');
    if (token && widget.current) {
      setToken('');
      (window as unknown as { turnstile?: Turnstile }).turnstile?.reset(widget.current);
    }
  };
  const checkIn = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const name = String(new FormData(form).get('guest_name') ?? '').trim().slice(0, 200);
    if (!name) return setError(labels.checkinNameRequired ?? '');
    setError('');
    setState('sending');
    try {
      const arrival = { id: recordId(), name, at: new Date().toISOString() };
      const out = await call('PUT', `/checkin/${encodeURIComponent(arrival.id)}`, { data: { name, at: arrival.at } });
      if (out.ok) {
        setArrivals((list) => [arrival, ...list]);
        setDone((labels.checkinDone ?? '').replace('{name}', name));
        form.reset();
      } else failed(out.status, out.json.error);
    } catch {
      setError(labels.checkinFailed ?? '');
    }
    setState('idle');
  };
  const time = (at: string) => {
    const d = new Date(at);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  };
  return (
    <section id={section.id} className={band(section)}>
      <div className="wrap wrap-narrow reveal">
        {section.heading && <Heading section={section} level={ctx.level} />}
        <p className="para">{labels.checkinHelp}</p>
        {state === 'demo' ? (
          <p role="status" className="notice">{labels.checkinDemo}</p>
        ) : !bearer ? (
          <form onSubmit={signIn} noValidate className="form">
            <label>{labels.checkinCode}<input name="usher_code" type="password" autoComplete="off" maxLength={64} aria-invalid={Boolean(error)} /></label>
            {needCheck && settings?.turnstile && <div ref={box} className="form-check" />}
            {error && <p role="alert" className="form-error">{error}</p>}
            <button className="btn btn-primary" disabled={state === 'sending'}>{state === 'sending' ? labels.checkinSigningIn ?? labels.checkinSignIn : labels.checkinSignIn}</button>
          </form>
        ) : (
          <>
            <form onSubmit={checkIn} noValidate className="form">
              <label>{labels.checkinName}<input name="guest_name" autoComplete="off" maxLength={200} aria-invalid={Boolean(error)} /></label>
              {error && <p role="alert" className="form-error">{error}</p>}
              {done && !error && <p role="status" className="notice">{done}</p>}
              <button className="btn btn-primary" disabled={state === 'sending'}>{state === 'sending' ? labels.checkinSending ?? labels.checkinSend : labels.checkinSend}</button>
              <button type="button" className="btn btn-outline" onClick={() => signOut()}>{labels.checkinSignOut}</button>
            </form>
            <p className="small">{arrivals.length ? (labels.checkinArrived ?? '').replace('{count}', String(arrivals.length)) : labels.checkinNone}</p>
            {arrivals.length > 0 && (
              <ul className="ticks">{arrivals.map((a) => <li key={a.id}><Icon name="check" />{a.name}{time(a.at) && <span className="small"> · {time(a.at)}</span>}</li>)}</ul>
            )}
          </>
        )}
      </div>
    </section>
  );
};

/** The longest blessing the page sends (BLESSING_MAX in packages/ai/src/blessing.ts). */
const BLESSING_MAX = 1000;

/**
 * A guest app's Blessing page on site data (flag guest_blessing): a guest leaves their name and a few words, saved in the
 * site's guest data for the couple. Guests cannot read blessings back, so the page only thanks them. Same spam controls
 * as the contact form: a hidden field, the minimum fill time and Turnstile when the site has it.
 */
const Blessing = ({ section, ctx }: { section: Section; ctx: Ctx }) => {
  const { labels, locale, page } = ctx;
  const [settings, setSettings] = useState<ReturnType<typeof siteDataSettings>>(null);
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'demo'>('idle');
  const [error, setError] = useState('');
  const [startedAt, setStartedAt] = useState(0);
  const [token, setToken] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const widget = useRef<string | undefined>(undefined);
  // Read after hydration, so the prerendered HTML and the first client render match.
  useEffect(() => {
    setSettings(siteDataSettings());
    setStartedAt(Date.now());
  }, []);
  useEffect(() => {
    if (!settings?.turnstile || !box.current) return;
    let active = true;
    loadTurnstile().then(
      (ts) => {
        if (active && box.current) widget.current = ts.render(box.current, { sitekey: settings.turnstile, language: locale, callback: setToken, 'expired-callback': () => setToken('') });
      },
      () => active && setError(labels.blessingFailed ?? ''),
    );
    return () => {
      active = false;
    };
  }, [settings, locale, labels.blessingFailed]);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const name = String(data.get('name') ?? '').trim().slice(0, 200);
    const message = String(data.get('blessing') ?? '').trim().slice(0, BLESSING_MAX);
    if (!name || !message) return setError(labels.blessingRequired ?? '');
    setError('');
    if (!settings) return setState('demo');
    if (settings.turnstile && !token) return setError(labels.blessingCaptcha ?? '');
    setState('sending');
    try {
      // Stored as text and shown to the couple as text.
      const res = await fetch(`${settings.endpoint}/blessing`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ data: { name, message, _page: `/${page}`, _locale: locale }, fax_number: String(data.get('fax_number') ?? ''), _t: String(startedAt), 'cf-turnstile-response': token }),
      });
      if (res.ok) return setState('sent');
      const code = ((await res.json().catch(() => ({}))) as { error?: string }).error;
      setError(code === 'rateLimited' ? labels.blessingRateLimited ?? '' : code === 'captchaFailed' ? labels.blessingCaptcha ?? '' : code === 'collectionFull' ? labels.blessingClosed ?? '' : labels.blessingFailed ?? '');
    } catch {
      setError(labels.blessingFailed ?? '');
    }
    setState('idle');
    if (token && widget.current) {
      setToken('');
      (window as unknown as { turnstile?: Turnstile }).turnstile?.reset(widget.current);
    }
  };
  return (
    <section id={section.id} className={band(section)}>
      <div className="wrap wrap-narrow reveal">
        {section.heading && <Heading section={section} level={ctx.level} />}
        {state === 'sent' ? (
          <p role="status" className="notice">{labels.blessingSent}</p>
        ) : state === 'demo' ? (
          <p role="status" className="notice">{labels.blessingDemo}</p>
        ) : (
          <form onSubmit={submit} noValidate className="form">
            <label>{labels.blessingName}<input name="name" autoComplete="name" maxLength={200} aria-invalid={Boolean(error)} /></label>
            <label>{labels.blessingMessage}<textarea name="blessing" rows={4} maxLength={BLESSING_MAX} aria-invalid={Boolean(error)} /></label>
            <p className="small form-note">{labels.blessingHelp}{ctx.privacy && labels.formPrivacy && <> <a href={ctx.href(ctx.privacy)}>{labels.formPrivacy}</a></>}</p>
            {/* Spam trap: hidden from people and screen readers. Bots that fill every field are dropped quietly. */}
            <div className="hp" aria-hidden="true"><label>Fax<input name="fax_number" tabIndex={-1} autoComplete="off" /></label></div>
            {settings?.turnstile && <div ref={box} className="form-check" />}
            {error && <p role="alert" className="form-error">{error}</p>}
            <button className="btn btn-primary" disabled={state === 'sending'}>{state === 'sending' ? labels.blessingSending ?? labels.blessingSend : labels.blessingSend}</button>
          </form>
        )}
      </div>
    </section>
  );
};

// A contact line's Call or Open map link (flag shop_facts, ADR 0016): the builder sets it only from the owner's facts
// (`withFactButtons` in @midas/ai). Only a tel: number or an https map link is ever drawn; anything else draws nothing.
const FACT_LINK = /^(tel:\+?[1-9]\d{7,14}$|https:\/\/)/;
// A bare `mailto:` (a print shop's Email row, flag print_contact_email) means "this row's own address": it is drawn
// only when the row's text is a plain email address, so a placeholder such as "[Email address]" gets no link and a
// changed address never leaves a link to the old one.
const PLAIN_EMAIL = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;
const factHref = (cta: Cta | undefined, text: string | undefined): string | undefined => {
  if (cta?.href === 'mailto:') return text && PLAIN_EMAIL.test(text.trim()) ? `mailto:${text.trim()}` : undefined;
  return cta?.href && FACT_LINK.test(cta.href) ? cta.href : undefined;
};
// A Visit or contact block's own line (`block`) gets the same link in a paragraph of its own.
function FactLink({ cta, block, text }: { cta?: Cta; block?: boolean; text?: string }) {
  const href = factHref(cta, text);
  if (!cta || !href) return null;
  const link = <a href={href} className="text-link" {...(href.startsWith('https://') ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>{cta.label}<Icon name="arrow" /></a>;
  return block ? <p>{link}</p> : <><br />{link}</>;
}

const Contact = ({ section, ctx }: { section: Section; ctx: Ctx }) => (
  <section id={section.id} className={band(section)}>
    <div className="wrap contact">
      <div>
        {section.placeholder && <PlaceholderTag label={ctx.labels.placeholder} />}
        <Heading section={section} level={ctx.level} />
        <Blocks section={section} labels={ctx.labels} />
        {section.items && (
          <ul className="contact-list">
            {section.items.map((item) => (
              <li key={item.title}>
                <span className="hl-icon"><Icon name={item.icon ?? 'spark'} /></span>
                <span><strong>{item.title}</strong>{item.text && <><br />{item.text}</>}<FactLink cta={item.cta} text={item.text} /></span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="panel reveal">
        <ContactForm labels={ctx.labels} page={ctx.page} locale={ctx.locale} booking={section.booking} rsvp={section.rsvp} quote={section.quote} artworkCheck={section.artworkCheck} sample={section.sample} reseller={section.reseller} contact={section.contact} collection={section.collection} privateChoice={section.privateChoice} consultation={section.consultation} />
        {ctx.privacy && ctx.labels.formPrivacy && <p className="small form-note"><a href={ctx.href(ctx.privacy)}>{ctx.labels.formPrivacy}</a></p>}
      </div>
    </div>
    {section.variant === 'form-map' && (
      <div className="wrap contact-map">
        <div role="img" aria-label={section.map ?? ctx.labels.map} className="visit-map map-slot">
          <span className="ph-pill"><Icon name="map" />{section.map ?? ctx.labels.map}</span>
        </div>
      </div>
    )}
  </section>
);

/** WhatsApp click-to-chat, only for a real number in international form: a placeholder never becomes a dead link. */
const whatsappHref = (value: string, message?: string) => {
  const digits = value.replace(/[\s\-().]/g, '');
  if (!/^\+?[1-9]\d{7,14}$/.test(digits)) return null;
  return `https://wa.me/${digits.replace(/^\+/, '')}${message ? `?text=${encodeURIComponent(message)}` : ''}`;
};

/**
 * The WeChat card (A-S4): the owner's own QR code image, from the site's own images only (never a sample, never made
 * from the ID), and the ID with a copy button. Either can be missing. Styled inline, so pages without a QR render
 * byte for byte as before (their CSS is unchanged).
 */
const WeChatCard = ({ channel, labels }: { channel: Channel; labels: Record<string, string> }) => {
  const root = useContext(SiteRoot);
  const [copied, setCopied] = useState(false);
  const qr = typeof channel.qr === 'object' && channel.qr.src?.startsWith('/images/') ? channel.qr : null;
  const copy = () => {
    void navigator.clipboard?.writeText(channel.value).then(() => setCopied(true), () => undefined);
  };
  return (
    <article className="channel reveal">
      <span className="hl-icon"><Icon name="chat" /></span>
      <Sub>{labels.wechat ?? 'WeChat'}</Sub>
      {qr && <img className="channel-qr" src={resolveSrc(qr.src!, root)} alt={qr.alt ?? labels.wechatQr ?? 'WeChat QR code'} width={192} height={192} loading="lazy" decoding="async" style={{ height: 'auto', objectFit: 'contain' }} />}
      {channel.value && (
        <>
          <p className="channel-value">{labels.wechatId ?? 'WeChat ID'}: {channel.value}</p>
          <button type="button" className="btn btn-outline btn-small" onClick={copy} data-copy={channel.value}>{labels.wechatCopy ?? 'Copy WeChat ID'}</button>
          <span className="sr-only" role="status">{copied ? labels.wechatCopied ?? 'Copied' : ''}</span>
        </>
      )}
    </article>
  );
};

/** Spec 22.11: WhatsApp and WeChat, the way many Hong Kong and mainland customers prefer to get in touch. */
const Messaging = ({ section, ctx }: { section: Section; ctx: Ctx }) => (
  <section id={section.id} className={band(section)}>
    <div className="wrap">
      {section.placeholder && <PlaceholderTag label={ctx.labels.placeholder} />}
      <Heading section={section} level={ctx.level} />
      <div className="channels">
        {section.channels?.map((channel) => {
          if (channel.kind === 'whatsapp') {
            const link = whatsappHref(channel.value, channel.message);
            return (
              <article key="whatsapp" className="channel reveal">
                <span className="hl-icon"><Icon name="chat" /></span>
                <Sub>{ctx.labels.whatsapp ?? 'WhatsApp'}</Sub>
                {link ? (
                  <>
                    <p className="channel-value">{channel.value}</p>
                    <a className="btn btn-primary" href={link} target="_blank" rel="noopener noreferrer">{ctx.labels.whatsappCta ?? 'Chat on WhatsApp'}</a>
                  </>
                ) : <p className="channel-value">{channel.value}</p>}
              </article>
            );
          }
          return <WeChatCard key="wechat" channel={channel} labels={ctx.labels} />;
        })}
      </div>
    </div>
  </section>
);

/** The same rule as `fileHref` in @midas/generator-web-base: the site's own /files/ or an https link, else null. */
const fileHref = (href?: string): string | null => {
  const value = href?.trim();
  if (!value) return null;
  if (/^\/files\/[^\s?#\\]+$/.test(value)) return value.split('/').includes('..') || /%2e|%2f|%5c/i.test(value) ? null : value;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname.includes('.') && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
};

/** Where the backend keeps its admin sign-in in this tab: per site address, so another site's session is never sent. */
const backendKey = (endpoint: string) => `midas-backend:${endpoint}`;
const readBackendSession = (endpoint: string) => {
  try {
    return sessionStorage.getItem(backendKey(endpoint)) ?? '';
  } catch {
    return '';
  }
};
const writeBackendSession = (endpoint: string, token: string) => {
  try {
    if (token) sessionStorage.setItem(backendKey(endpoint), token);
    else sessionStorage.removeItem(backendKey(endpoint));
  } catch {
    // Private windows may refuse storage: the owner signs in again after a reload.
  }
};
/** The signed preview token of a page served under /v/<token>/ on the shared preview address (as midas-site-data.js sends it). */
const previewTokenOfPage = () => (typeof location === 'undefined' ? null : /^\/v\/([^/]+)\//.exec(location.pathname ?? ''))?.[1] || '';

/**
 * The unlisted Backend page behind a sign-in (#1852). The admin code is set in Midas (Guest data, Codes) and checked by
 * Midas, never by this page: a right code returns a signed session, which this tab keeps until Sign out or until it
 * ends. The list is drawn only once Midas has accepted the session; before that the page (and its prerendered HTML)
 * shows only the sign-in form. An usher code opens nothing here.
 */
const Backend = ({ section, ctx }: { section: Section; ctx: Ctx }) => {
  const { labels, locale } = ctx;
  const [settings, setSettings] = useState<ReturnType<typeof siteDataSettings>>(null);
  const [phase, setPhase] = useState<'out' | 'checking' | 'in' | 'notset'>('out');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  // A neutral line (signed out, sign-in ended), shown as a status, never as an error on the field.
  const [notice, setNotice] = useState('');
  // A kept session Midas could not confirm (busy, failing or offline): it can be checked again without the code.
  const [retry, setRetry] = useState(false);
  // False until hydrated: the prerendered form is disabled, so a submit before the script runs can't put the code in the URL.
  const [ready, setReady] = useState(false);
  const [needCheck, setNeedCheck] = useState(false);
  const [token, setToken] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const widget = useRef<string | undefined>(undefined);
  const codeInput = useRef<HTMLInputElement>(null);
  // Set when the page goes back to the form after a sign-out, an ended session or a refused check: the code field takes focus.
  const focusCode = useRef(false);
  // After a sign-in (not a restored session on load), the signed-in line takes focus so a screen reader hears the change.
  const signedLine = useRef<HTMLHeadingElement>(null);
  const justSignedIn = useRef(false);
  // The accepted session, so the page can sign out by itself when Midas's session ends (its signed `e`, in seconds).
  const live = useRef('');
  // For a session opened in this tab: its end by this computer's clock (expiresInSeconds), so a clock that runs fast or slow can't move it.
  const localEnds = useRef(0);
  const call = async (endpoint: string, method: string, path: string, body?: unknown, auth = '') => {
    const preview = previewTokenOfPage();
    const res = await fetch(`${endpoint}${path}`, {
      method,
      headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(auth ? { authorization: `Bearer ${auth}` } : {}), ...(preview ? { 'x-midas-preview': preview } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { ok: res.ok, status: res.status, json };
  };
  const signOut = (message = '') => {
    live.current = '';
    localEnds.current = 0;
    const endpoint = siteDataSettings()?.endpoint;
    if (endpoint) writeBackendSession(endpoint, '');
    focusCode.current = true;
    setPhase('out');
    setError('');
    setNotice(message);
  };
  // Midas answers an admin-only read only for a live admin session: a session opened with an older code, an usher's or
  // an ended one is refused, and the page goes back to the sign-in form.
  const confirm = async (endpoint: string, auth: string) => {
    setRetry(false);
    setPhase('checking');
    try {
      const out = await call(endpoint, 'GET', '/seating', undefined, auth);
      if (out.ok && out.json.role === 'admin') {
        live.current = auth;
        return setPhase('in');
      }
      justSignedIn.current = false;
      // Only a refused session is forgotten; a busy or failing Midas keeps it, so a retry needs no new code.
      if (out.status === 401 || out.status === 403) writeBackendSession(endpoint, '');
      focusCode.current = true;
      setPhase('out');
      if (out.status === 401) {
        setError('');
        setNotice(labels.backendEnded ?? '');
      } else {
        setRetry(out.status !== 403);
        setError(out.status === 403 ? labels.backendNotAdmin ?? '' : out.status === 429 ? labels.backendRateLimited ?? '' : labels.backendFailed ?? '');
      }
    } catch {
      // Offline or Midas unreachable: the session is kept, so Try again needs no new sign-in.
      justSignedIn.current = false;
      focusCode.current = true;
      setRetry(true);
      setPhase('out');
      setError(labels.backendFailed ?? '');
    }
  };
  useEffect(() => {
    setReady(true);
    const found = siteDataSettings();
    setSettings(found);
    if (!found) return setPhase('notset');
    const kept = readBackendSession(found.endpoint);
    if (kept) confirm(found.endpoint, kept);
    // Once, after hydration, so the prerendered HTML and the first client render match.
  }, []);
  useEffect(() => {
    if (phase !== 'in') return;
    let ends = localEnds.current;
    if (!ends) {
      try {
        ends = Number((JSON.parse(atob(live.current.split('.')[0]!.replace(/-/g, '+').replace(/_/g, '/'))) as { e?: unknown }).e) * 1000;
      } catch {
        return;
      }
    }
    if (!Number.isFinite(ends) || ends <= 0) return;
    // A timer can't wait past about 24.8 days; a session lasts hours, so the cap only guards a bad value.
    const timer = setTimeout(() => signOut(labels.backendEnded ?? ''), Math.min(Math.max(ends - Date.now(), 0), 2_000_000_000));
    // A sleeping computer may not count its sleep on the timer: the end is checked again whenever the tab comes back.
    const back = () => {
      if (document.visibilityState === 'visible' && Date.now() >= ends) signOut(labels.backendEnded ?? '');
    };
    document.addEventListener('visibilitychange', back);
    window.addEventListener('focus', back);
    window.addEventListener('pageshow', back);
    // A computer that wakes with this tab already in front sends neither event: a coarse check covers it.
    const every = setInterval(back, 30_000);
    return () => {
      clearTimeout(timer);
      clearInterval(every);
      document.removeEventListener('visibilitychange', back);
      window.removeEventListener('focus', back);
      window.removeEventListener('pageshow', back);
    };
  }, [phase]);
  useEffect(() => {
    if (phase !== 'out' || !focusCode.current) return;
    focusCode.current = false;
    codeInput.current?.focus();
  }, [phase]);
  useEffect(() => {
    if (phase !== 'in' || !justSignedIn.current) return;
    justSignedIn.current = false;
    signedLine.current?.focus();
  }, [phase]);
  useEffect(() => {
    if (!needCheck || !settings?.turnstile || !box.current) return;
    let active = true;
    loadTurnstile().then(
      (ts) => {
        if (active && box.current) widget.current = ts.render(box.current, { sitekey: settings.turnstile, language: locale, callback: setToken, 'expired-callback': () => setToken('') });
      },
      () => {
        // The check could not load: it is dropped, so the form is not left asking for a box that never appears.
        if (!active) return;
        setNeedCheck(false);
        setError(labels.backendFailed ?? '');
      },
    );
    return () => {
      active = false;
    };
  }, [needCheck, settings, locale, labels.backendFailed]);
  const signIn = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const code = String(new FormData(form).get('admin_code') ?? '').trim();
    if (!settings) return setPhase('notset');
    if (!code) return setError(labels.backendWrongCode ?? '');
    if (needCheck && settings.turnstile && !token) return setError(labels.backendCaptcha ?? '');
    setError('');
    setNotice('');
    setRetry(false);
    setSending(true);
    let accepted = false;
    try {
      const out = await call(settings.endpoint, 'POST', '/session', { code, 'cf-turnstile-response': token });
      const fresh = typeof out.json.token === 'string' ? out.json.token : '';
      if (out.ok && fresh && out.json.role === 'admin') {
        // The check's box leaves the page with the form: its widget goes too, so a later sign-in draws a fresh one.
        if (widget.current) (window as unknown as { turnstile?: Turnstile }).turnstile?.remove?.(widget.current);
        widget.current = undefined;
        setToken('');
        setNeedCheck(false);
        accepted = true;
        const seconds = Number(out.json.expiresInSeconds);
        localEnds.current = Number.isFinite(seconds) && seconds > 0 ? Date.now() + seconds * 1000 : 0;
        writeBackendSession(settings.endpoint, fresh);
        form.reset();
        justSignedIn.current = true;
        await confirm(settings.endpoint, fresh);
      } else if (out.ok) setError(labels.backendNotAdmin ?? '');
      else {
        const code = out.json.error;
        if (code === 'captchaFailed') setNeedCheck(true);
        setError(
          code === 'captchaFailed' ? labels.backendCaptcha ?? ''
            : code === 'signInClosedToday' ? labels.backendClosedToday ?? labels.backendRateLimited ?? ''
              : code === 'rateLimited' ? labels.backendRateLimited ?? ''
                : out.status === 401 ? labels.backendWrongCode ?? ''
                  : labels.backendFailed ?? '',
        );
      }
    } catch {
      setError(labels.backendFailed ?? '');
    }
    setSending(false);
    // The pressed button was disabled while sending, which drops focus: a refused code puts it back on the field.
    if (!accepted) codeInput.current?.focus();
    if (token && widget.current) {
      setToken('');
      (window as unknown as { turnstile?: Turnstile }).turnstile?.reset(widget.current);
    }
  };
  // One status line, mounted while the form side shows, so a change of its text is announced.
  const status = phase === 'notset' ? labels.backendNotSet : phase === 'checking' ? labels.backendChecking : notice;
  if (phase !== 'in')
    return (
      <section id={section.id} className={band(section)}>
        <div className="wrap wrap-narrow">
          {/* Only a plain sign-in box before sign-in: the section's own heading and text show once Midas accepts the session. */}
          <Heading section={{ ...section, eyebrow: undefined, body: undefined, heading: labels.backendSignInTitle ?? 'Sign in' }} level={ctx.level} />
          <p id={'signin-status'} role="status" className="para">{status}</p>
          {phase === 'out' && (
            <form onSubmit={signIn} method="post" noValidate className="form">
              <fieldset disabled={!ready} style={{ border: 0, margin: 0, padding: 0, minWidth: 0, display: 'contents' }}>
                <label>{labels.backendCode}<input ref={codeInput} name="admin_code" type="password" autoComplete="current-password" maxLength={64} aria-invalid={Boolean(error)} aria-describedby={notice ? 'signin-status' : undefined} /></label>
                {needCheck && settings?.turnstile && <div ref={box} className="form-check" />}
                {error && <p role="alert" className="form-error">{error}</p>}
                <button className="btn btn-primary" disabled={sending}>{sending ? labels.backendSigningIn ?? labels.backendSignIn : labels.backendSignIn}</button>
                {retry && settings && (
                  <button type="button" className="btn btn-outline" disabled={sending} onClick={() => {
                    const kept = readBackendSession(settings.endpoint);
                    if (!kept) return setRetry(false);
                    justSignedIn.current = true;
                    confirm(settings.endpoint, kept);
                  }}>{labels.backendRetry ?? 'Try again'}</button>
                )}
              </fieldset>
            </form>
          )}
        </div>
      </section>
    );
  return <BackendJobs section={section} ctx={ctx} signedLine={signedLine} onSignOut={() => signOut(labels.backendSignedOut ?? '')} inbox={settings && live.current ? { endpoint: settings.endpoint, auth: live.current, call } : undefined} onEnded={() => signOut(labels.backendEnded ?? '')} />;
};

/** The old store's backend jobs by area: each with its status and links into the new tools (parity.md). Shown only signed in. */
type InboxAccess = { endpoint: string; auth: string; call: (endpoint: string, method: string, path: string, body?: unknown, auth?: string) => Promise<{ ok: boolean; status: number; json: Record<string, unknown> }> };
type InboxRequest = { id: string; raw: Record<string, unknown>; data: { kind: 'request'; form: string; page: string; at: string; status: string; note: string; fields: Record<string, string>; files: string[]; doneAt?: string } };
const REQUEST_STATUSES = ['new', 'in progress', 'done'] as const;
const FORM_NAMES: Record<string, string> = { quote: 'Quote request', sample: 'Sample request', reseller: 'Reseller account', artwork: 'Artwork check', consultation: 'Consultation', contact: 'Message' };
// A field's name as staff read it: the form's own label where the site has one, otherwise the field name in plain words.
const FIELD_NAMES: Record<string, string> = { name: 'Name', email: 'Email', phone: 'Phone', message: 'Message', quote_product: 'Product', quote_width: 'Width (in)', quote_height: 'Height (in)', quote_quantity: 'Quantity', quote_wanted_by: 'Wanted by', sample_street: 'Street', sample_city: 'City', sample_region: 'State', sample_postcode: 'ZIP code', sample_country: 'Country' };
// Own keys only: a record anyone can post may use names like __proto__ or constructor.
const ownName = (names: Record<string, string>, k: string) => (Object.prototype.hasOwnProperty.call(names, k) ? names[k] : undefined);
const formName = (k: string) => ownName(FORM_NAMES, k) ?? k;
const fieldName = (k: string) => ownName(FIELD_NAMES, k) ?? k.replace(/^(quote|sample|reseller|check)_/, '').replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
const asRequest = (r: { id?: unknown; data?: unknown }): InboxRequest | null => {
  const d = r.data as Partial<InboxRequest['data']> | undefined;
  if (typeof r.id !== 'string' || !d || d.kind !== 'request' || typeof d.at !== 'string') return null;
  const fields = d.fields && typeof d.fields === 'object' && !Array.isArray(d.fields) ? Object.fromEntries(Object.entries(d.fields).filter((e): e is [string, string] => typeof e[1] === 'string')) : {};
  return { id: r.id, raw: d as Record<string, unknown>, data: { kind: 'request', form: String(d.form ?? 'contact'), page: String(d.page ?? ''), at: d.at, status: REQUEST_STATUSES.includes(d.status as never) ? String(d.status) : 'new', note: typeof d.note === 'string' ? d.note : '', fields, files: Array.isArray(d.files) ? d.files.filter((f): f is string => typeof f === 'string') : [], ...(typeof d.doneAt === 'string' ? { doneAt: d.doneAt } : {}) } };
};

/**
 * The backend's inbox: a copy of each request sent from the site's forms (quotes, samples, reseller accounts, artwork
 * checks, messages), read with the admin session. Staff set each one to new, in progress or done and keep a note on it.
 * Everything from a visitor is shown as text, never as HTML; an email address becomes a mailto link only when it looks like one.
 */
const RequestsInbox = ({ access, locale, onEnded, onCounts }: { access: InboxAccess; locale: string; onEnded: () => void; onCounts?: (c: { new: number; progress: number }) => void }) => {
  const [items, setItems] = useState<InboxRequest[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState<'open' | 'done' | 'all'>('open');
  const [kind, setKind] = useState('');
  const [edits, setEdits] = useState<Record<string, { status: string; note: string }>>({});
  const [saved, setSaved] = useState<Record<string, string>>({});
  // One status line for the whole inbox, outside the list, so a saved item that leaves the list is still announced.
  const [announce, setAnnounce] = useState('');
  const announceLine = useRef<HTMLParagraphElement>(null);
  const load = async () => {
    setBusy(true);
    setError('');
    try {
      const out = await access.call(access.endpoint, 'GET', '/registration', undefined, access.auth);
      if (out.status === 401) return onEnded();
      if (!out.ok) return setError(out.status === 429 ? 'Too many tries just now. Please wait a minute and press Refresh.' : 'The requests could not be loaded. Please press Refresh.');
      const records = Array.isArray(out.json.records) ? (out.json.records as { id?: unknown; data?: unknown }[]) : [];
      setItems(records.map(asRequest).filter((r): r is InboxRequest => r !== null).sort((a, b) => b.data.at.localeCompare(a.data.at)));
    } catch {
      setError('The requests could not be loaded. Please check your connection and press Refresh.');
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    load();
    // Once, when the signed-in page opens.
  }, []);
  const save = async (r: InboxRequest) => {
    const edit = edits[r.id] ?? { status: r.data.status, note: r.data.note };
    const data: Record<string, unknown> = { ...r.raw, status: edit.status, note: edit.note.slice(0, 2000) };
    if (edit.status === 'done') data.doneAt = r.data.doneAt ?? new Date().toISOString();
    else delete data.doneAt;
    // Saved as done in the open view, the item leaves the list: focus moves to the inbox's status line, which says so.
    const leaves = (show === 'open' && edit.status === 'done') || (show === 'done' && edit.status !== 'done');
    const what = `${formName(r.data.form)}${r.data.fields.name ? ` from ${r.data.fields.name}` : ''}`;
    setSaved((s) => ({ ...s, [r.id]: 'Saving…' }));
    try {
      const out = await access.call(access.endpoint, 'PUT', `/registration/${encodeURIComponent(r.id)}`, { data }, access.auth);
      if (out.status === 401) return onEnded();
      if (!out.ok) return setSaved((s) => ({ ...s, [r.id]: 'Not saved. Please try again.' }));
      setItems((list) => (list ?? []).map((x) => (x.id === r.id ? { ...x, raw: data, data: { ...x.data, status: edit.status, note: String(data.note), ...(typeof data.doneAt === 'string' ? { doneAt: data.doneAt } : { doneAt: undefined }) } } : x)));
      setEdits((e) => {
        const next = { ...e };
        delete next[r.id];
        return next;
      });
      setSaved((s) => ({ ...s, [r.id]: 'Saved.' }));
      if (leaves) {
        flushSync(() => setAnnounce(`Saved: ${what} is now ${edit.status}.`));
        announceLine.current?.focus();
      }
    } catch {
      setSaved((s) => ({ ...s, [r.id]: 'Not saved. Please check your connection and try again.' }));
    }
  };
  const when = (iso: string) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });
  };
  const list = (items ?? []).filter((r) => (show === 'all' ? true : show === 'done' ? r.data.status === 'done' : r.data.status !== 'done') && (!kind || r.data.form === kind));
  const counts = { new: (items ?? []).filter((r) => r.data.status === 'new').length, progress: (items ?? []).filter((r) => r.data.status === 'in progress').length };
  const kinds = [...new Set((items ?? []).map((r) => r.data.form))];
  // The overview shows the same counts, so it is told each time they change.
  useEffect(() => {
    if (items) onCounts?.(counts);
  }, [items, counts.new, counts.progress]);
  return (
    <div className="backend-part inbox">
      <p className="backend-desc">
        {items ? `${counts.new} new, ${counts.progress} in progress.` : busy ? 'Loading…' : ''} Each request is also emailed to the shop as before. Requests sent before the inbox was added are only in that email.
      </p>
      <div className="inbox-bar">
        <label>Show <select value={show} onChange={(e) => setShow(e.target.value as typeof show)}><option value="open">New and in progress</option><option value="done">Done</option><option value="all">All</option></select></label>
        <label>Form <select value={kind} onChange={(e) => setKind(e.target.value)}><option value="">All forms</option>{kinds.map((k) => <option key={k} value={k}>{formName(k)}</option>)}</select></label>
        <button type="button" className="btn btn-outline btn-small" onClick={load} disabled={busy}>{busy ? 'Loading…' : 'Refresh'}</button>
      </div>
      {error && <p role="alert" className="form-error">{error}</p>}
      <p ref={announceLine} tabIndex={-1} role="status" className="small">{announce}</p>
      {items && list.length === 0 && <p className="backend-desc">{items.length === 0 ? 'No requests yet.' : 'No requests here.'}</p>}
      <ul className="inbox-list">
        {list.map((r) => {
          const f = r.data.fields;
          const edit = edits[r.id] ?? { status: r.data.status, note: r.data.note };
          const email = f.email && /^[A-Za-z0-9._+-]{1,64}@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/.test(f.email) ? f.email : '';
          const rest = Object.entries(f).filter(([k]) => !['name', 'email', 'phone', 'message'].includes(k));
          return (
            <li key={r.id} className={`inbox-item inbox-${r.data.status.replace(' ', '-')}`}>
              <details>
                <summary>
                  <span className="inbox-status">{r.data.status}</span> <strong>{formName(r.data.form)}</strong>{f.name ? ` from ${f.name}` : ''} · {when(r.data.at)}
                </summary>
                <dl className="inbox-fields">
                  {f.name && <><dt>Name</dt><dd>{f.name}</dd></>}
                  {f.email && <><dt>Email</dt><dd>{email ? <a href={`mailto:${email}`}>{email}</a> : f.email}</dd></>}
                  {f.phone && <><dt>Phone</dt><dd>{f.phone}</dd></>}
                  {rest.map(([k, v]) => <Fragment key={k}><dt>{fieldName(k)}</dt><dd>{v}</dd></Fragment>)}
                  {r.data.files.length > 0 && <><dt>Files</dt><dd>{r.data.files.join(', ')} (in the email)</dd></>}
                  {f.message && <><dt>Message</dt><dd className="inbox-message">{f.message}</dd></>}
                  <dt>Sent from</dt><dd>{r.data.page || 'the website'}</dd>
                  {r.data.doneAt && <><dt>Done</dt><dd>{when(r.data.doneAt)}</dd></>}
                </dl>
                <div className="inbox-edit">
                  <label>Status <select value={edit.status} onChange={(e) => { setEdits((x) => ({ ...x, [r.id]: { ...edit, status: e.target.value } })); setSaved((s) => ({ ...s, [r.id]: '' })); }}>{REQUEST_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}</select></label>
                  <label>Staff note<textarea rows={2} maxLength={2000} value={edit.note} onChange={(e) => { setEdits((x) => ({ ...x, [r.id]: { ...edit, note: e.target.value } })); setSaved((s) => ({ ...s, [r.id]: '' })); }} /></label>
                  <button type="button" className="btn btn-small" onClick={() => save(r)}>Save</button>
                  <span role="status" className="small">{saved[r.id] ? ` ${saved[r.id]}` : ''}</span>
                </div>
              </details>
            </li>
          );
        })}
      </ul>
    </div>
  );
};

type BackendArea = 'overview' | 'requests' | 'changes' | 'site' | 'shopify' | 'open' | 'gone';
const BACKEND_AREAS: BackendArea[] = ['overview', 'requests', 'changes', 'site', 'shopify', 'open', 'gone'];
const BACKEND_ICONS: Record<BackendArea, string> = { overview: 'home', requests: 'mail', changes: 'spark', site: 'globe', shopify: 'chart', open: 'chat', gone: 'leaf' };

/**
 * #1852: the signed-in backend, laid out like the wedding site's admin: a top bar that stays in view (logo, "Backend",
 * a link to the website, Sign out), a menu of areas on the left (a row under the top bar on a phone), and one area at
 * a time. Every area stays mounted and only the chosen one shows, so a staff note typed in the inbox is kept when
 * staff look at another area. The chosen area is kept in the address (#requests), so a reload or a shared link opens it.
 */
const BackendJobs = ({ section, ctx, signedLine, onSignOut, inbox, onEnded }: { section: Section; ctx: Ctx; signedLine: RefObject<HTMLHeadingElement | null>; onSignOut: () => void; inbox?: InboxAccess; onEnded: () => void }) => {
  const root = useContext(SiteRoot);
  const jobs = section.jobs ?? [];
  const words = section.statusLabels;
  const heads = section.groupHeadings ?? { site: 'On this site', shopify: 'In Shopify admin', open: 'Still to do', gone: 'Not moved' };
  const opensAdmin = ctx.labels.backendOpensAdmin ?? 'Shopify admin, opens in a new tab';
  // A page of this site only when it exists, so a typo never renders a broken link.
  const ownPage = (page?: string) => page !== undefined && site.pages.some((p) => p.path === page);
  const adminUrl = (href?: string) => (href && /^https:\/\/admin\.shopify\.com\/store\/[a-z0-9-]+\//.test(href) ? href : '');
  // Shopify admin links, one per address, gathered from every job that is not dropped or unused, then put in their admin area.
  const byHref = new Map<string, { label: string; jobs: BackendJob[] }>();
  for (const j of jobs) {
    if (j.status === 'dropped' || j.status === 'unused') continue;
    for (const l of j.links ?? []) {
      const url = adminUrl(l.href);
      if (!url) continue;
      const entry = byHref.get(url) ?? { label: l.label, jobs: [] };
      if (l.label.length < entry.label.length) entry.label = l.label;
      if (!entry.jobs.includes(j)) entry.jobs.push(j);
      byHref.set(url, entry);
    }
  }
  const groups = section.adminGroups ?? [];
  const pathOf = (url: string) => url.replace(/^https:\/\/admin\.shopify\.com\/store\/[a-z0-9-]+\//, '');
  const groupOf = (url: string) => {
    const i = groups.findIndex((g) => g.paths.some((prefix) => pathOf(url).startsWith(prefix)));
    return i < 0 ? groups.length : i;
  };
  const adminSets = [...groups.map((g) => g.label), ctx.labels.backendOtherAdmin ?? 'Other'].map((label, i) => ({
    label,
    links: [...byHref.entries()].filter(([url]) => groupOf(url) === i).map(([url, e]) => ({ url, ...e })),
  })).filter((g) => g.links.length > 0);
  const jobLine = (j: BackendJob) => (j.status === 'shopify' ? j.job : `${j.job} (${words?.[j.status] ?? j.status})`);
  const siteJobs = jobs.filter((j) => j.status === 'site');
  const openJobs = jobs.filter((j) => j.status === 'not-yet' || j.status === 'ask');
  const goneJobs = jobs.filter((j) => j.status === 'dropped' || j.status === 'unused');
  const adminLinkCount = adminSets.reduce((n, g) => n + g.links.length, 0);
  const [counts, setCounts] = useState<{ new: number; progress: number } | null>(null);

  const names: Record<BackendArea, string> = {
    overview: ctx.labels.backendOverview ?? 'Overview',
    requests: ctx.labels.backendRequests ?? 'Requests',
    changes: section.changesHeading ?? 'What has changed',
    site: heads.site,
    shopify: heads.shopify,
    open: heads.open,
    gone: heads.gone,
  };
  const changes = (section.changes ?? []).filter((g) => g.items.length > 0);
  const changeCount = changes.reduce((n, g) => n + g.items.length, 0);
  const has: Record<BackendArea, boolean> = { overview: true, requests: Boolean(inbox), changes: changeCount > 0, site: siteJobs.length > 0, shopify: adminSets.length > 0, open: openJobs.length > 0, gone: goneJobs.length > 0 };
  const areas = BACKEND_AREAS.filter((a) => has[a]);
  const fromHash = (): BackendArea => {
    const h = typeof window === 'undefined' ? '' : window.location.hash.slice(1);
    return (areas as string[]).includes(h) ? (h as BackendArea) : 'overview';
  };
  const [area, setArea] = useState<BackendArea>(fromHash);
  const title = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  const go = (next: BackendArea) => {
    moved.current = true;
    setFresh(false);
    setArea(next);
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', next === 'overview' ? window.location.pathname + window.location.search : `#${next}`);
      window.scrollTo({ top: 0 });
    }
  };
  // After a menu pick, the new area's heading takes focus, so a screen reader hears where it landed.
  const tabs = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    title.current?.focus();
    tabs.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }, [area]);
  // The tab's title says where staff are, not "Sign in", and goes back when they sign out.
  useEffect(() => {
    const before = document.title;
    return () => {
      document.title = before;
    };
  }, []);
  useEffect(() => {
    document.title = `${names[area]} | ${ctx.labels.backendRole ?? 'Backend'} | ${site.name}`;
  }, [area]);
  // On a phone, an area opened from the address shows its button in the row too.
  useEffect(() => {
    tabs.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }, []);
  // A hash typed in the address bar opens that area too. Other hashes, such as the skip link's #main, leave the area as it is.
  useEffect(() => {
    const onHash = () => {
      const h = window.location.hash.slice(1);
      if (h !== '' && !(areas as string[]).includes(h)) return;
      setFresh(false);
      setArea(fromHash());
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  // Only the first heading after sign-in says that staff are signed in.
  const [fresh, setFresh] = useState(true);
  // The heading ref serves both: the sign-in moves focus to it, and so does a menu pick.
  const setTitle = (el: HTMLHeadingElement | null) => {
    title.current = el;
    signedLine.current = el;
  };

  const home = ctx.href(site.pages[0]?.path ?? '');
  const menuButton = (a: BackendArea, kind: 'side' | 'tab') => (
    <button key={a} type="button" className={`admin-${kind}-link`} aria-current={area === a ? 'page' : undefined} onClick={() => go(a)}>
      <Icon name={BACKEND_ICONS[a]} />
      <span>{names[a]}</span>
      {a === 'requests' && counts && counts.new > 0 && <><span className="admin-badge" aria-hidden="true">{counts.new}</span><span className="sr-only">{`, ${counts.new} new`}</span></>}
    </button>
  );
  const ext = <><span className="backend-ext" aria-hidden="true">↗</span><span className="sr-only">{` (${opensAdmin})`}</span></>;
  const cards: { a: BackendArea; line: string }[] = [
    { a: 'requests', line: counts ? `${counts.new} new, ${counts.progress} in progress` : 'Quote, sample and account requests from the website' },
    { a: 'changes', line: `${changeCount} ${changeCount === 1 ? 'thing works' : 'things work'} differently from the old site` },
    { a: 'shopify', line: `${adminLinkCount} Shopify admin pages in ${adminSets.length} areas: orders, products, customers and more` },
    { a: 'site', line: `${siteJobs.length} jobs the new website does itself` },
    { a: 'open', line: `${openJobs.length} ${openJobs.length === 1 ? 'job' : 'jobs'} ${openJobs.every((j) => j.status === 'ask') ? (words?.ask ?? 'Waiting on Patrick').replace(/^\p{Lu}(?=\p{Ll})/u, (c) => c.toLowerCase()) : 'still to settle'}` },
    { a: 'gone', line: `${goneJobs.length} old jobs that were not moved` },
  ];

  return (
    <div id={section.id} className="admin">
      <header className="admin-top">
        <div className="admin-top-row">
          <a href={home} className="admin-brand">
            {site.logo ? <img src={resolveSrc(site.logo.src, root)} alt={site.logo.alt} width={site.logo.width} height={site.logo.height} className="admin-logo" decoding="async" /> : site.name}
          </a>
          <span className="admin-divider" aria-hidden="true" />
          <span className="admin-role">{ctx.labels.backendRole ?? 'Backend'}</span>
          <div className="admin-top-actions">
            <a href={home} target="_blank" rel="noopener noreferrer" className="admin-view-site">
              <span className="admin-view-text">{ctx.labels.backendViewSite ?? 'View website'}</span><span className="backend-ext" aria-hidden="true">↗</span><span className="sr-only"> (opens in a new tab)</span>
            </a>
            <button type="button" className="btn btn-outline btn-small admin-sign-out" onClick={onSignOut}>{ctx.labels.backendSignOut ?? 'Sign out'}</button>
          </div>
        </div>
        <nav ref={tabs} className="admin-tabs" aria-label={ctx.labels.backendSections ?? 'Backend sections'}>
          {areas.map((a) => menuButton(a, 'tab'))}
        </nav>
      </header>
      <div className="admin-body">
        <aside className="admin-side">
          <div className="admin-side-head">
            <p className="admin-side-title">{section.heading ?? 'Backend'}</p>
            <p className="admin-side-sub">{ctx.labels.backendSignedIn ?? 'Signed in.'}</p>
          </div>
          <nav aria-label={ctx.labels.backendSections ?? 'Backend sections'} className="admin-side-nav">
            {areas.map((a) => menuButton(a, 'side'))}
          </nav>
        </aside>
        <div className="admin-main">
          <h1 ref={setTitle} tabIndex={-1} className="admin-title">{fresh && <span className="sr-only">{`${ctx.labels.backendSignedIn ?? 'Signed in.'} `}</span>}{names[area]}</h1>

          <div hidden={area !== 'overview'}>
            {section.body && <p className="admin-intro">{section.body}</p>}
            <ul className="admin-cards">
              {cards.filter((c) => has[c.a]).map((c) => (
                <li key={c.a}>
                  <button type="button" className="admin-card" onClick={() => go(c.a)}>
                    <span className="admin-card-icon"><Icon name={BACKEND_ICONS[c.a]} /></span>
                    <span className="admin-card-text">
                      <span className="admin-card-name">{names[c.a]}</span>
                      <span className="admin-card-line">{c.line}</span>
                    </span>
                    <span className="admin-card-go" aria-hidden="true"><Icon name="arrow" /></span>
                  </button>
                </li>
              ))}
            </ul>
          </div>

          {inbox && (
            <div hidden={area !== 'requests'}>
              <RequestsInbox access={inbox} locale={ctx.locale} onEnded={onEnded} onCounts={setCounts} />
            </div>
          )}

          {changes.length > 0 && (
            <div hidden={area !== 'changes'} className="backend-part">
              <div className="admin-groups">
                {changes.map((g) => (
                  <div key={g.group} className="backend-group admin-panel">
                    <h2 className="backend-group-name">{g.group}</h2>
                    <ul className="backend-links">
                      {g.items.map((c) => (
                        <li key={c.what}>
                          <p className="backend-title">{c.what}</p>
                          {c.before && <p className="backend-desc"><strong>{ctx.labels.backendBefore ?? 'Before'}:</strong> {c.before}</p>}
                          <p className="backend-desc"><strong>{ctx.labels.backendNow ?? 'Now'}:</strong> {c.now}</p>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </div>
          )}

          {siteJobs.length > 0 && (
            <div hidden={area !== 'site'} className="backend-part">
              <ul className="backend-links admin-panel">
                {siteJobs.map((j) => {
                  const own = (j.links ?? []).filter((l) => !l.href && ownPage(l.page));
                  const admin = (j.links ?? []).filter((l) => adminUrl(l.href));
                  return (
                    <li key={j.n}>
                      <p className="backend-title">{j.job}</p>
                      {j.note && <p className="backend-desc">{j.note}</p>}
                      {(own.length > 0 || admin.length > 0) && (
                        <p className="admin-open">
                          <span className="admin-open-label">{ctx.labels.backendOpen ?? 'Open'}:</span>
                          {own.map((l) => <a key={l.label} href={ctx.href(l.page!)}>{l.label}</a>)}
                          {admin.map((l) => <a key={l.label} href={adminUrl(l.href)} target="_blank" rel="noopener noreferrer">{l.label}{ext}</a>)}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {adminSets.length > 0 && (
            <div hidden={area !== 'shopify'} className="backend-part">
              <p className="admin-intro">{ctx.labels.backendShopifyNote ?? "These open Patrick's Shopify admin in a new tab. They need his Shopify sign-in."}</p>
              <div className="admin-groups">
                {adminSets.map((g) => (
                  <div key={g.label} className="backend-group admin-panel">
                    <h2 className="backend-group-name">{g.label}</h2>
                    <ul className="backend-links">
                      {g.links.map((l) => (
                        <li key={l.url}>
                          <p className="backend-title"><a href={l.url} target="_blank" rel="noopener noreferrer">{l.label}{ext}</a></p>
                          <ul className="admin-jobs">{l.jobs.map((j) => <li key={j.n}>{jobLine(j)}</li>)}</ul>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </div>
          )}

          {openJobs.length > 0 && (
            <div hidden={area !== 'open'} className="backend-part">
              <ul className="backend-links admin-panel">
                {openJobs.map((j) => (
                  <li key={j.n}>
                    <p className="backend-title">{j.job}</p>
                    <p className="backend-desc">{words?.[j.status] ?? j.status}{j.note ? `. ${j.note}` : ''}</p>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {goneJobs.length > 0 && (
            <div hidden={area !== 'gone'} className="backend-part">
              <ul className="backend-links admin-panel">
                {goneJobs.map((j) => (
                  <li key={j.n}>
                    <p className="backend-title">{j.job}</p>
                    <p className="backend-desc">{words?.[j.status] ?? j.status}{j.note ? `. ${j.note}` : ''}</p>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

/**
 * #1852: the owner's files to download (artwork templates, price lists). A file without a link shows "to add" and is
 * never a link. Styled inline on the messaging cards' classes, so other pages' CSS is unchanged.
 */
const Downloads = ({ section, ctx }: { section: Section; ctx: Ctx }) => {
  const root = useContext(SiteRoot);
  const words = section.fileLabels ?? { download: 'Download', toAdd: 'File to add' };
  return (
    <section id={section.id} className={band(section)}>
      <div className="wrap">
        {section.placeholder && <PlaceholderTag label={ctx.labels.placeholder} />}
        <Heading section={section} level={ctx.level} />
        <ul className="channels" style={{ listStyle: 'none', padding: 0 }}>
          {section.files?.map((file, i) => {
            const href = fileHref(file.href);
            const meta = [file.format, file.size].filter(Boolean).join(' · ');
            const own = href?.startsWith('/');
            return (
              <li key={`${file.title}-${i}`} className="channel reveal">
                <span className="hl-icon"><Icon name="download" /></span>
                <Sub>{file.title}</Sub>
                {meta && <p className="channel-value" style={{ fontWeight: 400 }}>{meta}</p>}
                {file.note && <p>{file.note}</p>}
                {href ? (
                  <a className="btn btn-outline btn-small" href={own ? resolveSrc(href, root) : href} {...(own ? { download: '' } : { target: '_blank', rel: 'noopener noreferrer' })}>
                    {words.download}<span className="sr-only">: {file.title}</span>
                  </a>
                ) : <p className="tag" style={{ marginBottom: 0 }}>{words.toAdd}</p>}
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
};

const Promo = ({ section, ctx }: { section: Section; ctx: Ctx }) => {
  const root = useContext(SiteRoot);
  const photo = typeof section.photo === 'string' ? { subject: section.photo, src: undefined, alt: undefined } : section.photo;
  if (!photo?.src || !section.cta) return null;
  const src = resolveSrc(photo.src, root);
  const small = section.srcSmall ? resolveSrc(section.srcSmall, root) : undefined;
  return (
    <section id={section.id} className="promo">
      <div className="wrap">
        <a className="promo-link" href={ownHref(section.cta, ctx.href)}>
          <img src={src} srcSet={small ? `${small} 900w, ${src} 1800w` : undefined} sizes="(min-width: 75rem) 72rem, 100vw" width={1800} height={600} alt={photo.alt ?? photo.subject} decoding="async" />
        </a>
      </div>
    </section>
  );
};

const SectionView = ({ section, ctx }: { section: Section; ctx: Ctx }) => {
  switch (section.kind) {
    case 'promo': return <Promo section={section} ctx={ctx} />;
    case 'hero': return <Hero section={section} ctx={ctx} />;
    case 'highlights': case 'features': case 'cards':
      return <Highlights section={{ ...section, variant: section.variant ?? (section.kind === 'highlights' ? 'strip' : 'grid') }} ctx={ctx} />;
    case 'products': return <Products section={section} ctx={ctx} />;
    case 'story': case 'split': return <Story section={section} ctx={ctx} />;
    case 'menu': return <MenuView section={section} ctx={ctx} />;
    case 'pricing': return <Pricing section={section} ctx={ctx} />;
    case 'gallery': return <GalleryView section={section} ctx={ctx} />;
    case 'team': return <Team section={section} ctx={ctx} />;
    case 'faq': return <Faq section={section} ctx={ctx} />;
    case 'steps': return <Steps section={section} ctx={ctx} />;
    case 'cta': return <CallToAction section={section} ctx={ctx} />;
    case 'banner': return <CallToAction section={{ ...section, variant: section.variant ?? 'banner' }} ctx={ctx} />;
    case 'visit': return <Visit section={section} ctx={ctx} />;
    case 'contact': return <Contact section={section} ctx={ctx} />;
    case 'messaging': return <Messaging section={section} ctx={ctx} />;
    case 'countdown': return <Countdown section={section} ctx={ctx} />;
    case 'checkin': return <CheckIn section={section} ctx={ctx} />;
    case 'blessing': return <Blessing section={section} ctx={ctx} />;
    case 'downloads': return <Downloads section={section} ctx={ctx} />;
    case 'backend': return <Backend section={section} ctx={ctx} />;
    case 'note':
      return (
        <section className="wrap">
          <aside className={`note${section.variant === 'quiet' ? ' note-quiet' : ''}`}>
            {section.heading && <strong>{section.heading}</strong>}
            <p>{section.body}</p>
          </aside>
        </section>
      );
    default: {
      const Title = ctx.level === 1 ? 'h1' : 'h2';
      return (
        <section id={section.id} className={`${band(section)}${ctx.level === 1 ? ' page-intro' : ''}`}>
          <div className="wrap wrap-narrow reveal">
            {section.placeholder && <PlaceholderTag label={ctx.labels.placeholder} />}
            {section.eyebrow && <p className="eyebrow">{section.eyebrow}</p>}
            {section.heading && <Title style={keep}>{words(section.heading)}</Title>}
            {section.body && <p className="lead">{section.body}</p>}
            <Copy section={section} />
            {/* "document": a long read such as a privacy notice, with sub-headed parts in one calm column. */}
            {section.variant === 'document' && section.blocks?.map((block) => (
              <div key={block.title} className="doc-part">
                <Sub className="doc-title">{block.title}</Sub>
                {block.lines?.map((line) => <p key={line} className="para">{line}</p>)}
              </div>
            ))}
            <Actions section={section} href={ctx.href} />
          </div>
        </section>
      );
    }
  }
};

const DEFAULT_LABELS: Record<string, string> = { photo: 'Photo', map: 'Map', social: 'Follow us' };

/** Social networks by name, with a plain icon (not the brand's logo). Names are the same in every language but one. */
const NETWORKS: Record<string, { name: string; zh?: string; hans?: string; icon: string }> = {
  instagram: { name: 'Instagram', icon: 'camera' },
  facebook: { name: 'Facebook', icon: 'users' },
  whatsapp: { name: 'WhatsApp', icon: 'chat' },
  xiaohongshu: { name: 'Xiaohongshu', zh: '小紅書', hans: '小红书', icon: 'book' },
  youtube: { name: 'YouTube', icon: 'star' },
  tiktok: { name: 'TikTok', icon: 'spark' },
  threads: { name: 'Threads', icon: 'chat' },
  linkedin: { name: 'LinkedIn', icon: 'users' },
  x: { name: 'X', icon: 'chat' },
};

/** The owner's social profiles in the footer (22.2): https only, opened without sending where the visitor came from. */
const SocialLinks = ({ links, label, locale }: { links?: Site['socialLinks']; label: string; locale: string }) => {
  const safe = (links ?? []).filter((l) => /^https:\/\//.test(l.url));
  if (!safe.length) return null;
  return (
    <ul className="footer-social" aria-label={label}>
      {safe.map((l) => {
        const n = NETWORKS[l.network];
        const name = l.label ?? (locale === 'zh-Hans' ? n?.hans : locale.startsWith('zh') ? n?.zh : undefined) ?? n?.name ?? new URL(l.url).hostname;
        return <li key={l.url}><a href={l.url} rel="noopener noreferrer" data-network={l.network}><Icon name={n?.icon ?? 'globe'} />{name}</a></li>;
      })}
    </ul>
  );
};

export const App = ({ path }: { path: string }) => {
  const page = site.pages.find((p) => p.path === path) ?? site.pages[0]!;
  const locale = page.locale ?? site.language;
  const labels = { ...DEFAULT_LABELS, ...site.labels, ...site.localeLabels?.[locale] };
  const depth = page.path === '' ? 0 : page.path.split('/').length;
  const siteRoot = '../'.repeat(depth) || './';
  const href = (target: string) => {
    const root = siteRoot;
    if (target.includes('#')) {
      const [pagePart, hash] = target.split('#');
      if (!pagePart || pagePart === page.path) return `#${hash}`;
      return `${root}${pagePart}/#${hash}`;
    }
    return `${root}${target ? `${target}/` : ''}`;
  };
  const sameLocale = site.pages.filter((p) => (p.locale ?? site.language) === locale);
  // The privacy notice is linked from the footer and the contact form, not the main menu.
  // A print shop's category pages (role "detail", flag print_category_pages) are reached from the Products page, not the menu.
  // An unlisted page (role "unlisted") is linked from nowhere: not the menu, not the footer.
  const menuPages = sameLocale.filter((p) => p.role !== 'privacy' && p.role !== 'detail' && p.role !== 'unlisted');
  const privacy = sameLocale.find((p) => p.role === 'privacy')?.path;
  const others = [...new Set(site.pages.map((p) => p.locale ?? site.language))].filter((l) => l !== locale);
  // A page's translations live under their locale's prefix: "zh" is the Chinese home, "zh/menu" the Chinese menu; "en/" the
  // same for a Chinese-first site's English pages (flag en_second_locale).
  const basePath = (p: Page) => (p.locale && (p.path === 'zh' || p.path === 'en') ? '' : p.locale && /^(zh|en)\//.test(p.path) ? p.path.slice(3) : p.path);
  /** The same page in another language, or that language's homepage when it has no translation. */
  const pageIn = (l: string, base = basePath(page)) => {
    const inLocale = site.pages.filter((p) => (p.locale ?? site.language) === l);
    return inLocale.find((p) => basePath(p) === base) ?? inLocale[0]!;
  };
  // The header button points at the visitor's language when that page has a translation.
  // Cart and account live on the online store (its own address; one place to change it at the switch).
  const shopUrl = site.shop && /^https:\/\/[a-z0-9.-]+\/?$/i.test(site.shop.url) ? site.shop.url.replace(/\/$/, '') : '';
  const shopLinks = shopUrl ? (
    <>
      <a href={`${shopUrl}/cart`} className="nav-shop">{site.shop?.cart ?? 'Cart'}</a>
      <a href={`${shopUrl}/account`} className="nav-shop">{site.shop?.account ?? 'Sign in / My orders'}</a>
    </>
  ) : null;
  const navCtaPage = site.navCta ? pageIn(locale, site.navCta.page).path : '';

  useEffect(() => {
    const items = document.querySelectorAll('.reveal');
    if (!('IntersectionObserver' in window)) {
      items.forEach((el) => el.classList.add('in'));
      return;
    }
    const seen = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add('in');
          seen.unobserve(entry.target);
        }
      }
    }, { rootMargin: '0px 0px -8% 0px' });
    items.forEach((el) => seen.observe(el));
    return () => seen.disconnect();
  }, []);

  // A contact section with its own details already says everything a visit section would.
  const contactHasDetails = page.sections.some((s) => s.kind === 'contact' && (s.blocks?.length || s.items?.length));
  const shown = contactHasDetails ? page.sections.filter((s) => s.kind !== 'visit') : page.sections;
  const dropping = dropsUnfilled();
  const unfilledOut = dropping ? shown.filter((s) => !unfilled(s)) : shown;
  const sections = ownerOnlyHidden() ? unfilledOut.filter((s) => !s.ownerNote) : unfilledOut;
  // A picture banner (promo) may sit above the page's real first section; the heading levels follow that section.
  const leadIndex = Math.max(0, sections.findIndex((x) => x.kind !== 'promo'));
  const hasHero = sections[leadIndex]?.kind === 'hero';
  const links = (
    <>
      {menuPages.map((p) => (
        <a key={p.path} href={href(p.path)} aria-current={p.path === page.path ? 'page' : undefined}>{p.title}</a>
      ))}
      {others.map((l) => {
        const target = pageIn(l);
        return <a key={l} href={href(target.path)} lang={langTag(l)} hrefLang={langTag(l)} data-locale={l} className="lang-link"><Icon name="globe" />{site.localeNames?.[l] ?? l}</a>;
      })}
    </>
  );
  const footerColumns = site.footerVariant === 'columns';
  // The backend page has its own top bar and menu: no site menu, notice or footer around it.
  const isBackendPage = page.sections.some((x) => x.kind === 'backend');
  return (
    <SiteRoot.Provider value={siteRoot}>
    <PhotoAlts.Provider value={site.localePhotoAlts?.[locale] ?? NO_ALTS}>
    <div style={vars} data-direction={t.direction ?? 'warm-watercolor'} data-page-path={page.path} className="site">
      <a href="#main" className="skip">{labels.skip}</a>
      {!isBackendPage && <header className="nav">
        <nav aria-label={labels.nav} className="wrap nav-row">
          <a href={href(sameLocale[0]?.path ?? '')} className="brand" {...(site.monogram ? { style: MONOGRAM_BRAND } : {})}>{site.logo ? <img src={resolveSrc(site.logo.src, siteRoot)} alt={site.logo.alt} width={site.logo.width} height={site.logo.height} className="brand-logo" decoding="async" /> : site.monogram ? <><Monogram letters={site.monogram} /><span>{labels.brand ?? site.name}</span></> : labels.brand ?? site.name}</a>
          <div className="nav-links">{links}</div>
          {shopLinks && <div className="nav-shop-links">{shopLinks}</div>}
          {site.navCta && <a href={href(navCtaPage)} className="btn btn-primary btn-small nav-cta">{labels.navCta ?? site.navCta.label}</a>}
          <details className="nav-menu">
            <summary aria-label={labels.menu ?? labels.nav}><Icon name="menu" /></summary>
            <div className="nav-drop">{links}{shopLinks}</div>
          </details>
        </nav>
      </header>}
      {!isBackendPage && site.notice && site.notice.groups.length > 0 && (
        <aside className="site-notice" aria-label={site.notice.label ?? 'Notice'}>
          <div className="wrap">
            {site.notice.groups.map((group, g) => (
              <div key={g} className={`notice-group${group.small ? ' notice-small' : ''}`}>
                {group.lines.map((line) => <p key={line}>{line}</p>)}
              </div>
            ))}
          </div>
        </aside>
      )}
      <main id="main">
        {page.review && labels.privacyReview && (
          <section className="wrap"><aside className="note note-review" data-review="">{labels.privacyReview}</aside></section>
        )}
        {sections.map((section, index) => (
          <SubLevel.Provider key={index} value={!section.heading || (!hasHero && index === leadIndex) ? 'h2' : 'h3'}>
            {/* The section's place in site.json, so the builder's editor can find what was clicked in its preview. */}
            <div className="midas-section" data-midas-section={page.sections.indexOf(section)} {...(unfilled(section) ? { 'data-midas-drop': '' } : {})} {...(section.ownerNote ? { 'data-midas-owner-note': '' } : {})}>
              <SectionView section={section} ctx={{ href, labels, level: !hasHero && index === leadIndex ? 1 : 2, page: page.path, locale, privacy }} />
            </div>
          </SubLevel.Provider>
        ))}
      </main>
      {!isBackendPage && <footer className={`footer${footerColumns ? ' footer-columns' : ''}`}>
        <div className="wrap footer-row">
          <div className="footer-brand">
            <p className="brand">{labels.brand ?? site.name}</p>
            {site.tagline && <p>{labels.tagline ?? site.tagline}</p>}
            {site.footerLines?.map((line) => <p key={line}>{line}</p>)}
            <SocialLinks links={site.socialLinks} label={labels.social!} locale={locale} />
            <PhotoCredits site={site} labels={labels} />
          </div>
          <div className="footer-links">
            {sameLocale.filter((p) => p.role !== 'unlisted').map((p) => <a key={p.path} href={href(p.path)} aria-current={p.path === page.path ? 'page' : undefined}>{p.title}</a>)}
          </div>
          {site.badge && <p className="footer-badge">{labels.badge}</p>}
        </div>
      </footer>}
    </div>
    </PhotoAlts.Provider>
    </SiteRoot.Provider>
  );
};
