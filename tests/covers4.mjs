import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9222', defaultViewport: null });
const id = 'kihbcdafibafoejjnbdicjnjgilehmej';
const errors = [];

// A. обложка страницы (og:image)
const page = await b.newPage();
await page.goto('http://127.0.0.1:8241/art6.html', { waitUntil: 'networkidle2' });
await sleep(3000);

const pop = await b.newPage();
await pop.setViewport({ width: 420, height: 600, deviceScaleFactor: 2 });
pop.on('pageerror', (e) => errors.push(String(e.message)));
await pop.goto(`chrome-extension://${id}/src/popup/popup.html`, { waitUntil: 'domcontentloaded' });
await sleep(2200);

const og = await pop.evaluate(async () => {
  const t = ((await chrome.storage.local.get(['captured_tracks'])).captured_tracks || []).find((x) => x.url.includes('art_demo6'));
  const row = [...document.querySelectorAll('.track')].find((r) => /art\s?demo6/i.test(r.textContent));
  const img = row?.querySelector('img.art-img');
  await new Promise((r) => setTimeout(r, 600));
  const img2 = [...document.querySelectorAll('.track')].find((r) => /art\s?demo6/i.test(r.textContent))?.querySelector('img.art-img');
  return {
    artUrl: t?.artUrl || '',
    rendered: Boolean(img2),
    loaded: img2 ? img2.complete && img2.naturalWidth > 0 : false,
    size: img2 ? `${img2.naturalWidth}x${img2.naturalHeight}` : ''
  };
});

// B. обложка из ID3 (после «скачать»)
const p2 = await b.newPage();
await p2.goto('http://127.0.0.1:8241/id3c.html', { waitUntil: 'networkidle2' });
await sleep(3000);
await pop.reload({ waitUntil: 'domcontentloaded' });
await sleep(2200);

const id3 = await pop.evaluate(async () => {
  const row = [...document.querySelectorAll('.track')].find((r) => /id3c/i.test(r.textContent));
  const btn = row?.querySelector('[data-act="download"]');
  btn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 2500));
  const t = ((await chrome.storage.local.get(['captured_tracks'])).captured_tracks || []).find((x) => x.url.includes('id3c'));
  const fresh = [...document.querySelectorAll('.track')].find((r) => /id3c/i.test(r.textContent));
  const img = fresh?.querySelector('img.art-img');
  return {
    clicked: Boolean(btn),
    artDataLen: (t?.artData || '').length,
    kind: (t?.artData || '').slice(0, 16),
    hasArtClass: fresh?.querySelector('.track-art')?.classList.contains('has-art') || false,
    rendered: Boolean(img)
  };
});

// ещё раз, после полной перерисовки
await pop.reload({ waitUntil: 'domcontentloaded' });
await sleep(2000);
const after = await pop.evaluate(() => {
  const imgs = [...document.querySelectorAll('.track img.art-img')];
  return imgs.map((i) => `${i.naturalWidth}x${i.naturalHeight}`);
});

console.log(JSON.stringify({ og, id3, afterReload: after, errors }, null, 2));
await pop.evaluate(() => document.querySelector('.track')?.scrollIntoView({ block: 'center' }));
await sleep(300);
await pop.screenshot({ path: '/root/.hermes/cache/scratch/covers_final.png' });
await b.disconnect();
