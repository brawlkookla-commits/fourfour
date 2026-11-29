import puppeteer from 'puppeteer-core';

const browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9222', defaultViewport: null });
const extId = 'kihbcdafibafoejjnbdicjnjgilehmej';

const page = await browser.newPage();
await page.goto(`chrome-extension://${extId}/src/popup/popup.html`, { waitUntil: 'load' });
await page.evaluate(() => new Promise((r) => chrome.runtime.sendMessage({ type: 'WAKE' }, () => r())));
await new Promise((r) => setTimeout(r, 400));

const sw = browser.targets().find((t) => t.type() === 'service_worker');
const cdp = await sw.createCDPSession();
await cdp.send('Runtime.enable');
cdp.on('Runtime.exceptionThrown', (e) => console.log('SW EXC:', JSON.stringify(e.exceptionDetails).slice(0, 300)));

const evalIn = async (expression) => {
  const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) return 'EXC: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return JSON.stringify(r.result?.value);
};

console.log('setup:', await evalIn(`(() => {
  globalThis.__hits = [];
  chrome.webRequest.onBeforeRequest.addListener((d) => { globalThis.__hits.push(d.url); }, { urls: ['<all_urls>'] });
  return 'ok';
})()`));

// Запрос из самой вкладки
const sitePage = await (await browser.targets().filter((t) => t.url().includes('8099')).at(-1)).page();
await sitePage.reload({ waitUntil: 'load' });
await new Promise((r) => setTimeout(r, 2500));

console.log('hits:', await evalIn('JSON.stringify(globalThis.__hits || null)'));
console.log('storage:', await evalIn(`chrome.storage.local.get(null).then(v => JSON.stringify(v))`));

// Прямой fetch из SW
console.log('fetch:', await evalIn(`fetch('http://127.0.0.1:8099/track.mp3?probe=1').then(r => 'status ' + r.status).catch(e => 'err ' + e.message)`));
await new Promise((r) => setTimeout(r, 800));
console.log('hits2 count:', await evalIn('(globalThis.__hits||[]).length'));
console.log('hits2 tail:', await evalIn('JSON.stringify((globalThis.__hits||[]).slice(-6))'));
