const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  for (const [w, h] of [[390, 844], [1366, 768]]) {
    const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
    for (const path of ['', 'products', 'get-a-quote', 'samples', 'contact']) {
      await p.goto(`http://127.0.0.1:4173/${path}`, { waitUntil: 'networkidle' });
      await p.evaluate(() => document.querySelectorAll('.reveal').forEach((e) => e.classList.add('in'))); await p.waitForTimeout(900);
      await p.screenshot({ path: `shots/${path || 'home'}-${w}.png`, fullPage: path === '' });
      if (path === '') await p.screenshot({ path: `shots/home-first-${w}.png` });
    }
  }
  await b.close();
})();
