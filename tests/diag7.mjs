import puppeteer from 'puppeteer-core';
const browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9222', defaultViewport: null });
const extId = 'kihbcdafibafoejjnbdicjnjgilehmej';
const page = await browser.newPage();
await page.goto(`chrome-extension://${extId}/src/popup/popup.html`, { waitUntil: 'load' });
await page.evaluate(() => new Promise((r) => chrome.runtime.sendMessage({ type: 'WAKE' }, () => r())));
const sw = browser.targets().find((t) => t.type() === 'service_worker');
const cdp = await sw.createCDPSession();
await cdp.send('Runtime.enable');
const evalIn = async (expression) => {
  const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  return r.exceptionDetails ? 'EXC:' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text) : JSON.stringify(r.result?.value);
};
await evalIn(`(globalThis.__hits=[], chrome.webRequest.onBeforeRequest.addListener(d=>{globalThis.__hits.push(d.url)}, {urls:['<all_urls>']}), 'ok')`);

const site = await browser.newPage();
site.on('request', (r) => console.log('PAGE REQ', r.url().slice(0, 90)));
site.on('requestfailed', (r) => console.log('PAGE FAIL', r.url().slice(0, 90), r.failure()?.errorText));
await site.goto('http://127.0.0.1:8099/index.html?n=' + Date.now(), { waitUntil: 'load' });
await new Promise((r) => setTimeout(r, 2500));
console.log('audio state:', JSON.stringify(await site.evaluate(() => { const a = document.getElementById('a'); return { src: a.src, readyState: a.readyState, err: a.error?.code, net: a.networkState, paused: a.paused }; })));
console.log('hits:', await evalIn('JSON.stringify(globalThis.__hits||[])'));
console.log('storage:', await evalIn('chrome.storage.local.get(null).then(v=>JSON.stringify(v))'));
