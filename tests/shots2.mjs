import puppeteer from 'puppeteer-core';
const browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9222', defaultViewport: null });
const extId = 'kihbcdafibafoejjnbdicjnjgilehmej';
const page = await browser.newPage();
await page.setViewport({ width: 380, height: 720, deviceScaleFactor: 2 });
await page.goto(`chrome-extension://${extId}/src/popup/popup.html`, { waitUntil: 'load' });
await page.evaluate(() => new Promise((r) => chrome.runtime.sendMessage({ type: 'WAKE' }, () => r())));

for (const f of ['demo1.html', 'demo2.html']) {
  const s = await browser.newPage();
  await s.goto(`http://127.0.0.1:8231/${f}?n=${Date.now()}`, { waitUntil: 'load' });
  await new Promise((r) => setTimeout(r, 2200));
  await s.close();
}
// названия: страница -> трек (по порядку захвата)
await page.evaluate(async () => {
  const { captured_tracks: t = [] } = await chrome.storage.local.get('captured_tracks');
  const titles = ['Ночной Город — Городские Огни', 'Ночной Город — Ночная Смена'];
  let k = 0;
  for (const tr of t) if (/^\d+\.mp3$/.test(tr.title) && k < titles.length) tr.title = titles[k++];
  await chrome.storage.local.set({ captured_tracks: t });
});
await page.reload({ waitUntil: 'load' });
await new Promise((r) => setTimeout(r, 800));
console.log('tracks:', JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('.track-title')].map(e => e.textContent))));

// добавляем все, кроме первого (он уже в избранном)
const plus = await page.$$('[data-action="add"]');
for (const b of plus.slice(0, 2)) { await b.click(); await new Promise((r) => setTimeout(r, 500)); }
await new Promise((r) => setTimeout(r, 600));
await page.screenshot({ path: '/root/.hermes/cache/scratch/pop_captured3.png' });
await page.click('#tab-playlists');
await new Promise((r) => setTimeout(r, 700));
console.log('playlists:', JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('.track-title')].map(e => e.textContent))));
await page.screenshot({ path: '/root/.hermes/cache/scratch/pop_playlists3.png' });
