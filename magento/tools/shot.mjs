import { chromium } from '/opt/node22/lib/node_modules/playwright/index.mjs';
const [,, url, out, width='1366'] = process.argv;
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: +width, height: 900 } });
await p.goto(url, { waitUntil: 'networkidle', timeout: 120000 });
await p.screenshot({ path: out, fullPage: true });
await b.close();
