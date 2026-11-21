import { createRoot, hydrateRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';

// Scroll animations only hide content once JavaScript is running, so the site still reads without it.
document.documentElement.classList.add('js');

const root = document.getElementById('root')!;
const prerendered = root.querySelector<HTMLElement>('[data-page-path]')?.dataset.pagePath;
const pagePath = prerendered ?? location.pathname.replace(/^\/+|\/+$/g, '');

/*
 * Builder edit mode (spec 22.2). Only inside the Midas builder: framed, served from the preview server's /v/<token>/
 * path, and asked for with #midas-edit. A published site never meets all three. A click tells the builder which
 * section and text were clicked (content the page already shows), and links do not navigate while editing.
 */
if (window.parent !== window && /^\/v\/[^/]+\//.test(location.pathname) && location.hash === '#midas-edit') {
  document.documentElement.classList.add('midas-editing');
  const TEXT = 'h1,h2,h3,h4,h5,h6,p,li,dt,dd,figcaption,blockquote,summary,a,button,strong,span';
  const textOf = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 2000);
  document.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    if (target.closest('a, button, summary, form')) event.preventDefault();
    const section = target.closest<HTMLElement>('[data-midas-section]');
    const brand = target.closest('.brand');
    if (!section && !brand) return;
    const photo = target.closest('.ph');
    // For a photo in a card, the card's title says which card it is.
    const card = photo?.parentElement?.closest('article, li, figure, .product, .card, .hl-item');
    window.parent.postMessage({
      type: 'midas:edit-click',
      path: pagePath,
      section: section ? Number(section.dataset.midasSection) : null,
      field: brand ? 'name' : photo ? 'photo' : 'text',
      text: photo ? '' : textOf(target.closest(TEXT) ?? target),
      card: card ? textOf(card.querySelector('h2, h3, h4, strong')) : '',
    }, '*');
  }, true);
}

/*
 * Flag cjk_heading_words (#834): a prerendered heading's line-break opportunities (wbr between Chinese words) were
 * placed by the build's word segmenter (none for a single word). Record them per heading so App reuses them instead of segmenting again with this
 * browser's segmenter, which may split words differently and would break hydration.
 */
const cuts = new Map<string, number[]>();
for (const heading of root.querySelectorAll('h1, h2')) {
  // Every heading with Chinese, wbr or not: one word on the server is one word here too.
  if (!/\p{Script=Han}/u.test(heading.textContent ?? '')) continue;
  const at: number[] = [];
  let text = '';
  for (const node of heading.childNodes) {
    if (node.nodeType === Node.TEXT_NODE) text += node.textContent ?? '';
    else if (node.nodeName === 'WBR') at.push(text.length);
  }
  cuts.set(text, at);
}
(window as { __midasHeadingCuts?: Map<string, number[]> }).__midasHeadingCuts = cuts;

if (root.hasChildNodes()) {
  // Built site: each page was prerendered and records its own path.
  hydrateRoot(root, <App path={prerendered ?? ''} />);
} else {
  // npm run dev: there is no prerendered HTML, so the address decides the page.
  createRoot(root).render(<App path={location.pathname.replace(/^\/+|\/+$/g, '')} />);
}
