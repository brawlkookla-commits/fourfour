import puppeteer from 'puppeteer-core';
const browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9222', defaultViewport: null });
const extId = 'kihbcdafibafoejjnbdicjnjgilehmej';
const page = await browser.newPage();
await page.setViewport({ width: 380, height: 720, deviceScaleFactor: 2 });
await page.goto(`chrome-extension://${extId}/src/popup/popup.html`, { waitUntil: 'load' });
await page.evaluate(() => new Promise((r) => chrome.runtime.sendMessage({ type: 'WAKE' }, () => r())));
await new Promise((r) => setTimeout(r, 700));
console.log('state:', JSON.stringify(await page.evaluate(() => chrome.storage.local.get(null))));
const playBtn = await page.$('[data-action="play"]');
if (playBtn) { await playBtn.click(); }
await new Promise((r) => setTimeout(r, 1800));
console.log('player label:', await page.evaluate(() => document.querySelector('.now-title')?.textContent || document.body.innerText.slice(0, 120)));
await page.screenshot({ path: '/root/.hermes/cache/scratch/pop_play.png' });
await page.click('#tab-playlists');
await new Promise((r) => setTimeout(r, 700));
await page.screenshot({ path: '/root/.hermes/cache/scratch/pop_lists.png' });
