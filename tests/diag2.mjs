import puppeteer from 'puppeteer-core';

const browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9222', defaultViewport: null });
const extId = 'kihbcdafibafoejjnbdicjnjgilehmej';

const swTarget = browser.targets().find((t) => t.type() === 'service_worker');
if (swTarget) {
  const cdp = await swTarget.createCDPSession();
  await cdp.send('Runtime.enable');
  cdp.on('Runtime.exceptionThrown', (e) => console.log('SW EXC:', e.exceptionDetails.exception?.description || e.exceptionDetails.text));
  cdp.on('Runtime.consoleAPICalled', (e) => console.log('SW LOG:', e.args.map((a) => a.value ?? a.description).join(' ')));
  const state = await cdp.send('Runtime.evaluate', { expression: 'JSON.stringify({tabs: [...tabTitles.entries()], recent: [...recentCaptures.keys()].length, active: isActive})', returnByValue: true }).catch((e) => ({ error: e.message }));
  console.log('SW vars:', JSON.stringify(state.result?.value ?? state));
}

const site = await browser.targets().filter((t) => t.url().includes('8099')).at(-1);
const sitePage = await site.page();
await sitePage.reload({ waitUntil: 'load' });
await new Promise((r) => setTimeout(r, 3000));

const page = await browser.newPage();
await page.setViewport({ width: 380, height: 700, deviceScaleFactor: 2 });
await page.goto(`chrome-extension://${extId}/src/popup/popup.html`, { waitUntil: 'load' });
await new Promise((r) => setTimeout(r, 700));
console.log('storage:', JSON.stringify(await page.evaluate(() => chrome.storage.local.get(null))));
console.log('items:', await page.evaluate(() => document.querySelectorAll('.track-item').length));
await page.screenshot({ path: '/root/.hermes/cache/scratch/popup_captured.png' });
