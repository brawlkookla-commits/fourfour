import puppeteer from 'puppeteer-core';

const browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9222', defaultViewport: null });
console.log('targets:', browser.targets().map((t) => t.type() + ' ' + t.url().slice(0, 80)).join('\n  '));

const extId = 'kihbcdafibafoejjnbdicjnjgilehmej';
const page = await browser.newPage();
await page.setViewport({ width: 380, height: 700, deviceScaleFactor: 2 });
page.on('pageerror', (e) => console.log('POPUP ERR', e.message));
page.on('console', (m) => console.log('POPUP LOG', m.type(), m.text()));
await page.goto(`chrome-extension://${extId}/src/popup/popup.html`, { waitUntil: 'load' });
await new Promise((r) => setTimeout(r, 800));

console.log('storage:', JSON.stringify(await page.evaluate(() => chrome.storage.local.get(null))));
console.log('contexts:', JSON.stringify(await page.evaluate(async () => {
  const c = await chrome.runtime.getContexts({});
  return c.map((x) => ({ type: x.contextType, doc: x.documentUrl, tab: x.tabId }));
})));
console.log('offscreenState:', await page.evaluate(() => new Promise((res) => {
  chrome.runtime.sendMessage({ target: 'offscreen', action: 'GET_STATE' }, (r) => res(JSON.stringify({ r, err: chrome.runtime.lastError?.message })));
})));

// Заново открываем тестовую страницу, чтобы запрос .mp3 прошёл при живом SW
const site = await browser.newPage();
await site.goto('http://127.0.0.1:8099/index.html?x=' + Date.now(), { waitUntil: 'load' });
await new Promise((r) => setTimeout(r, 2500));
console.log('storage after site:', JSON.stringify(await page.evaluate(() => chrome.storage.local.get(null))));
console.log('targets after:', browser.targets().map((t) => t.type() + ' ' + t.url().slice(0, 80)).join('\n  '));
