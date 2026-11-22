const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  for (const [w, h] of [[390, 844], [1366, 768]]) {
    const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
    for (const path of (process.argv[2] ? process.argv.slice(2).map((a) => (a === 'home' ? '' : a)) : ['', 'products', 'get-a-quote', 'samples', 'contact'])) {
      await p.goto(`http://127.0.0.1:4173/${path}${path ? "/" : ""}`, { waitUntil: 'networkidle' });
      await p.evaluate(() => document.querySelectorAll('.reveal').forEach((e) => e.classList.add('in'))); await p.waitForTimeout(900);
      // Load lazy pictures: eager them, wait for each to decode, then back to the top for the first-screen shot.
      await p.evaluate(async () => { const im = [...document.images]; im.forEach((i) => { i.loading = 'eager'; }); await Promise.all(im.map((i) => i.decode().catch(() => {}))); });
      await p.screenshot({ path: `shots/${path || 'home'}-${w}.png`, fullPage: true });
      await p.screenshot({ path: `shots/${path || 'home'}-first-${w}.png` });
    }
  }
  await b.close();
})();
