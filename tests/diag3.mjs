import puppeteer from 'puppeteer-core';

const browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9222', defaultViewport: null });
const extId = 'kihbcdafibafoejjnbdicjnjgilehmej';

const page = await browser.newPage();
await page.goto(`chrome-extension://${extId}/src/popup/popup.html`, { waitUntil: 'load' });
console.log('before wake targets:', browser.targets().filter((t) => t.type() === 'service_worker').length);

const wake = await page.evaluate(() => new Promise((res) => {
  chrome.runtime.sendMessage({ type: 'WAKE' }, () => res(chrome.runtime.lastError?.message || 'no-error'));
}));
console.log('wake result:', wake);
await new Promise((r) => setTimeout(r, 600));
console.log('after wake targets:', browser.targets().filter((t) => t.type() === 'service_worker').length);

const sw = browser.targets().find((t) => t.type() === 'service_worker');
if (sw) {
  const cdp = await sw.createCDPSession();
  await cdp.send('Runtime.enable');
  cdp.on('Runtime.exceptionThrown', (e) => console.log('SW EXC:', e.exceptionDetails.exception?.description || e.exceptionDetails.text));
  cdp.on('Runtime.consoleAPICalled', (e) => console.log('SW LOG:', e.type, e.args.map((a) => a.value ?? a.description).join(' ')));
}

const sitePage = await (await browser.targets().filter((t) => t.url().includes('8099')).at(-1)).page();
await sitePage.reload({ waitUntil: 'load' });
await new Promise((r) => setTimeout(r, 3000));

console.log('storage:', JSON.stringify(await page.evaluate(() => chrome.storage.local.get(null))));
await page.reload({ waitUntil: 'load' });
await new Promise((r) => setTimeout(r, 1000));
console.log('items:', await page.evaluate(() => document.querySelectorAll('.track-item').length));
console.log('list title:', await page.evaluate(() => document.querySelector('.track-title')?.textContent || ''));
await page.screenshot({ path: '/root/.hermes/cache/scratch/popup_captured.png' });
