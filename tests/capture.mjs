import puppeteer from 'puppeteer-core';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9222', defaultViewport: null });
const targets = await browser.targets();
const sw = targets.find((t) => t.type() === 'service_worker' && t.url().startsWith('chrome-extension://'));
const id = sw ? new URL(sw.url()).host : 'kihbcdafibafoejjnbdicjnjgilehmej';

// 1. страница с музыкой
const site = await browser.newPage();
site.on('console', (m) => console.log('site:', m.type(), m.text()));
await site.goto('http://127.0.0.1:8240/demo2.html', { waitUntil: 'networkidle2' });
await sleep(3500);

// 2. popup
const page = await browser.newPage();
await page.setViewport({ width: 420, height: 600, deviceScaleFactor: 2 });
const logs = [];
page.on('console', (m) => logs.push(`${m.type()}: ${m.text()}`));
page.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`));
await page.goto(`chrome-extension://${id}/src/popup/popup.html`, { waitUntil: 'domcontentloaded' });
await sleep(1500);

const info = await page.evaluate(async () => {
  const d = await chrome.storage.local.get(['captured_tracks']);
  const t = d.captured_tracks || [];
  return {
    count: t.length,
    titles: t.map((x) => x.title),
    rows: [...document.querySelectorAll('.track-title .t')].map((n) => n.textContent),
    badge: document.querySelector('#cap-count')?.textContent
  };
});
console.log(JSON.stringify(info, null, 2));
await page.screenshot({ path: '/root/.hermes/cache/scratch/ui_capture.png' });
console.log('LOGS:\n' + logs.join('\n'));
await browser.disconnect();
