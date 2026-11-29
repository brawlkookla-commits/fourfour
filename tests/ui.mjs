import puppeteer from 'puppeteer-core';
const browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9222', defaultViewport: null });
const extId = 'kihbcdafibafoejjnbdicjnjgilehmej';
const page = await browser.newPage();
await page.setViewport({ width: 380, height: 720, deviceScaleFactor: 2 });
await page.goto(`chrome-extension://${extId}/src/popup/popup.html`, { waitUntil: 'load' });
await new Promise((r) => setTimeout(r, 600));

let dialogSeen = null;
page.on('dialog', async (d) => {
  dialogSeen = { type: d.type(), message: d.message() };
  await d.accept('Ночной Город — Летний Дождь');
});
console.log('before:', JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('.track-title')].map(e => e.textContent))));
await page.click('[data-action="rename"]');
await new Promise((r) => setTimeout(r, 900));
console.log('dialog:', JSON.stringify(dialogSeen));
console.log('after:', JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('.track-title')].map(e => e.textContent))));
await page.screenshot({ path: '/root/.hermes/cache/scratch/shot_captured.png' });

// добавить в избранное
await page.click('[data-action="add"]');
await new Promise((r) => setTimeout(r, 800));
await page.click('#tab-playlists');
await new Promise((r) => setTimeout(r, 800));
console.log('playlists:', JSON.stringify(await page.evaluate(() => ({
  options: [...document.querySelectorAll('#playlist-select option')].map(o => o.textContent),
  items: [...document.querySelectorAll('.track-title')].map(e => e.textContent),
  empty: document.querySelector('.empty-state')?.textContent || null
}))));
await page.screenshot({ path: '/root/.hermes/cache/scratch/shot_playlists.png' });
