import puppeteer from 'puppeteer-core';
const browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9222', defaultViewport: null });
const extId = 'kihbcdafibafoejjnbdicjnjgilehmej';
const page = await browser.newPage();
await page.setViewport({ width: 380, height: 720, deviceScaleFactor: 2 });
await page.goto(`chrome-extension://${extId}/src/popup/popup.html`, { waitUntil: 'load' });
// чистим состояние
await page.evaluate(() => chrome.storage.local.clear());
await page.evaluate(() => new Promise((r) => chrome.runtime.sendMessage({ type: 'WAKE' }, () => r())));

const site = await browser.newPage();
await site.goto('http://127.0.0.1:8231/demo.html?n=' + Date.now(), { waitUntil: 'load' });
await new Promise((r) => setTimeout(r, 3500));
console.log('storage:', JSON.stringify(await page.evaluate(() => chrome.storage.local.get(null))));

await page.reload({ waitUntil: 'load' });
await new Promise((r) => setTimeout(r, 900));
console.log('items:', JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('.track-item')].map(e => e.innerText.replace(/\n/g,' | ')))));
await page.screenshot({ path: '/root/.hermes/cache/scratch/shot_captured.png' });

// добавляем в избранное через «+» и открываем вкладку плейлистов
const plus = await page.$('[data-action="add"]');
if (plus) { await plus.click(); await new Promise((r) => setTimeout(r, 1200)); }
await page.click('#tab-playlists');
await new Promise((r) => setTimeout(r, 800));
console.log('playlist tab:', JSON.stringify(await page.evaluate(() => ({
  options: [...document.querySelectorAll('#playlist-select option')].map(o => o.textContent),
  items: [...document.querySelectorAll('.track-item')].map(e => e.innerText.replace(/\n/g,' | '))
}))));
await page.screenshot({ path: '/root/.hermes/cache/scratch/shot_playlists.png' });
